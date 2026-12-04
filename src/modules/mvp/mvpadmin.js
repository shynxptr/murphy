const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const {
  addMvpBonusPoints,
  computeSeasonWindow,
  finalizeMvpSeasonForGuild,
  getGuildMvpState,
  getTotalPoints,
  isExcludedStaffMember,
  refreshMvpBoardForGuild,
  updateGuildMvpState
} = require("./mvpSystem");

const slashData = new SlashCommandBuilder()
  .setName("mvpadmin")
  .setDescription("Setup & kelola sistem MVP (Murphy Valuable Person)")
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sub) =>
    sub.setName("status").setDescription("Lihat konfigurasi MVP, season aktif, dan role staff yang di-exclude")
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-board")
      .setDescription("Set channel khusus untuk panel live leaderboard MVP")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel text untuk board MVP")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-announce")
      .setDescription("Set channel pengumuman pemenang MVP tiap tanggal 7")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel text untuk pengumuman pemenang MVP")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-role")
      .setDescription("Set role @MVP bulanan yang otomatis diberikan ke pemenang #1 tiap bulan")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role MVP Bulanan").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-grand-role")
      .setDescription("Set role @Grand MVP yang diberikan di akhir Season (tiap 3 bulan)")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role Grand MVP").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("exclude-role")
      .setDescription("Tambahkan role staff/admin yang tidak boleh masuk klasemen MVP")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role staff yang dikecualikan").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("unexclude-role")
      .setDescription("Hapus role dari daftar pengecualian MVP")
      .addRoleOption((opt) =>
        opt.setName("role").setDescription("Role yang ingin dihapus dari exclude").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("bonus")
      .setDescription("Tambah atau kurangi poin bonus MVP untuk member (event/kontribusi)")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Target member").setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt
          .setName("poin")
          .setDescription("Jumlah poin (positif untuk tambah, negatif untuk kurangi)")
          .setMinValue(-1000)
          .setMaxValue(1000)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName("alasan").setDescription("Alasan bonus/pengurangan poin").setMaxLength(120).setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("refresh").setDescription("Paksa refresh gambar panel leaderboard MVP sekarang")
  )
  .addSubcommand((sub) =>
    sub.setName("finalize").setDescription("Tutup season sekarang, umumkan pemenang, pasang role @MVP, dan reset poin")
  );

