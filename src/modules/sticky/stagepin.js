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
  .setDescription("Pasang pinned chat yang selalu menempel di bawah chat Stage / Voice")
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("set")
      .setDescription("Pasang / ganti pinned chat di Stage (isi pesan langsung atau kosongkan untuk modal)")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage / Voice target (kosongkan jika dipakai langsung di chat Stage)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("pesan")
          .setDescription("Isi pesan pinned chat instan (kosongkan jika ingin tulis lewat form/multi-baris)")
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
      .setDescription("Edit isi pinned chat Stage yang sedang aktif")
      .addChannelOption((option) =>
        option
          .setName("stage")
          .setDescription("Channel Stage target (kosongkan = channel saat ini)")
          .addChannelTypes(...STAGE_CHANNEL_TYPES)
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
  description: "Pasang/matikan pinned chat yang selalu menempel di bawah chat Stage.",
  category: "admin",
  usage: "stagepin <isi pesan> | stagepin off",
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

    // Tampilkan status jika tanpa argumen
    if (!rawText) {
      const current = getSticky(message.guild.id, message.channel.id);
      if (!current) {
        await message.reply("Belum ada pinned chat aktif di channel ini.\nPakai `fstagepin <isi pesan>` untuk pasang, atau `/stagepin set` untuk form lengkap.");
        return;
      }
      await message.reply(
        `Pinned chat aktif di ${message.channel}:\n**${current.title || DEFAULT_STAGE_TITLE}** (cooldown \`${current.cooldownSeconds}s\`)\nKetik \`fstagepin off\` untuk mematikan.`
      );
      return;
    }

    // Matikan pinned chat
    if (["off", "hapus", "remove", "stop", "clear", "mati"].includes(firstWord) && args.length === 1) {
      const removed = deleteSticky(message.guild.id, message.channel.id);
      if (!removed) {
        await message.reply("Tidak ada pinned chat aktif di channel ini.");
        return;
      }
      await deleteStickyMessage(client, removed);
      const reply = await message.reply("Pinned chat di channel ini sudah dimatikan & dihapus.").catch(() => null);
      if (reply) {
        setTimeout(() => reply.delete().catch(() => null), 8000);
      }
      return;
    }

    // Hapus pesan perintah agar chat Stage tetap rapi
    if (message.deletable) {
      await message.delete().catch(() => null);
    }

    const result = await saveAndPublishSticky({
      client,
      guildId: message.guild.id,
      channel: message.channel,
      userId: message.author.id,
      title: message.channel.type === ChannelType.GuildStageVoice ? DEFAULT_STAGE_TITLE : undefined,
      content: rawText,
      cooldownSeconds: getDefaultCooldownForChannel(message.channel)
    }).catch((error) => ({
      ok: false,
      reason: error.message
    }));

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
      await openStickyEditModal(interaction, {
        channel: targetChannel,
        cooldownSeconds: interaction.options.getInteger("cooldown"),
        displayMode: interaction.options.getString("tampilan")
      });
      return;
    }

    // subcommand === "set"
    const instantMessage = interaction.options.getString("pesan")?.trim() || "";
    const cooldownOption = interaction.options.getInteger("cooldown");
    const displayMode = normalizeDisplayMode(interaction.options.getString("tampilan") || "embed");

    // Kalau opsi "pesan" kosong -> buka Modal supaya bisa tulis multi-baris!
    if (!instantMessage) {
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
      displayMode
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
          `Pinned chat di ${targetChannel} sudah aktif (cooldown \`${cooldownSeconds}s\`, tampilan: \`${displayMode === "plain" ? "Teks Simpel" : "Embed"}\`).\nBot akan otomatis menjaga pesan ini tetap di bagian paling bawah chat Stage!`
        )
      ]
    });
  }
};
