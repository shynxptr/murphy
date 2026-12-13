const {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const {
  handleQuickDonationSlash,
  handleTestDonationSlash,
  hasDonationAdminPermission,
  setDonationBridgeChannel,
  setDonationChannel,
  setDonationPingRole,
  setDonationSupportUrl,
  showDonationSettings,
  showDonationWebhookInfo
} = require("./donationSystem");

const slashData = new SlashCommandBuilder()
  .setName("donasi")
  .setDescription("Kelola announce donasi (Hybrid Manual + Webhook) & Top Spender")
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("kirim")
      .setDescription("Catat & announce donasi baru (isi nominal untuk instan, atau kosongkan untuk modal)")
      .addUserOption((option) =>
        option
          .setName("member")
          .setDescription("Member donatur (agar total & ranking Top Spender otomatis update)")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("nominal")
          .setDescription("Nominal donasi dalam Rupiah (contoh: 50000). Kosongkan jika ingin buka form modal")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("catatan")
          .setDescription("Pesan atau catatan donatur (opsional)")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("nama")
          .setDescription("Nama donatur jika bukan member Discord (opsional)")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("sumber")
          .setDescription("Platform/sumber donasi (opsional)")
          .addChoices(
            { name: "Direct / QRIS / Transfer", value: "manual" },
            { name: "Saweria", value: "saweria" },
            { name: "Trakteer", value: "trakteer" },
            { name: "BagiBagi", value: "bagibagi" },
            { name: "Sociabuzz", value: "sociabuzz" }
          )
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set-channel")
      .setDescription("Atur channel tujuan announce donasi")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel target announce donasi")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set-role")
      .setDescription("Atur ping @everyone atau role tertentu saat announce donasi (kosongkan = mati)")
      .addRoleOption((option) =>
        option
          .setName("role")
          .setDescription("Pilih @everyone atau role tertentu (kosongkan untuk matikan ping)")
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set-support-url")
      .setDescription("Pasang/hapus tombol kedua (link Saweria/Trakteer/info donasi)")
      .addStringOption((option) =>
        option
          .setName("url")
          .setDescription("URL halaman donasi (contoh: https://saweria.co/murphy). Kosongkan untuk hapus")
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set-saweria-bridge")
      .setDescription("Hubungkan channel Webhook Discord Saweria agar otomatis jadi kartu Murphy & Top Spender")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel tempat Webhook Discord Saweria mengirim pesan (kosongkan untuk matikan)")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("webhook")
      .setDescription("Lihat URL Webhook otomatis untuk Saweria / Trakteer / BagiBagi / Sociabuzz")
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("webhook-reset")
      .setDescription("Buat ulang secret token Webhook jika token lama bocor")
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("test")
      .setDescription("Kirim preview kartu announce donasi + tombol leaderboard (tanpa ubah data asli)")
      .addUserOption((option) =>
        option
          .setName("member")
          .setDescription("Member untuk preview (default: kamu sendiri)")
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("status")
      .setDescription("Lihat konfigurasi sistem donasi & status link leaderboard")
  );

module.exports = {
  adminOnly: true,
  slashData,
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Command ini hanya bisa dipakai di server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!hasDonationAdminPermission(interaction.member)) {
      await interaction.reply({
        content: "Kamu butuh permission Manage Server atau Manage Messages untuk mengelola donasi.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "set-channel") {
      await setDonationChannel(interaction);
      return;
    }

    if (subcommand === "set-role") {
      await setDonationPingRole(interaction);
      return;
    }

    if (subcommand === "set-support-url") {
      await setDonationSupportUrl(interaction);
      return;
    }

    if (subcommand === "kirim") {
      await handleQuickDonationSlash(interaction, client);
      return;
    }

    if (subcommand === "set-saweria-bridge") {
      await setDonationBridgeChannel(interaction);
      return;
    }

    if (subcommand === "webhook") {
      await showDonationWebhookInfo(interaction, client, false);
      return;
    }

    if (subcommand === "webhook-reset") {
      await showDonationWebhookInfo(interaction, client, true);
      return;
    }

    if (subcommand === "test") {
      await handleTestDonationSlash(interaction, client);
      return;
    }

    if (subcommand === "status") {
      await showDonationSettings(interaction, client);
    }
  }
};
