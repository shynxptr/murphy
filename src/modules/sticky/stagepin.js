const {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const {
  deleteSticky,
  getSticky
} = require("../../services/stickyStore");
const {
  DEFAULT_STAGE_COOLDOWN_SECONDS,
  DEFAULT_STAGE_TITLE,
  MAX_COOLDOWN_SECONDS,
  MIN_COOLDOWN_SECONDS,
  buildErrorEmbed,
  buildSuccessEmbed,
  clampCooldown,
  deleteStickyMessage,
  getDefaultCooldownForChannel,
  hasStickyPermission,
  isImageAttachment,
  isSupportedStickyChannel,
  listStickyNotes,
  normalizeDisplayMode,
  openStickyCreateModal,
  openStickyEditModal,
  removeStickyNote,
  resendStickyNote,
  saveAndPublishSticky
} = require("./stickySystem");

const STAGE_CHANNEL_TYPES = [
  ChannelType.GuildStageVoice,
  ChannelType.GuildVoice,
  ChannelType.GuildText
];

const slashData = new SlashCommandBuilder()
  .setName("stagepin")
  .setDescription("Pasang pinned chat / gambar yang selalu menempel di bawah chat Stage")
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set")
      .setDescription("Pasang / ganti pinned chat & gambar di Stage")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage / Voice target (kosongkan jika dipakai langsung di chat Stage)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
          .setRequired(false)
      )
      .addAttachmentOption((option) =>
        option
          .setName("gambar")
          .setDescription("Upload gambar / poster / QRIS untuk di-pin (opsional, bisa tanpa teks)")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("pesan")
          .setDescription("Isi teks pinned chat (opsional; kosongkan pesan & gambar untuk buka form modal)")
          .setMaxLength(1800)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("judul")
          .setDescription("Judul pinned chat (opsional, default: Stage Pinned Chat)")
          .setMaxLength(100)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("gambar_url")
          .setDescription("Atau tempel link gambar langsung https://... (opsional)")
          .setMaxLength(500)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("tampilan")
          .setDescription("Gaya tampilan pesan")
          .addChoices(
            { name: "Embed Murphy (Rapi & Menonjol)", value: "embed" },
            { name: "Teks Simpel (Ringkas untuk HP)", value: "plain" }
          )
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("cooldown")
          .setDescription(`Jeda turun otomatis dalam detik (default ${DEFAULT_STAGE_COOLDOWN_SECONDS}s)`)
          .setMinValue(MIN_COOLDOWN_SECONDS)
          .setMaxValue(MAX_COOLDOWN_SECONDS)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("edit")
      .setDescription("Edit isi atau gambar pinned chat Stage yang sedang aktif")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage target (kosongkan = channel saat ini)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
          .setRequired(false)
      )
      .addAttachmentOption((option) =>
        option
          .setName("gambar")
          .setDescription("Upload gambar baru untuk mengganti gambar lama (opsional)")
          .setRequired(false)
      )
      .addBooleanOption((option) =>
        option
          .setName("hapus_gambar")
          .setDescription("Hapus gambar yang sedang terpasang")
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("tampilan")
          .setDescription("Ubah gaya tampilan pesan (opsional)")
          .addChoices(
            { name: "Embed Murphy (Rapi & Menonjol)", value: "embed" },
            { name: "Teks Simpel (Ringkas untuk HP)", value: "plain" }
          )
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("cooldown")
          .setDescription("Ubah jeda turun otomatis dalam detik (opsional)")
          .setMinValue(MIN_COOLDOWN_SECONDS)
          .setMaxValue(MAX_COOLDOWN_SECONDS)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("off")
      .setDescription("Matikan dan hapus pinned chat dari Stage")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage target (kosongkan = channel saat ini)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("resend")
      .setDescription("Paksa turunkan pinned chat Stage ke paling bawah sekarang")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage target (kosongkan = channel saat ini)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("list")
      .setDescription("Lihat semua Stage / Voice yang sedang memakai pinned chat")
  );

