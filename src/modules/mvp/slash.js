const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const {
  CHAT_DAILY_CAP,
  VOICE_DAILY_CAP,
  buildMvpBoardPayload,
  computeSeasonWindow,
  getGuildMvpState,
  getMvpEntry,
  getSeasonMvpEntry,
  getRankedMvpEntries,
  getRankedSeasonMvpEntries,
  getTotalPoints,
  isExcludedStaffMember
} = require("./mvpSystem");

async function buildMemberMvpEmbed(guild, targetMember, client) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();

  if (isExcludedStaffMember(targetMember, client)) {
    return new EmbedBuilder()
      .setColor("#64748b")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("Murphy Valuable Person (MVP)")
      .setDescription(`${targetMember} termasuk **Staff/Admin**, sehingga dikecualikan dari klasemen MVP *(khusus member)*.`)
      .setTimestamp();
  }

  const entry = getMvpEntry(guild.id, targetMember.id);
  const seasonEntry = getSeasonMvpEntry(guild.id, targetMember.id);
  const ranked = await getRankedMvpEntries(guild, client, 0);
  const seasonRanked = await getRankedSeasonMvpEntries(guild, client, 0);
  const rankIndex = ranked.findIndex((e) => e.userId === targetMember.id);
  const seasonRankIndex = seasonRanked.findIndex((e) => e.userId === targetMember.id);
  const totalPoints = getTotalPoints(entry);
  const seasonTotalPoints = getTotalPoints(seasonEntry);
  const seasonNum = state.seasonNumber || window.seasonNumber || 1;
  const monthNum = state.monthInSeason || window.monthInSeason || 1;

  const chatPts = entry?.chatPoints || 0;
  const voicePts = entry?.voicePoints || 0;
  const streakPts = entry?.streakPoints || 0;
  const bonusPts = entry?.bonusPoints || 0;
  const voiceHours = ((entry?.voiceMinutes || 0) / 60).toFixed(1);
  const todayChat = entry?.dailyDate === window.wibDateKey ? (entry.dailyChatPoints || 0) : 0;
  const todayVoice = entry?.dailyDate === window.wibDateKey ? (entry.dailyVoicePoints || 0) : 0;

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({
      name: `${targetMember.displayName} • S${seasonNum} Month ${monthNum}`,
      iconURL: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
    })
    .setTitle("Murphy Valuable Person — Detail Poin")
    .setDescription(
      window.isPreSeason
        ? `Season 1 dimulai **7 Desember 2026 (00:00 WIB)** *(3 bulan / Season, jeda 2 minggu antar season)*.`
        : window.isOffSeason
          ? `Sedang **Off-Season (jeda 2 minggu)** (${window.monthRangeLabel}). **Season ${window.seasonNumber}** dimulai **${window.nextSeasonStartLabel} (00:00 WIB)**!`
          : `**Season ${seasonNum} • Month ${monthNum}** (${window.monthRangeLabel}) • Season: ${window.seasonRangeLabel}`
    )
    .addFields(
      {
        name: `MVP Bulan ${monthNum}`,
        value: `${rankIndex >= 0 ? `**#${rankIndex + 1}**` : "—"} • **${totalPoints.toLocaleString("id-ID")} PTS**`,
        inline: true
      },
      {
        name: `Grand MVP (Season ${seasonNum})`,
        value: `${seasonRankIndex >= 0 ? `**#${seasonRankIndex + 1}**` : "—"} • **${seasonTotalPoints.toLocaleString("id-ID")} PTS**`,
        inline: true
      },
      {
        name: "Limit Harian (Hari Ini)",
        value: `Chat \`${todayChat}/${CHAT_DAILY_CAP}\` • VC \`${todayVoice}/${VOICE_DAILY_CAP}\``,
        inline: true
      },
      {
        name: `Rincian Bulan ${monthNum}`,
        value: [
          `• **Chat:** ${chatPts} pts (${entry?.chatMessages || 0} pesan)`,
          `• **Voice:** ${voicePts} pts (${voiceHours} jam aktif)`,
          `• **Streak:** ${streakPts} pts (${entry?.streakDays || 0} hari)`,
          `• **Bonus Event/Admin:** ${bonusPts} pts`
        ].join("\n"),
        inline: false
      }
    )
    .setFooter({ text: "Murphy. | path of our own. • Best Member of The Month" })
    .setTimestamp();
}

