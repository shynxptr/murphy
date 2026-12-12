const { AttachmentBuilder, MessageFlags, SlashCommandBuilder } = require("discord.js");
const {
  computeSeasonWindow,
  getGuildMvpState,
  getMvpEntry,
  getRankedMvpEntries,
  getTotalPoints,
  isExcludedStaffMember
} = require("./mvpSystem");
const { buildVoiceDuoData } = require("../voice/duo");
const { formatDurationId } = require("../voice/duoCard");
const { buildStatusSnapshot } = require("../status/statusSystem");
const { listPairs } = require("../../services/streakStore");
const { getKudosUserSummary } = require("../../services/kudosStore");
const { createMurphyWrappedCard } = require("./wrappedCard");
const { createMurphyCheckpointGif } = require("./wrappedGifCard");

// Cache GIF hasil render selama 5 menit & cooldown 45 detik per user agar VPS tetap ringan
const GIF_CACHE_TTL_MS = 5 * 60 * 1000;
const USER_COOLDOWN_MS = 45 * 1000;
const gifBufferCache = new Map();
const userCooldownMap = new Map();

function pruneGifCache() {
  const now = Date.now();
  for (const [key, value] of gifBufferCache.entries()) {
    if (now - value.createdAt > GIF_CACHE_TTL_MS) {
      gifBufferCache.delete(key);
    }
  }
}

async function gatherDecemberWrappedData(guild, targetMember, client) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const isStaff = isExcludedStaffMember(targetMember, client);

  // Monthly MVP data (Desember)
  const monthlyEntry = getMvpEntry(guild.id, targetMember.id);
  const mvpPoints = getTotalPoints(monthlyEntry);
  let mvpRank = null;
  if (!isStaff && mvpPoints > 0) {
    const ranked = await getRankedMvpEntries(guild, client, 0);
    const idx = ranked.findIndex((e) => e.userId === targetMember.id);
    if (idx >= 0) mvpRank = idx + 1;
  }

  // Voice Duo #1
  const duoData = await buildVoiceDuoData(guild, targetMember);
  const topDuo = duoData.partners[0] || null;
  const voiceSoulmate = topDuo
    ? {
      displayName: topDuo.displayName,
      avatarUrl: topDuo.avatarUrl,
      durationLabel: formatDurationId(topDuo.totalMs)
    }
    : null;

  // Top Streak Partner
  const userStreakPairs = listPairs((pair) => (
    pair.guildId === guild.id
    && Array.isArray(pair.userIds)
    && pair.userIds.includes(targetMember.id)
    && (pair.currentStreak > 0 || pair.bestStreak > 0)
  )).sort((a, b) => (b.currentStreak - a.currentStreak) || (b.bestStreak - a.bestStreak));

  let topStreakPartner = null;
  if (userStreakPairs.length) {
    const bestPair = userStreakPairs[0];
    const partnerId = bestPair.userIds.find((id) => id !== targetMember.id);
    if (partnerId) {
      const partnerMember = guild.members.cache.get(partnerId)
        || await guild.members.fetch(partnerId).catch(() => null);
      if (partnerMember) {
        topStreakPartner = {
          displayName: partnerMember.displayName || partnerMember.user.username,
          avatarUrl: partnerMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }),
          currentStreak: bestPair.currentStreak || 0,
          bestStreak: bestPair.bestStreak || 0
        };
      }
    }
  }

  // Status snapshot (30 days = Desember activity fallback if MVP monthly is 0 / staff)
  const statusSnap = buildStatusSnapshot(guild, targetMember);
  const topText = statusSnap.topTextChannels?.[0] ? `#${statusSnap.topTextChannels[0].name}` : "Belum ada";
  const topVoice = statusSnap.topVoiceChannels?.[0] ? `#${statusSnap.topVoiceChannels[0].name}` : "Belum ada";

  const chatCount = Math.max(monthlyEntry?.chatMessages || 0, statusSnap.messages.days30 || 0);
  const voiceMs30 = Math.max((monthlyEntry?.voiceMinutes || 0) * 60000, statusSnap.voice.days30 || 0);
  const voiceHoursNum = voiceMs30 / 3600000;

  const kudos = getKudosUserSummary(guild.id, targetMember.id);

  return {
    target: {
      displayName: targetMember.displayName || targetMember.user.username,
      username: targetMember.user.username,
      avatarUrl: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
    },
    seasonNumber: state.seasonNumber || window.seasonNumber || 1,
    seasonRangeLabel: "Desember 2026",
    periodBadge: "DESEMBER 2026",
    mvpPoints,
    mvpRank,
    isStaff,
    chatCount,
    voiceHoursNum,
    seasonChatMessages: chatCount,
    seasonVoiceHours: `${voiceHoursNum.toFixed(1)} jam`,
    allTimeChat: statusSnap.messages.total || 0,
    allTimeVoice: formatDurationId(statusSnap.voice.totalMs || 0),
    voiceSoulmate,
    topStreakPartner,
    topTextChannel: topText,
    topVoiceChannel: topVoice,
    kudosReceived: kudos.receivedCount,
    kudosSent: kudos.sentCount
  };
}