module.exports = {
  name: "stagepin",
  aliases: ["pinchat", "pinstage", "stagechat"],
  description: "Pasang/matikan pinned chat atau gambar yang selalu menempel di bawah chat Stage.",
  category: "admin",
  usage: "stagepin [isi pesan] [+ attach gambar] | stagepin off",
  slashData,
  async execute(message, args, client) {
    if (!message.guild) return;

    if (!hasStickyPermission(message.member)) {
      await message.reply("Kamu butuh permission Manage Messages, Manage Channels, atau Manage Server untuk memakai pinned chat.");
      return;
    }

    if (!isSupportedStickyChannel(message.channel)) {
      await message.reply("Channel ini tidak mendukung pinned chat.");
      return;
    }

    const rawText = args.join(" ").trim();
    const firstWord = (args[0] || "").toLowerCase();
    const imageAttachment = message.attachments.find((att) => isImageAttachment(att)) || null;

    // Tampilkan status jika tanpa argumen DAN tanpa gambar
    if (!rawText && !imageAttachment) {
      const current = getSticky(message.guild.id, message.channel.id);
      if (!current) {
        await message.reply("Belum ada pinned chat aktif di channel ini.\nPakai `fstagepin <isi pesan>` (bisa sekalian lampirkan gambar!), atau `/stagepin set`.");
        return;
      }
      await message.reply(
        `Pinned chat aktif di ${message.channel}:\n**${current.title || DEFAULT_STAGE_TITLE}** (cooldown \`${current.cooldownSeconds}s\`)\nKetik \`fstagepin off\` untuk mematikan.`
      );
      return;
    }

    // Matikan pinned chat
    if (!imageAttachment && ["off", "hapus", "remove", "stop", "clear", "mati"].includes(firstWord) && args.length === 1) {
      const removed = deleteSticky(message.guild.id, message.channel.id);
      if (!removed) {
        await message.reply("Tidak ada pinned chat aktif di channel ini.");
        return;
      }
      await deleteStickyMessage(client, removed, { removeLocalImage: true });
      const reply = await message.reply("Pinned chat di channel ini sudah dimatikan & dihapus.").catch(() => null);
      if (reply) {
        setTimeout(() => reply.delete().catch(() => null), 8000);
      }
      return;
    }

    // Simpan gambar lokal DULU sebelum menghapus pesan command agar URL attachment tidak kedaluwarsa!
    const result = await saveAndPublishSticky({
      client,
      guildId: message.guild.id,
      channel: message.channel,
      userId: message.author.id,
      title: message.channel.type === ChannelType.GuildStageVoice ? DEFAULT_STAGE_TITLE : undefined,
      content: rawText,
      cooldownSeconds: getDefaultCooldownForChannel(message.channel),
      imageAttachment
    }).catch((error) => ({
      ok: false,
      reason: error.message
    }));

    if (message.deletable) {
      await message.delete().catch(() => null);
    }

    if (!result.ok) {
      const errMsg = await message.channel.send(result.reason || "Gagal memasang pinned chat.").catch(() => null);
      if (errMsg) {
        setTimeout(() => errMsg.delete().catch(() => null), 10000);
      }
    }
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        embeds: [buildErrorEmbed("Command ini hanya bisa dipakai di server.")],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!hasStickyPermission(interaction.member)) {
      await interaction.reply({
        embeds: [buildErrorEmbed("Kamu butuh permission Manage Messages, Manage Channels, atau Manage Server.")],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();
    const targetChannel = interaction.options.getChannel("stage") || interaction.channel;

    if (subcommand === "list") {
      await listStickyNotes(interaction, { stageOnly: true });
      return;
    }

    if (!isSupportedStickyChannel(targetChannel)) {
      await interaction.reply({
        embeds: [buildErrorEmbed("Pilih channel Stage, Voice, atau Text yang mendukung chat.")],
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (subcommand === "off") {
      await removeStickyNote(interaction, client, { channel: targetChannel });
      return;
    }

    if (subcommand === "resend") {
      await resendStickyNote(interaction, client, { channel: targetChannel });
      return;
    }

    if (subcommand === "edit") {
      const gambar = interaction.options.getAttachment("gambar");
      const clearImage = Boolean(interaction.options.getBoolean("hapus_gambar"));

      if (!gambar && !clearImage) {
        await openStickyEditModal(interaction, {
          channel: targetChannel,
          cooldownSeconds: interaction.options.getInteger("cooldown"),
          displayMode: interaction.options.getString("tampilan")
        });
        return;
      }

      const existing = getSticky(interaction.guildId, targetChannel.id);
      if (!existing) {
        await interaction.reply({
          embeds: [buildErrorEmbed(`Belum ada pinned chat aktif di ${targetChannel}.`)],
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const result = await saveAndPublishSticky({
        client,
        guildId: interaction.guildId,
        channel: targetChannel,
        userId: interaction.user.id,
        cooldownSeconds: interaction.options.getInteger("cooldown"),
        displayMode: interaction.options.getString("tampilan") || existing.displayMode,
        imageAttachment: gambar,
        clearImage
      }).catch((error) => ({
        ok: false,
        reason: error.message
      }));

      if (!result.ok) {
        await interaction.editReply({
          embeds: [buildErrorEmbed(result.reason || "Gagal memperbarui gambar Stage pinned chat.")]
        });
        return;
      }

      await interaction.editReply({
        embeds: [
          buildSuccessEmbed(
            "Stage Pinned Chat Diperbarui",
            clearImage
              ? `Gambar pada pinned chat di ${targetChannel} berhasil dihapus.`
              : `Gambar pada pinned chat di ${targetChannel} berhasil diperbarui!`
          )
        ]
      });
      return;
    }

    // subcommand === "set"
    const instantMessage = interaction.options.getString("pesan")?.trim() || "";
    const gambar = interaction.options.getAttachment("gambar");
    const gambarUrl = interaction.options.getString("gambar_url")?.trim() || "";
    const cooldownOption = interaction.options.getInteger("cooldown");
    const displayMode = normalizeDisplayMode(interaction.options.getString("tampilan") || "embed");

    // Jika pesan, gambar, dan gambar_url semua kosong -> buka Modal multi-baris!
    if (!instantMessage && !gambar && !gambarUrl) {
      await openStickyCreateModal(interaction, {
        channel: targetChannel,
        cooldownSeconds: cooldownOption,
        displayMode
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const title = interaction.options.getString("judul")?.trim() || DEFAULT_STAGE_TITLE;
    const cooldownSeconds = clampCooldown(cooldownOption, getDefaultCooldownForChannel(targetChannel));

    const result = await saveAndPublishSticky({
      client,
      guildId: interaction.guildId,
      channel: targetChannel,
      userId: interaction.user.id,
      title,
      content: instantMessage,
      cooldownSeconds,
      displayMode,
      imageAttachment: gambar,
      imageUrl: gambarUrl || undefined
    }).catch((error) => ({
      ok: false,
      reason: error.message
    }));

    if (!result.ok) {
      await interaction.editReply({
        embeds: [buildErrorEmbed(result.reason || "Gagal memasang Stage pinned chat.")]
      });
      return;
    }

    await interaction.editReply({
      embeds: [
        buildSuccessEmbed(
          "Stage Pinned Chat Aktif",
          `Pinned chat${gambar || gambarUrl ? " + 🖼️ gambar" : ""} di ${targetChannel} sudah aktif (cooldown \`${cooldownSeconds}s\`, tampilan: \`${displayMode === "plain" ? "Teks Simpel" : "Embed"}\`).\nBot akan otomatis menjaga pesan ini tetap di bagian paling bawah chat Stage!`
        )
      ]
    });
  }
};
