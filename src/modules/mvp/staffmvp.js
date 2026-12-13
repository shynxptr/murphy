const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const { computeSeasonWindow } = require("./mvpSystem");
const {
  CHAT_DAILY_CAP,
  VOICE_DAILY_CAP,
  addStaffMvpBonusPoints,
  buildStaffMvpBoardPayload,
  finalizeStaffMvpPeriodForGuild,
  getGuildStaffMvpState,
  getRankedStaffEntries,
  getStaffMvpEntry,
  getStaffTotalPoints,
  isEligibleStaffMember,
  refreshStaffMvpBoardForGuild,
  updateGuildStaffMvpState
} = require("./staffMvpSystem");

function canViewStaffMvp(member, client) {
  if (!member || !member.guild) return false;
  if (member.id === member.guild.ownerId) return true;
  if (client?.config?.botOwnerId && member.id === client.config.botOwnerId) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild) || member.permissions?.has(PermissionFlagsBits.Administrator)) {
    return true;
  }
  return isEligibleStaffMember(member, client);
}

function canManageStaffMvp(member, client) {
  if (!member || !member.guild) return false;
  if (member.id === member.guild.ownerId) return true;
  if (client?.config?.botOwnerId && member.id === client.config.botOwnerId) return true;
  return Boolean(
    member.permissions?.has(PermissionFlagsBits.ManageGuild)
    || member.permissions?.has(PermissionFlagsBits.Administrator)
  );
}

async function buildStaffDetailEmbed(guild, targetMember, client) {
  const state = getGuildStaffMvpState(guild.id);
  const window = computeSeasonWindow();

  if (targetMember.id === guild.ownerId || (client?.config?.botOwnerId && targetMember.id === client.config.botOwnerId)) {
    return new EmbedBuilder()
      .setColor("#64748b")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("Best Staff of The Month")
      .setDescription(`${targetMember} adalah **Owner**, sehingga dikecualikan dari klasemen Best Staff.`)
      .setTimestamp();
  }

  if (!isEligibleStaffMember(targetMember, client)) {
    return new EmbedBuilder()
      .setColor("#64748b")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("Best Staff of The Month")
      .setDescription(`${targetMember} tidak termasuk dalam daftar Staff yang dinilai di klasemen Best Staff.`)
      .setTimestamp();
  }

  const entry = getStaffMvpEntry(guild.id, targetMember.id);
  const ranked = await getRankedStaffEntries(guild, client, 0);
  const rankIdx = ranked.findIndex((e) => e.userId === targetMember.id);
  const totalPoints = getStaffTotalPoints(entry);

  const avgStars = entry?.ratingsCount > 0
    ? `${(entry.ratingStarsSum / entry.ratingsCount).toFixed(1)}★ (${entry.ratingsCount} feedback)`
    : "Belum ada rating";
  const voiceHours = ((entry?.voiceMinutes || 0) / 60).toFixed(1);
  const todayChat = entry?.dailyDate === window.wibDateKey ? (entry.dailyChatPoints || 0) : 0;
  const todayVoice = entry?.dailyDate === window.wibDateKey ? (entry.dailyVoicePoints || 0) : 0;

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({
      name: `${targetMember.displayName} • Best Staff S${state.seasonNumber || window.seasonNumber} Month ${state.monthInSeason || window.monthInSeason}`,
      iconURL: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
    })
    .setTitle("Rincian Kinerja Staff")
    .setDescription(`Periode aktif: **${window.monthRangeLabel}** (Reset tiap tanggal 7)`)
    .addFields(
      {
        name: "Peringkat Staff",
        value: rankIdx >= 0 ? `**#${rankIdx + 1}** dari ${ranked.length} staff` : "Belum masuk klasemen",
        inline: true
      },
      {
        name: "Total Skor",
        value: `**${totalPoints.toLocaleString("id-ID")} PTS**`,
        inline: true
      },
      {
        name: "Cap Harian (Hari Ini)",
        value: `Chat \`${todayChat}/${CHAT_DAILY_CAP}\` • VC \`${todayVoice}/${VOICE_DAILY_CAP}\``,
        inline: true
      },
      {
        name: "Rincian Poin Bulan Ini",
        value: [
          `• **Tiket (Claim/Approve):** ${entry?.ticketPoints || 0} pts (${entry?.ticketsHandled || 0} tiket)`,
          `• **Rating Pelayanan (\`fthanks\`):** ${entry?.ratingPoints || 0} pts (${avgStars})`,
          `• **Moderasi (Warn/Mute/Kick/Ban):** ${entry?.modPoints || 0} pts (${entry?.modActions || 0} aksi)`,
          `• **Chat Aktif:** ${entry?.chatPoints || 0} pts (${entry?.chatMessages || 0} pesan)`,
          `• **Voice Aktif:** ${entry?.voicePoints || 0} pts (${voiceHours} jam)`,
          `• **Apresiasi (\`fkudos\`):** ${entry?.kudosPoints || 0} pts (${entry?.kudosCount || 0} kudos)`,
          `• **Bonus / Evaluasi Owner:** ${entry?.bonusPoints || 0} pts`
        ].join("\n"),
        inline: false
      }
    )
    .setFooter({ text: "Murphy. | path of our own. • Best Staff of The Month" })
    .setTimestamp();
}