function buildHallOfFameEmbed(guild) {
  const state = getGuildMvpState(guild.id);
  const monthlyHof = state.hallOfFame || [];
  const seasonHof = state.seasonHallOfFame || [];

  const grandSection = seasonHof.length
    ? seasonHof.slice(0, 6).map((item) => (
      `👑 **Grand MVP Season ${item.seasonNumber}** — <@${item.winnerUserId}> (**${Number(item.totalPoints || 0).toLocaleString("id-ID")} PTS**)`
    )).join("\n")
    : "`Belum ada Grand MVP — akhir Season 1 di 7 Maret`";

  const monthlySection = monthlyHof.length
    ? monthlyHof.slice(0, 12).map((item) => (
      `🏆 **S${item.seasonNumber} • Month ${item.monthInSeason || 1}** — <@${item.winnerUserId}> (**${Number(item.totalPoints || 0).toLocaleString("id-ID")} PTS**)`
    )).join("\n")
    : "`Belum ada pemenang MVP bulanan — Season 1 mulai 7 Desember!`";

  return new EmbedBuilder()
    .setColor("#fbbf24")
    .setAuthor({ name: "Murphy. | path of our own." })
    .setTitle("Hall of Fame — Murphy Valuable Person")
    .addFields(
      { name: "👑 Grand MVP per Season (3 Bulan)", value: grandSection, inline: false },
      { name: "🏆 Best Member of The Month (Bulanan)", value: monthlySection, inline: false }
    )
    .setFooter({ text: "1 Season = 3 Bulan • Reset bulanan tiap tanggal 7" })
    .setTimestamp();
}

const slashData = new SlashCommandBuilder()
  .setName("mvp")
  .setDescription("Cek klasemen & poin Murphy Valuable Person (Best Member of The Month)")
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName("me")
      .setDescription("Lihat peringkat & rincian poin MVP bulanan + Season kamu")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member yang ingin dicek (opsional)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("board").setDescription("Tampilkan gambar leaderboard MVP bulan ini")
  )
  .addSubcommand((sub) =>
    sub.setName("season").setDescription("Tampilkan klasemen Grand MVP (akumulasi 3 bulan Season aktif)")
  )
  .addSubcommand((sub) =>
    sub.setName("hof").setDescription("Lihat Hall of Fame pemenang MVP Bulanan & Grand MVP")
  );

module.exports = {
  name: "mvp",
  aliases: ["mvplb", "bestmember"],
  description: "Lihat leaderboard dan detail poin MVP (Murphy Valuable Person).",
  category: "general",
  usage: "mvp [board | season | hof | @member]",
  slashData,
  async execute(message, args, client) {
    const sub = (args[0] || "").toLowerCase();

    if (sub === "board" || sub === "lb" || sub === "top") {
      const payload = await buildMvpBoardPayload(message.guild, client, { mode: "monthly" });
      await message.reply(payload);
      return;
    }

    if (sub === "season" || sub === "grand" || sub === "grandmvp") {
      const payload = await buildMvpBoardPayload(message.guild, client, { mode: "season" });
      await message.reply(payload);
      return;
    }

    if (sub === "hof" || sub === "history" || sub === "winners") {
      await message.reply({ embeds: [buildHallOfFameEmbed(message.guild)] });
      return;
    }

    const mentionedMember = message.mentions.members.first() || message.member;
    const embed = await buildMemberMvpEmbed(message.guild, mentionedMember, client);
    await message.reply({ embeds: [embed] });
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "hof") {
      await interaction.reply({ embeds: [buildHallOfFameEmbed(interaction.guild)] });
      return;
    }

    if (sub === "board" || sub === "season") {
      await interaction.deferReply();
      const payload = await buildMvpBoardPayload(interaction.guild, client, {
        mode: sub === "season" ? "season" : "monthly"
      });
      await interaction.editReply(payload);
      return;
    }

    await interaction.deferReply();
    const targetUser = interaction.options.getUser("member") || interaction.user;
    const targetMember = interaction.guild.members.cache.get(targetUser.id)
      || await interaction.guild.members.fetch(targetUser.id).catch(() => interaction.member);
    const embed = await buildMemberMvpEmbed(interaction.guild, targetMember, client);
    await interaction.editReply({ embeds: [embed] });
  }
};