async function buildWrappedAttachment(guild, targetMember, client, mode = "gif") {
  if (mode === "static") {
    const data = await gatherDecemberWrappedData(guild, targetMember, client);
    return createMurphyWrappedCard(data);
  }

  pruneGifCache();
  const cacheKey = `${guild.id}:${targetMember.id}`;
  const cached = gifBufferCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < GIF_CACHE_TTL_MS) {
    return new AttachmentBuilder(cached.buffer, { name: "murphy-december-checkpoint.gif" });
  }

  const data = await gatherDecemberWrappedData(guild, targetMember, client);
  const attachment = await createMurphyCheckpointGif(data);

  gifBufferCache.set(cacheKey, {
    buffer: attachment.attachment,
    createdAt: Date.now()
  });

  // Cap cache size to 25 entries
  if (gifBufferCache.size > 25) {
    const oldestKey = gifBufferCache.keys().next().value;
    gifBufferCache.delete(oldestKey);
  }

  return attachment;
}

const slashData = new SlashCommandBuilder()
  .setName("wrapped")
  .setDescription("Lihat animasi Murphy December Checkpoint (Desember 2026 Year-End Wrapped)")
  .setDMPermission(false)
  .addUserOption((opt) =>
    opt.setName("member").setDescription("Member yang ingin dilihat checkpoint-nya (opsional)").setRequired(false)
  )
  .addStringOption((opt) =>
    opt
      .setName("mode")
      .setDescription("Format output (default: Animasi GIF)")
      .addChoices(
        { name: "Animasi GIF (Server Checkpoint)", value: "gif" },
        { name: "Gambar HD Statis", value: "static" }
      )
      .setRequired(false)
  );

module.exports = {
  name: "wrapped",
  aliases: ["checkpoint", "recap", "murphywrapped", "decemberwrapped"],
  description: "Lihat animasi Murphy December Checkpoint (Desember 2026).",
  category: "general",
  usage: "wrapped [@member] [static]",
  slashData,
  async execute(message, args, client) {
    if (!message.guild) return;

    const isStatic = args.some((a) => a.toLowerCase() === "static" || a.toLowerCase() === "hd");
    const mode = isStatic ? "static" : "gif";

    let targetMember = message.mentions.members.first() || null;
    if (!targetMember) {
      const idArg = args.find((a) => /^\d{17,20}$/.test(a.replace(/[<@!>]/g, "")));
      if (idArg) {
        const rawId = idArg.replace(/[<@!>]/g, "");
        targetMember = message.guild.members.cache.get(rawId)
          || await message.guild.members.fetch(rawId).catch(() => null);
      }
    }
    targetMember = targetMember || message.member;

    if (!targetMember || targetMember.user.bot) {
      await message.reply("Member tidak valid atau merupakan bot.");
      return;
    }

    if (mode === "gif") {
      const cacheKey = `${message.guild.id}:${targetMember.id}`;
      const hasCached = gifBufferCache.has(cacheKey);
      const lastUsed = userCooldownMap.get(message.author.id) || 0;
      const remainingMs = USER_COOLDOWN_MS - (Date.now() - lastUsed);

      if (!hasCached && remainingMs > 0) {
        await message.reply(`Tunggu **${Math.ceil(remainingMs / 1000)} detik** lagi untuk render GIF checkpoint baru ya!`);
        return;
      }
      userCooldownMap.set(message.author.id, Date.now());
    }

    const attachment = await buildWrappedAttachment(message.guild, targetMember, client, mode);
    try {
      await message.reply({ files: [attachment] });
    } catch (error) {
      if (mode === "gif") {
        console.warn("[Wrapped] GIF upload timed out/failed, falling back to static HD card:", error.message);
        const fallbackCard = await buildWrappedAttachment(message.guild, targetMember, client, "static");
        await message.reply({ files: [fallbackCard] });
      } else {
        throw error;
      }
    }
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const mode = interaction.options.getString("mode") || "gif";
    const targetUser = interaction.options.getUser("member") || interaction.user;
    const targetMember = interaction.guild.members.cache.get(targetUser.id)
      || await interaction.guild.members.fetch(targetUser.id).catch(() => interaction.member);

    if (!targetMember || targetMember.user.bot) {
      await interaction.reply({ content: "Member tidak valid atau merupakan bot.", flags: MessageFlags.Ephemeral });
      return;
    }

    if (mode === "gif") {
      const cacheKey = `${interaction.guildId}:${targetMember.id}`;
      const hasCached = gifBufferCache.has(cacheKey);
      const lastUsed = userCooldownMap.get(interaction.user.id) || 0;
      const remainingMs = USER_COOLDOWN_MS - (Date.now() - lastUsed);

      if (!hasCached && remainingMs > 0) {
        await interaction.reply({
          content: `Tunggu **${Math.ceil(remainingMs / 1000)} detik** lagi untuk render GIF checkpoint baru ya!`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }
      userCooldownMap.set(interaction.user.id, Date.now());
    }

    await interaction.deferReply();
    const attachment = await buildWrappedAttachment(interaction.guild, targetMember, client, mode);
    try {
      await interaction.editReply({ files: [attachment] });
    } catch (error) {
      if (mode === "gif") {
        console.warn("[Wrapped] Slash GIF upload timed out/failed, falling back to static HD card:", error.message);
        const fallbackCard = await buildWrappedAttachment(interaction.guild, targetMember, client, "static");
        await interaction.editReply({ files: [fallbackCard] });
      } else {
        throw error;
      }
    }
  }
};