function buildStaffHofEmbed(guild) {
  const state = getGuildStaffMvpState(guild.id);
  const hof = state.hallOfFame || [];
  const lines = hof.length
    ? hof.slice(0, 12).map((item) => (
      `👑 **S${item.seasonNumber} • Month ${item.monthInSeason}** — <@${item.winnerUserId}> (**${Number(item.totalPoints || 0).toLocaleString("id-ID")} PTS** • ${item.ticketsHandled || 0} tiket)`
    )).join("\n")
    : "`Belum ada pemenang Best Staff bulanan — periode aktif sedang berjalan!`";

  return new EmbedBuilder()
    .setColor("#fbbf24")
    .setAuthor({ name: "Murphy. | path of our own." })
    .setTitle("👑 Hall of Fame — Best Staff of The Month")
    .setDescription(lines)
    .setFooter({ text: "Murphy. | path of our own. • Apresiasi Kinerja Staff" })
    .setTimestamp();
}

const slashData = new SlashCommandBuilder()
  .setName("staffmvp")
  .setDescription("Best Staff of The Month — klasemen & evaluasi kinerja staff (Owner dikecualikan)")
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub.setName("board").setDescription("Lihat klasemen & kartu leaderboard Best Staff bulan ini")
  )
  .addSubcommand((sub) =>
    sub
      .setName("me")
      .setDescription("Lihat rincian poin kinerja staff")
      .addUserOption((opt) =>
        opt.setName("staff").setDescription("Staff yang ingin dicek (kosongkan = diri sendiri)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("hof").setDescription("Lihat Hall of Fame pemenang Best Staff bulanan")
  )
  .addSubcommand((sub) =>
    sub.setName("status").setDescription("(Owner/Admin) Lihat konfigurasi sistem Best Staff")
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-board")
      .setDescription("(Owner/Admin) Set channel internal staff untuk live board Best Staff")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel text tujuan live board Best Staff")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-announce")
      .setDescription("(Owner/Admin) Set channel pengumuman pemenang Best Staff bulanan")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel text tujuan pengumuman Best Staff")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-reward-role")
      .setDescription("(Owner/Admin) Set role hadiah @Best Staff untuk pemenang #1 bulanan")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role hadiah Best Staff").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("add-staff-role")
      .setDescription("(Owner/Admin) Tambah role staff spesifik yang ikut penilaian Best Staff")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role staff yang ingin dimasukkan").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("remove-staff-role")
      .setDescription("(Owner/Admin) Hapus role staff dari daftar penilaian")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role staff yang ingin dihapus").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("exclude-user")
      .setDescription("(Owner/Admin) Kecualikan user tertentu (misal Co-Owner) dari klasemen Best Staff")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("User yang ingin dikecualikan").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("unexclude-user")
      .setDescription("(Owner/Admin) Hapus user dari daftar pengecualian Best Staff")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("User yang ingin dimasukkan kembali").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("bonus")
      .setDescription("(Owner/Admin) Tambah atau kurangi poin evaluasi untuk staff")
      .addUserOption((opt) =>
        opt.setName("staff").setDescription("Target staff").setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt
          .setName("poin")
          .setDescription("Jumlah poin (positif = tambah, negatif = kurangi)")
          .setMinValue(-1000)
          .setMaxValue(1000)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName("alasan").setDescription("Catatan evaluasi (contoh: Host Stage / Rapat)").setMaxLength(120).setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("refresh").setDescription("(Owner/Admin) Paksa refresh panel live board Best Staff")
  )
  .addSubcommand((sub) =>
    sub.setName("finalize").setDescription("(Owner/Admin) Tutup periode, umumkan Best Staff, pasang role, & reset poin")
  );

module.exports = {
  name: "staffmvp",
  aliases: ["beststaff", "mvpstaff", "stafflb"],
  description: "Lihat leaderboard & evaluasi kinerja Best Staff of The Month (Owner dikecualikan).",
  category: "admin",
  usage: "staffmvp [board | hof | @staff]",
  slashData,
  async execute(message, args, client) {
    if (!message.guild) return;

    if (!canViewStaffMvp(message.member, client)) {
      await message.reply("Command **Best Staff** hanya bisa diakses oleh Staff/Admin atau Owner.");
      return;
    }

    const sub = (args[0] || "").toLowerCase();

    if (sub === "hof" || sub === "history") {
      await message.reply({ embeds: [buildStaffHofEmbed(message.guild)] });
      return;
    }

    const mentioned = message.mentions.members.first();
    if (mentioned || sub === "me") {
      const target = mentioned || message.member;
      const embed = await buildStaffDetailEmbed(message.guild, target, client);
      await message.reply({ embeds: [embed] });
      return;
    }

    const payload = await buildStaffMvpBoardPayload(message.guild, client);
    await message.reply({ embeds: payload.embeds, files: payload.files });
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const sub = interaction.options.getSubcommand();
    const isReadSub = ["board", "me", "hof"].includes(sub);

    if (isReadSub) {
      if (!canViewStaffMvp(interaction.member, client)) {
        await interaction.reply({
          content: "Command **Best Staff** hanya bisa dilihat oleh Staff/Admin atau Owner.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (sub === "hof") {
        await interaction.reply({ embeds: [buildStaffHofEmbed(interaction.guild)] });
        return;
      }

      await interaction.deferReply();

      if (sub === "board") {
        const payload = await buildStaffMvpBoardPayload(interaction.guild, client);
        await interaction.editReply({ embeds: payload.embeds, files: payload.files });
        return;
      }

      const targetUser = interaction.options.getUser("staff") || interaction.user;
      const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => interaction.member);
      const embed = await buildStaffDetailEmbed(interaction.guild, targetMember, client);
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    // Management subcommands
    if (!canManageStaffMvp(interaction.member, client)) {
      await interaction.reply({
        content: "Subcommand pengaturan Best Staff hanya untuk Owner / Admin (Manage Server).",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === "status") {
      const state = getGuildStaffMvpState(interaction.guildId);
      const window = computeSeasonWindow();
      const staffRolesText = state.staffRoleIds.length
        ? state.staffRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "`Otomatis (semua Staff/Admin ber-permission staff & role tiket)`";
      const excludedText = state.excludedUserIds.length
        ? state.excludedUserIds.map((id) => `<@${id}>`).join(", ")
        : "`Tidak ada tambahan (Server Owner & Bot Owner otomatis dikecualikan)`";

      const embed = new EmbedBuilder()
        .setColor("#38bdf8")
        .setAuthor({ name: "Murphy. | path of our own." })
        .setTitle("Status Sistem Best Staff of The Month")
        .addFields(
          { name: "Periode Aktif", value: `Season **${state.seasonNumber || window.seasonNumber}** • Month **${state.monthInSeason || window.monthInSeason}** (${window.monthRangeLabel})`, inline: false },
          { name: "Channel Live Board", value: state.boardChannelId ? `<#${state.boardChannelId}>` : "`Belum diset (/staffmvp set-board)`", inline: true },
          { name: "Channel Announce", value: state.announceChannelId ? `<#${state.announceChannelId}>` : "`Ikut Channel Board`", inline: true },
          { name: "Role Hadiah", value: state.bestStaffRoleId ? `<@&${state.bestStaffRoleId}>` : "`Belum diset`", inline: true },
          { name: "Role Staff Dinilai", value: staffRolesText, inline: false },
          { name: "Dikecualikan", value: excludedText, inline: false }
        )
        .setFooter({ text: "Reset bulanan tiap tanggal 7 • Owner otomatis dikecualikan" })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === "set-board") {
      const channel = interaction.options.getChannel("channel", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        boardChannelId: channel.id,
        boardMessageId: ""
      }), true);
      const ok = await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => false);
      await interaction.editReply(
        ok
          ? `Live board **Best Staff** diset ke ${channel} dan panel berhasil dikirim.`
          : `Live board **Best Staff** diset ke ${channel}, tapi panel gagal dikirim (cek permission bot di channel tersebut).`
      );
      return;
    }

    if (sub === "set-announce") {
      const channel = interaction.options.getChannel("channel", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        announceChannelId: channel.id
      }), true);
      await interaction.editReply(`Channel pengumuman pemenang **Best Staff** diset ke ${channel}.`);
      return;
    }

    if (sub === "set-reward-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        bestStaffRoleId: role.id
      }), true);
      await interaction.editReply(`Role hadiah **Best Staff** diset ke ${role}. Pastikan posisi role bot di atas role ini.`);
      return;
    }

    if (sub === "add-staff-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        staffRoleIds: [...new Set([...(cur.staffRoleIds || []), role.id])]
      }), true);
      await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`${role} ditambahkan ke daftar role yang dinilai di **Best Staff**.`);
      return;
    }

    if (sub === "remove-staff-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        staffRoleIds: (cur.staffRoleIds || []).filter((id) => id !== role.id)
      }), true);
      await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`${role} dihapus dari daftar role **Best Staff**.`);
      return;
    }

    if (sub === "exclude-user") {
      const targetUser = interaction.options.getUser("member", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        excludedUserIds: [...new Set([...(cur.excludedUserIds || []), targetUser.id])]
      }), true);
      await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`<@${targetUser.id}> berhasil dikecualikan dari klasemen **Best Staff**.`);
      return;
    }

    if (sub === "unexclude-user") {
      const targetUser = interaction.options.getUser("member", true);
      updateGuildStaffMvpState(interaction.guildId, (cur) => ({
        ...cur,
        excludedUserIds: (cur.excludedUserIds || []).filter((id) => id !== targetUser.id)
      }), true);
      await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`<@${targetUser.id}> dihapus dari daftar pengecualian **Best Staff**.`);
      return;
    }

    if (sub === "bonus") {
      const targetUser = interaction.options.getUser("staff", true);
      const points = interaction.options.getInteger("poin", true);
      const reason = interaction.options.getString("alasan") || "Evaluasi Owner/Admin";

      if (points === 0) {
        await interaction.editReply("Jumlah poin tidak boleh 0.");
        return;
      }

      const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => null);

      if (!targetMember) {
        await interaction.editReply("User tidak ditemukan di server.");
        return;
      }

      if (!isEligibleStaffMember(targetMember, client)) {
        await interaction.editReply(`${targetMember} tidak masuk daftar Staff yang dinilai (Owner & non-staff dikecualikan).`);
        return;
      }

      const updated = addStaffMvpBonusPoints(interaction.guildId, targetMember.id, points, reason, interaction.user.id);
      const total = getStaffTotalPoints(updated);
      await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(
        `Berhasil ${points > 0 ? "menambahkan" : "mengurangi"} **${points > 0 ? `+${points}` : points} PTS** untuk ${targetMember} (Alasan: ${reason}).\nTotal skor Best Staff sekarang: **${total.toLocaleString("id-ID")} PTS**.`
      );
      return;
    }

    if (sub === "refresh") {
      const ok = await refreshStaffMvpBoardForGuild(interaction.guild, client).catch(() => false);
      await interaction.editReply(
        ok
          ? "Live board **Best Staff** berhasil di-refresh!"
          : "Gagal refresh live board. Pastikan channel sudah diset lewat `/staffmvp set-board`."
      );
      return;
    }

    if (sub === "finalize") {
      const result = await finalizeStaffMvpPeriodForGuild(interaction.guild, client);
      await interaction.editReply(
        result.winner
          ? `👑 **Best Staff S${result.closedSeason} Month ${result.closedMonth}**: <@${result.winner.userId}> (**${result.winner.totalPoints.toLocaleString("id-ID")} PTS**). Poin periode baru sudah di-reset!`
          : `Periode **S${result.closedSeason} Month ${result.closedMonth}** ditutup tanpa pemenang & poin di-reset.`
      );
    }
  }
};
