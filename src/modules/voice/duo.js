const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getVoiceSession, listVoicePairsForUser, listVoiceTotals } = require("../../services/leaderboardStore");
const { createVoiceDuoCard } = require("./duoCard");

async function buildVoiceDuoData(guild, targetMember) {
  const userId = targetMember.id;
  const rawPairs = listVoicePairsForUser(guild.id, userId);

  const enriched = [];
  for (const pair of rawPairs) {
    const partnerId = pair.userIds.find((id) => id !== userId);
    if (!partnerId) continue;

    let totalMs = Number(pair.totalMs) || 0;
    let isLive = false;
    if (pair.activeSession?.startedAt) {
      const liveMs = Math.max(0, Date.now() - new Date(pair.activeSession.startedAt).getTime());
      totalMs += liveMs;
      isLive = true;
    }

    if (totalMs <= 0) continue;

    const partnerMember = guild.members.cache.get(partnerId)
      || await guild.members.fetch(partnerId).catch(() => null);

    if (!partnerMember || partnerMember.user?.bot) continue;

    enriched.push({
      userId: partnerId,
      displayName: partnerMember.displayName || partnerMember.user.username,
      username: partnerMember.user.username,
      avatarUrl: partnerMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }),
      totalMs,
      isLive
    });
  }

  enriched.sort((a, b) => b.totalMs - a.totalMs);

  // Total voice time for target user
  const totals = listVoiceTotals(guild.id);
  const entry = totals.find((t) => t.userId === userId);
  let totalVoiceMs = Number(entry?.totalMs) || 0;
  const liveSession = getVoiceSession(guild.id, userId);
  if (liveSession?.startedAt) {
    totalVoiceMs += Math.max(0, Date.now() - new Date(liveSession.startedAt).getTime());
  }

  return {
    target: {
      userId,
      displayName: targetMember.displayName || targetMember.user.username,
      username: targetMember.user.username,
      avatarUrl: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
    },
    partners: enriched,
    totalVoiceMs
  };
}

const slashData = new SlashCommandBuilder()
  .setName("duo")
  .setDescription("Lihat Top 5 teman nongkrong voice (Voice Soulmate) kamu atau member lain")
  .setDMPermission(false)
  .addUserOption((opt) =>
    opt.setName("member").setDescription("Member yang ingin dicek (opsional)").setRequired(false)
  );

module.exports = {
  name: "duo",
  aliases: ["vduo", "bestie", "soulmate", "voiceduo"],
  description: "Lihat Top 5 teman nongkrong voice (Voice Soulmate).",
  category: "general",
  usage: "duo [@member]",
  slashData,
  buildVoiceDuoData,
  async execute(message, args) {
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

    const data = await buildVoiceDuoData(message.guild, targetMember);
    const card = await createVoiceDuoCard(data);
    await message.reply({ files: [card] });
  },
  async executeSlash(interaction) {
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

    const data = await buildVoiceDuoData(interaction.guild, targetMember);
    const card = await createVoiceDuoCard(data);
    await interaction.editReply({ files: [card] });
  }
};
