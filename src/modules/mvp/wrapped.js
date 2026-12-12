const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const {
  computeSeasonWindow,
  getGuildMvpState,
  getRankedSeasonMvpEntries,
  getSeasonMvpEntry,
  getTotalPoints,
  isExcludedStaffMember
} = require("./mvpSystem");
const { buildVoiceDuoData } = require("../voice/duo");
const { formatDurationId } = require("../voice/duoCard");
const { buildStatusSnapshot } = require("../status/statusSystem");
const { listPairs } = require("../../services/streakStore");
const { getKudosUserSummary } = require("../../services/kudosStore");
const { createMurphyWrappedCard } = require("./wrappedCard");

async function buildWrappedCardForMember(guild, targetMember, client) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const seasonNumber = state.seasonNumber || window.seasonNumber || 1;
  const isStaff = isExcludedStaffMember(targetMember, client);

  // MVP Season data
  const seasonEntry = getSeasonMvpEntry(guild.id, targetMember.id);
  const mvpPoints = getTotalPoints(seasonEntry);
  let mvpRank = null;
  if (!isStaff && mvpPoints > 0) {
    const seasonRanked = await getRankedSeasonMvpEntries(guild, client, 0);
    const idx = seasonRanked.findIndex((e) => e.userId === targetMember.id);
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

  // Status snapshot (all-time chat, voice, top channels)
  const statusSnap = buildStatusSnapshot(guild, targetMember);
  const topText = statusSnap.topTextChannels?.[0] ? `#${statusSnap.topTextChannels[0].name}` : "Belum ada data";
  const topVoice = statusSnap.topVoiceChannels?.[0] ? `#${statusSnap.topVoiceChannels[0].name}` : "Belum ada data";

  // Kudos summary
  const kudos = getKudosUserSummary(guild.id, targetMember.id);

  return createMurphyWrappedCard({
    target: {
      displayName: targetMember.displayName || targetMember.user.username,
      username: targetMember.user.username,
      avatarUrl: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
    },
    seasonNumber,
    seasonRangeLabel: window.seasonRangeLabel,
    mvpPoints,
    mvpRank,
    isStaff,
    seasonChatMessages: seasonEntry?.chatMessages || 0,
    seasonVoiceHours: `${((seasonEntry?.voiceMinutes || 0) / 60).toFixed(1)} jam`,
    allTimeChat: statusSnap.messages.total || 0,
    allTimeVoice: formatDurationId(statusSnap.voice.totalMs || 0),
    voiceSoulmate,
    topStreakPartner,
    topTextChannel: topText,
    topVoiceChannel: topVoice,
    kudosReceived: kudos.receivedCount,
    kudosSent: kudos.sentCount
  });
}

const slashData = new SlashCommandBuilder()
  .setName("wrapped")
  .setDescription("Lihat kartu Murphy Wrapped — rekap perjalananmu di Season aktif")
  .setDMPermission(false)
  .addUserOption((opt) =>
    opt.setName("member").setDescription("Member yang ingin dilihat recap-nya (opsional)").setRequired(false)
  );

module.exports = {
  name: "wrapped",
  aliases: ["recap", "murphywrapped", "seasonrecap"],
  description: "Lihat kartu Murphy Wrapped — rekap Season aktif kamu atau member lain.",
  category: "general",
  usage: "wrapped [@member]",
  slashData,
  async execute(message, args, client) {
    if (!message.guild) return;

    let targetMember = message.mentions.members.first() || null;
    if (!targetMember && args[0]) {
      const rawId = args[0].replace(/[<@!>]/g, "");
      if (/^\d{17,20}$/.test(rawId)) {
        targetMember = message.guild.members.cache.get(rawId)
          || await message.guild.members.fetch(rawId).catch(() => null);
      }
    }
    targetMember = targetMember || message.member;

    if (!targetMember || targetMember.user.bot) {
      await message.reply("Member tidak valid atau merupakan bot.");
      return;
    }

    const card = await buildWrappedCardForMember(message.guild, targetMember, client);
    await message.reply({ files: [card] });
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply();
    const targetUser = interaction.options.getUser("member") || interaction.user;
    const targetMember = interaction.guild.members.cache.get(targetUser.id)
      || await interaction.guild.members.fetch(targetUser.id).catch(() => interaction.member);

    if (!targetMember || targetMember.user.bot) {
      await interaction.editReply("Member tidak valid atau merupakan bot.");
      return;
    }

    const card = await buildWrappedCardForMember(interaction.guild, targetMember, client);
    await interaction.editReply({ files: [card] });
  }
};