module.exports = {
  name: "mvpadmin",
  description: "Kelola sistem MVP (Murphy Valuable Person).",
  category: "admin",
  adminOnly: true,
  prefixEnabled: false,
  slashData,
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();

    if (sub === "status") {
      const state = getGuildMvpState(interaction.guildId);
      const window = computeSeasonWindow();
      const excludedRolesText = state.excludedRoleIds.length
        ? state.excludedRoleIds.map((id) => `<@&${id}>`).join(", ")
        : "`Belum ada role tambahan (permission staff otomatis di-exclude)`";

      const embed = new EmbedBuilder()
        .setColor("#38bdf8")
        .setAuthor({ name: "Murphy. | path of our own." })
        .setTitle("MVP System Status")
        .addFields(
          { name: "Season & Bulan", value: `Season **${state.seasonNumber || 1}** • Month **${state.monthInSeason || 1}/3**\n(${window.monthRangeLabel} | Season: ${window.seasonRangeLabel})`, inline: true },
          { name: "Status Periode", value: window.isPreSeason ? "Pre-season (mulai 7 Des)" : window.isOffSeason ? `Off-Season (jeda 2 minggu → S${window.seasonNumber} tgl ${window.nextSeasonStartLabel})` : "Berjalan", inline: true },
          { name: "MVP / Grand MVP", value: `Bulanan: ${state.currentMvpUserId ? `<@${state.currentMvpUserId}>` : "`-`"}\nGrand: ${state.currentGrandMvpUserId ? `<@${state.currentGrandMvpUserId}>` : "`-`"}`, inline: true },
          { name: "Channel Board", value: state.boardChannelId ? `<#${state.boardChannelId}>` : "`Belum diset`", inline: true },
          { name: "Channel Announce", value: state.announceChannelId ? `<#${state.announceChannelId}>` : "`Ikut Channel Board`", inline: true },
          { name: "Role Hadiah", value: `MVP: ${state.mvpRoleId ? `<@&${state.mvpRoleId}>` : "`-`"}\nGrand: ${state.grandMvpRoleId ? `<@&${state.grandMvpRoleId}>` : "`-`"}`, inline: true },
          { name: "Excluded Staff Roles", value: excludedRolesText, inline: false }
        )
        .setFooter({ text: "Reset otomatis tiap tanggal 7 (00:00 WIB) • Khusus Member" })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === "set-board") {
      const channel = interaction.options.getChannel("channel", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        boardChannelId: channel.id,
        boardMessageId: ""
      }));

      const ok = await refreshMvpBoardForGuild(interaction.guild, client).catch(() => false);
      await interaction.editReply(
        ok
          ? `Channel board MVP diset ke ${channel} dan panel leaderboard berhasil dikirim.`
          : `Channel board MVP diset ke ${channel}, tapi panel gagal dikirim (cek permission bot di channel tersebut).`
      );
      return;
    }

    if (sub === "set-announce") {
      const channel = interaction.options.getChannel("channel", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        announceChannelId: channel.id
      }));
      await interaction.editReply(`Channel pengumuman pemenang MVP diset ke ${channel}.`);
      return;
    }

    if (sub === "set-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        mvpRoleId: role.id
      }));
      await interaction.editReply(`Role hadiah MVP bulanan diset ke ${role}. Pastikan posisi role bot berada di atas role ini.`);
      return;
    }

    if (sub === "set-grand-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        grandMvpRoleId: role.id
      }));
      await interaction.editReply(`Role hadiah **Grand MVP** (akhir season 3 bulan) diset ke ${role}. Pastikan posisi role bot berada di atas role ini.`);
      return;
    }

    if (sub === "exclude-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        excludedRoleIds: [...new Set([...(cur.excludedRoleIds || []), role.id])]
      }));
      await refreshMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`${role} berhasil ditambahkan ke daftar exclude MVP (tidak akan muncul di klasemen).`);
      return;
    }

    if (sub === "unexclude-role") {
      const role = interaction.options.getRole("role", true);
      updateGuildMvpState(interaction.guildId, (cur) => ({
        ...cur,
        excludedRoleIds: (cur.excludedRoleIds || []).filter((id) => id !== role.id)
      }));
      await refreshMvpBoardForGuild(interaction.guild, client).catch(() => null);
      await interaction.editReply(`${role} dihapus dari daftar exclude MVP.`);
      return;
    }

    if (sub === "bonus") {
      const targetUser = interaction.options.getUser("member", true);
      const points = interaction.options.getInteger("poin", true);
      const reason = interaction.options.getString("alasan") || "Bonus Admin";

      if (points === 0) {
        await interaction.editReply("Jumlah poin tidak boleh 0.");
        return;
      }

      const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => null);

      if (!targetMember) {
        await interaction.editReply("Member tidak ditemukan di server.");
        return;
      }

      if (isExcludedStaffMember(targetMember, client)) {
        await interaction.editReply(`${targetMember} adalah Staff/Admin dan dikecualikan dari MVP (khusus member).`);
        return;
      }

      const updated = addMvpBonusPoints(interaction.guildId, targetMember.id, points, reason, interaction.user.id);
      const total = getTotalPoints(updated);
      await interaction.editReply(
        `Berhasil ${points > 0 ? "menambahkan" : "mengurangi"} **${points > 0 ? `+${points}` : points} PTS** untuk ${targetMember} (Alasan: ${reason}).\nTotal poin MVP sekarang: **${total.toLocaleString("id-ID")} PTS**.`
      );
      return;
    }

    if (sub === "refresh") {
      const ok = await refreshMvpBoardForGuild(interaction.guild, client).catch(() => false);
      await interaction.editReply(
        ok
          ? "Panel leaderboard MVP berhasil di-refresh."
          : "Gagal refresh panel MVP. Pastikan channel board sudah diset via `/mvpadmin set-board`."
      );
      return;
    }

    if (sub === "finalize") {
      const result = await finalizeMvpSeasonForGuild(interaction.guild, client);
      const summary = [
        result.winner
          ? `MVP **S${result.closedSeasonNumber} Month ${result.closedMonthInSeason}**: <@${result.winner.userId}> (**${result.winner.totalPoints.toLocaleString("id-ID")} PTS**)`
          : `**S${result.closedSeasonNumber} Month ${result.closedMonthInSeason}** ditutup tanpa pemenang bulanan.`
      ];
      if (result.isEndOfSeason) {
        summary.push(
          result.grandWinner
            ? `👑 **Grand MVP Season ${result.closedSeasonNumber}**: <@${result.grandWinner.userId}> (**${result.grandWinner.totalPoints.toLocaleString("id-ID")} PTS**)`
            : `Season ${result.closedSeasonNumber} selesai tanpa Grand MVP.`
        );
      }
      await interaction.editReply(summary.join("\n"));
    }
  }
};

