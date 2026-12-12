const {
  ActionRowBuilder,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");
const {
  deleteSticky,
  getSticky,
  listStickies,
  upsertSticky
} = require("../../services/stickyStore");

const DEFAULT_STICKY_TITLE = "Murphy Pinned Chat";
const DEFAULT_STAGE_TITLE = "Stage Pinned Chat";
const DEFAULT_COOLDOWN_SECONDS = 20;
const DEFAULT_STAGE_COOLDOWN_SECONDS = 8;
const MIN_COOLDOWN_SECONDS = 3;
const MAX_COOLDOWN_SECONDS = 300;
const STICKY_MODAL_PREFIX = "sticky:modal:";

const SUPPORTED_STICKY_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildStageVoice,
  ChannelType.GuildVoice,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

const refreshLocks = new Map();
const pendingBumpTimers = new Map();

function isStageOrVoiceChannel(channel) {
  return Boolean(
    channel
    && (channel.type === ChannelType.GuildStageVoice || channel.type === ChannelType.GuildVoice)
  );
}

function isSupportedStickyChannel(channel) {
  return Boolean(
    channel
    && SUPPORTED_STICKY_CHANNEL_TYPES.includes(channel.type)
    && channel.isTextBased?.()
  );
}

function getDefaultCooldownForChannel(channel) {
  return isStageOrVoiceChannel(channel)
    ? DEFAULT_STAGE_COOLDOWN_SECONDS
    : DEFAULT_COOLDOWN_SECONDS;
}

function clampCooldown(value, fallback = DEFAULT_COOLDOWN_SECONDS) {
  const parsed = Number.parseInt(String(value ?? fallback), 10);

  if (!Number.isInteger(parsed)) {
    return fallback;
  }

  return Math.max(MIN_COOLDOWN_SECONDS, Math.min(MAX_COOLDOWN_SECONDS, parsed));
}

function normalizeDisplayMode(raw) {
  return String(raw || "embed").toLowerCase() === "plain" ? "plain" : "embed";
}

function hasStickyPermission(member) {
  return Boolean(
    member?.permissions?.has(PermissionFlagsBits.ManageMessages)
    || member?.permissions?.has(PermissionFlagsBits.ManageGuild)
    || member?.permissions?.has(PermissionFlagsBits.ManageChannels)
  );
}

function clearPendingBumpTimer(guildId, channelId) {
  const key = `${guildId}:${channelId}`;
  const timer = pendingBumpTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    pendingBumpTimers.delete(key);
  }
}

function buildStickyEmbed(guild, sticky, channel = null) {
  const iconURL = guild.iconURL({
    extension: "png",
    forceStatic: true,
    size: 128
  });

  const isStage = sticky.channelType === ChannelType.GuildStageVoice
    || channel?.type === ChannelType.GuildStageVoice;
  const fallbackTitle = isStage ? DEFAULT_STAGE_TITLE : DEFAULT_STICKY_TITLE;
  const displayTitle = sticky.title || fallbackTitle;

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({
      name: isStage ? "📌 Stage Pinned Chat" : "📌 Murphy Pinned Chat",
      iconURL: iconURL || undefined
    })
    .setTitle(displayTitle)
    .setDescription(sticky.content)
    .setFooter({
      text: `Murphy. | path of our own. • Auto-stay ${sticky.cooldownSeconds}s`,
      iconURL: iconURL || undefined
    })
    .setTimestamp();
}

function buildStickyMessagePayload(guild, sticky, channel = null) {
  if (normalizeDisplayMode(sticky.displayMode) === "plain") {
    const isStage = sticky.channelType === ChannelType.GuildStageVoice
      || channel?.type === ChannelType.GuildStageVoice;
    const title = String(sticky.title || "").trim();
    const header = title
      ? `📌 **${title}**`
      : (isStage ? "📌 **Stage Pinned Chat**" : "📌 **Pinned Chat**");

    return {
      content: `${header}\n${sticky.content}`.slice(0, 2000),
      allowedMentions: { parse: [] }
    };
  }

  return {
    embeds: [buildStickyEmbed(guild, sticky, channel)],
    allowedMentions: { parse: [] }
  };
}

function buildSuccessEmbed(title, description) {
  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "Murphy. | path of our own." })
    .setTimestamp();
}

function buildErrorEmbed(description) {
  return new EmbedBuilder()
    .setColor("#ef4444")
    .setTitle("Pinned Chat Error")
    .setDescription(description)
    .setFooter({ text: "Murphy. | path of our own." })
    .setTimestamp();
}

function buildStickyListEmbed(guild, entries, heading = "Daftar Pinned / Sticky Chat Aktif") {
  const embed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(heading)
    .setFooter({
      text: "Murphy. | path of our own."
    })
    .setTimestamp();

  if (!entries.length) {
    embed.setDescription("Belum ada pinned / sticky chat aktif.");
    return embed;
  }

  embed.setDescription(entries.map((entry) => {
    const modeLabel = normalizeDisplayMode(entry.displayMode) === "plain" ? "Teks Simpel" : "Embed";
    const typeTag = entry.channelType === ChannelType.GuildStageVoice ? " *(Stage)*" : "";
    return [
      `**<#${entry.channelId}>**${typeTag}`,
      `Judul: ${entry.title || DEFAULT_STICKY_TITLE}`,
      `Mode: \`${modeLabel}\` • Cooldown: \`${entry.cooldownSeconds}s\``,
      `Status: ${entry.messageId ? "aktif" : "belum terkirim"}`
    ].join("\n");
  }).join("\n\n"));

  return embed;
}

function buildStickyModal(customId, existing = null, isStage = false) {
  const modal = new ModalBuilder()
    .setCustomId(customId)
    .setTitle(
      existing
        ? (isStage ? "Edit Stage Pinned Chat" : "Edit Pinned / Sticky Chat")
        : (isStage ? "Buat Stage Pinned Chat" : "Buat Pinned / Sticky Chat")
    );

  const titleInput = new TextInputBuilder()
    .setCustomId("title")
    .setLabel("Judul Pinned Chat (opsional)")
    .setPlaceholder(isStage ? "Contoh: Info Stage Hari Ini" : "Contoh: Info Channel")
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(100)
    .setValue(existing?.title || "");

  const contentInput = new TextInputBuilder()
    .setCustomId("content")
    .setLabel("Isi Pesan Pinned Chat")
    .setPlaceholder("Tulis aturan, topik stage, link request, dll...")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(1800)
    .setValue(existing?.content || "");

  modal.addComponents(
    new ActionRowBuilder().addComponents(titleInput),
    new ActionRowBuilder().addComponents(contentInput)
  );

  return modal;
}

function makeModalId(mode, channelId, cooldownSeconds, displayMode = "embed") {
  return `${STICKY_MODAL_PREFIX}${mode}:${channelId}:${clampCooldown(cooldownSeconds)}:${normalizeDisplayMode(displayMode)}`;
}

function parseModalId(customId) {
  if (!customId.startsWith(STICKY_MODAL_PREFIX)) {
    return null;
  }

  const raw = customId.slice(STICKY_MODAL_PREFIX.length).split(":");

  if (raw.length < 3) {
    return null;
  }

  return {
    mode: raw[0],
    channelId: raw[1],
    cooldownSeconds: clampCooldown(raw[2]),
    displayMode: normalizeDisplayMode(raw[3] || "embed")
  };
}

async function deleteStickyMessage(client, sticky) {
  if (!sticky?.guildId || !sticky?.channelId) {
    return;
  }

  clearPendingBumpTimer(sticky.guildId, sticky.channelId);

  if (!sticky.messageId) {
    return;
  }

  const channel = await client.channels.fetch(sticky.channelId).catch(() => null);

  if (!channel || !channel.isTextBased()) {
    return;
  }

  const existingMessage = await channel.messages.fetch(sticky.messageId).catch(() => null);

  if (existingMessage) {
    await existingMessage.delete().catch(() => null);
  }
}

function scheduleTrailingBump(client, guildId, channelId, delayMs) {
  const key = `${guildId}:${channelId}`;
  if (pendingBumpTimers.has(key)) {
    return;
  }

  const safeDelay = Math.max(1000, Math.min(delayMs, MAX_COOLDOWN_SECONDS * 1000));
  const timer = setTimeout(() => {
    pendingBumpTimers.delete(key);
    const current = getSticky(guildId, channelId);
    if (!current) {
      return;
    }
    refreshStickyMessage(client, current, { force: false, skipIfLast: true }).catch((error) => {
      console.error(`[Sticky] Trailing bump failed for ${key}:`, error.message);
    });
  }, safeDelay);

  if (typeof timer.unref === "function") {
    timer.unref();
  }

  pendingBumpTimers.set(key, timer);
}

async function refreshStickyMessage(client, sticky, options = {}) {
  if (!sticky?.guildId || !sticky?.channelId) {
    return {
      ok: false,
      reason: "Sticky tidak valid."
    };
  }

  const key = `${sticky.guildId}:${sticky.channelId}`;

  if (refreshLocks.has(key)) {
    return refreshLocks.get(key);
  }

  const task = (async () => {
    const latest = getSticky(sticky.guildId, sticky.channelId) || sticky;
    const now = Date.now();
    const lastBumpAt = Number.parseInt(String(latest.lastBumpAt || "0"), 10) || 0;
    const cooldownMs = clampCooldown(latest.cooldownSeconds) * 1000;

    if (!options.force && lastBumpAt && (now - lastBumpAt) < cooldownMs) {
      const remainingMs = cooldownMs - (now - lastBumpAt) + 250;
      scheduleTrailingBump(client, latest.guildId, latest.channelId, remainingMs);
      return {
        ok: true,
        skipped: true,
        scheduled: true,
        sticky: latest
      };
    }

    clearPendingBumpTimer(latest.guildId, latest.channelId);

    const guild = client.guilds.cache.get(latest.guildId)
      || await client.guilds.fetch(latest.guildId).catch(() => null);

    if (!guild) {
      return {
        ok: false,
        reason: "Guild tidak ditemukan."
      };
    }

    const channel = guild.channels.cache.get(latest.channelId)
      || await guild.channels.fetch(latest.channelId).catch(() => null);

    if (!channel || !channel.isTextBased()) {
      return {
        ok: false,
        reason: "Channel tidak ditemukan atau tidak mendukung chat."
      };
    }

    // Jika pesan sticky sudah menjadi pesan paling bawah di channel, tidak perlu hapus & kirim ulang
    if (!options.force && options.skipIfLast && latest.messageId && channel.lastMessageId === latest.messageId) {
      return {
        ok: true,
        skipped: true,
        sticky: latest
      };
    }

    if (latest.messageId) {
      const oldMessage = await channel.messages.fetch(latest.messageId).catch(() => null);
      if (oldMessage) {
        await oldMessage.delete().catch(() => null);
      }
    }

    const payload = buildStickyMessagePayload(guild, latest, channel);
    const sent = await channel.send(payload).catch((error) => {
      throw new Error(error.message || "Gagal mengirim pinned chat. Cek izin Send Messages & Embed Links bot di channel tersebut.");
    });

    const updated = upsertSticky(latest.guildId, latest.channelId, {
      ...latest,
      channelType: channel.type,
      messageId: sent.id,
      lastBumpAt: String(Date.now())
    });

    return {
      ok: true,
      sticky: updated,
      message: sent
    };
  })()
    .finally(() => {
      refreshLocks.delete(key);
    });

  refreshLocks.set(key, task);
  return task;
}

async function saveAndPublishSticky({
  client,
  guildId,
  channel,
  userId,
  title,
  content,
  cooldownSeconds,
  displayMode
}) {
  const current = getSticky(guildId, channel.id);
  const defaultTitle = channel.type === ChannelType.GuildStageVoice
    ? DEFAULT_STAGE_TITLE
    : DEFAULT_STICKY_TITLE;
  const resolvedCooldown = clampCooldown(
    cooldownSeconds ?? current?.cooldownSeconds,
    getDefaultCooldownForChannel(channel)
  );
  const resolvedMode = normalizeDisplayMode(displayMode || current?.displayMode || "embed");

  upsertSticky(guildId, channel.id, {
    title: String(title || "").trim() || current?.title || defaultTitle,
    content: String(content || "").trim(),
    channelType: channel.type,
    displayMode: resolvedMode,
    cooldownSeconds: resolvedCooldown,
    createdBy: current?.createdBy || userId,
    updatedBy: userId,
    createdAt: current?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messageId: current?.messageId || "",
    lastBumpAt: "0"
  });

  return refreshStickyMessage(client, getSticky(guildId, channel.id), { force: true });
}

async function openStickyCreateModal(interaction, options = {}) {
  const channel = options.channel
    || interaction.options.getChannel("channel")
    || interaction.channel;

  if (!isSupportedStickyChannel(channel)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Pinned / sticky chat hanya bisa dipasang di channel text, Stage, Voice chat, atau thread.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const rawCooldown = options.cooldownSeconds ?? interaction.options.getInteger("cooldown_seconds");
  const cooldownSeconds = clampCooldown(rawCooldown, getDefaultCooldownForChannel(channel));
  const displayMode = normalizeDisplayMode(options.displayMode || interaction.options.getString("tampilan") || "embed");
  const existing = getSticky(interaction.guildId, channel.id);

  await interaction.showModal(buildStickyModal(
    makeModalId(existing ? "edit" : "create", channel.id, cooldownSeconds, displayMode),
    existing,
    channel.type === ChannelType.GuildStageVoice
  ));
}

async function openStickyEditModal(interaction, options = {}) {
  const channel = options.channel
    || interaction.options.getChannel("channel")
    || interaction.channel;
  const sticky = channel ? getSticky(interaction.guildId, channel.id) : null;

  if (!sticky) {
    await interaction.reply({
      embeds: [buildErrorEmbed(`Belum ada pinned / sticky chat aktif di ${channel || "channel ini"}.`)],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const cooldownOption = options.cooldownSeconds ?? interaction.options.getInteger("cooldown_seconds");
  const cooldownSeconds = clampCooldown(cooldownOption ?? sticky.cooldownSeconds, getDefaultCooldownForChannel(channel));
  const displayMode = normalizeDisplayMode(options.displayMode || interaction.options.getString("tampilan") || sticky.displayMode);

  await interaction.showModal(buildStickyModal(
    makeModalId("edit", channel.id, cooldownSeconds, displayMode),
    sticky,
    channel.type === ChannelType.GuildStageVoice
  ));
}

async function removeStickyNote(interaction, client, options = {}) {
  const channel = options.channel
    || interaction.options.getChannel("channel")
    || interaction.channel;
  const sticky = channel ? deleteSticky(interaction.guildId, channel.id) : null;

  if (!sticky) {
    await interaction.reply({
      embeds: [buildErrorEmbed(`Tidak ada pinned / sticky chat aktif di ${channel || "channel ini"}.`)],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await deleteStickyMessage(client, sticky);

  await interaction.reply({
    embeds: [buildSuccessEmbed("Pinned Chat Dihapus", `Pinned / sticky chat di ${channel} berhasil dimatikan dan dihapus.`)],
    flags: MessageFlags.Ephemeral
  });
}

async function resendStickyNote(interaction, client, options = {}) {
  const channel = options.channel
    || interaction.options.getChannel("channel")
    || interaction.channel;
  const sticky = channel ? getSticky(interaction.guildId, channel.id) : null;

  if (!sticky) {
    await interaction.reply({
      embeds: [buildErrorEmbed(`Tidak ada pinned / sticky chat aktif di ${channel || "channel ini"}.`)],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await refreshStickyMessage(client, sticky, { force: true }).catch((err) => ({
    ok: false,
    reason: err.message
  }));

  if (!result.ok) {
    await interaction.editReply({
      embeds: [buildErrorEmbed(result.reason || "Gagal mengirim ulang pinned chat.")]
    });
    return;
  }

  await interaction.editReply({
    embeds: [buildSuccessEmbed("Pinned Chat Di-refresh", `Pinned / sticky chat di ${channel} sudah diturunkan ke paling bawah.`)]
  });
}

async function listStickyNotes(interaction, options = {}) {
  const stageOnly = Boolean(options.stageOnly);
  const entries = listStickies((entry) => (
    entry.guildId === interaction.guildId
    && (!stageOnly || entry.channelType === ChannelType.GuildStageVoice || entry.channelType === ChannelType.GuildVoice)
  ));

  await interaction.reply({
    embeds: [
      buildStickyListEmbed(
        interaction.guild,
        entries,
        stageOnly ? "Daftar Stage Pinned Chat Aktif" : "Daftar Pinned / Sticky Chat Aktif"
      )
    ],
    flags: MessageFlags.Ephemeral
  });
}

async function handleStickyModalSubmit(interaction, client) {
  const meta = parseModalId(interaction.customId);

  if (!meta) {
    return false;
  }

  if (!interaction.inGuild()) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Pinned chat hanya bisa diatur di server.")],
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  if (!hasStickyPermission(interaction.member)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Kamu tidak punya izin untuk mengatur pinned chat.")],
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);

  const channel = interaction.guild.channels.cache.get(meta.channelId)
    || await interaction.guild.channels.fetch(meta.channelId).catch(() => null);

  if (!isSupportedStickyChannel(channel)) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Channel target tidak ditemukan atau tidak mendukung chat.")]
    }).catch(() => null);
    return true;
  }

  const content = interaction.fields.getTextInputValue("content")?.trim();
  const defaultTitle = channel.type === ChannelType.GuildStageVoice
    ? DEFAULT_STAGE_TITLE
    : DEFAULT_STICKY_TITLE;
  const title = interaction.fields.getTextInputValue("title")?.trim() || defaultTitle;

  if (!content) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Isi pinned chat tidak boleh kosong.")]
    }).catch(() => null);
    return true;
  }

  const current = getSticky(interaction.guildId, channel.id);

  if (meta.mode === "edit" && !current) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Pinned chat di channel itu sudah tidak ada.")]
    }).catch(() => null);
    return true;
  }

  const result = await saveAndPublishSticky({
    client,
    guildId: interaction.guildId,
    channel,
    userId: interaction.user.id,
    title,
    content,
    cooldownSeconds: meta.cooldownSeconds,
    displayMode: meta.displayMode
  }).catch((error) => ({
    ok: false,
    reason: error.message
  }));

  if (!result.ok) {
    await interaction.editReply({
      embeds: [buildErrorEmbed(result.reason || "Gagal mengirim pinned chat.")]
    }).catch(() => null);
    return true;
  }

  await interaction.editReply({
    embeds: [
      buildSuccessEmbed(
        meta.mode === "edit" ? "Pinned Chat Diperbarui" : "Pinned Chat Aktif",
        `Pinned chat di ${channel} aktif dengan cooldown \`${meta.cooldownSeconds}s\` (tampilan: \`${meta.displayMode === "plain" ? "Teks Simpel" : "Embed"}\`).`
      )
    ]
  }).catch(() => null);

  return true;
}

async function handleStickyMessage(message, client) {
  const sticky = getSticky(message.guild.id, message.channel.id);

  if (!sticky) {
    return false;
  }

  const key = `${sticky.guildId}:${sticky.channelId}`;

  if (message.author?.id === client.user?.id) {
    if (sticky.messageId && message.id === sticky.messageId) {
      return false;
    }

    if (refreshLocks.has(key)) {
      return false;
    }
  }

  const result = await refreshStickyMessage(client, sticky, { force: false, skipIfLast: true }).catch(() => ({
    ok: false
  }));
  return Boolean(result.ok && !result.skipped);
}

const slashData = new SlashCommandBuilder()
  .setName("sticky")
  .setDescription("Kelola pinned / sticky chat (support Text, Stage, & Voice chat)")
  .setDMPermission(false)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("create")
      .setDescription("Buat pinned / sticky chat di channel ini atau channel pilihan")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel target (kosongkan = channel saat ini; support Stage & Voice)")
          .addChannelTypes(...SUPPORTED_STICKY_CHANNEL_TYPES)
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("cooldown_seconds")
          .setDescription("Jeda auto-refresh dalam detik (default: 8s Stage/Voice, 20s Text)")
          .setMinValue(MIN_COOLDOWN_SECONDS)
          .setMaxValue(MAX_COOLDOWN_SECONDS)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("tampilan")
          .setDescription("Gaya pesan pinned chat")
          .addChoices(
            { name: "Embed Murphy (Rapi & Menonjol)", value: "embed" },
            { name: "Teks Simpel (Ringkas untuk chat Stage)", value: "plain" }
          )
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("edit")
      .setDescription("Edit pinned / sticky chat yang sudah ada")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel target (kosongkan = channel saat ini)")
          .addChannelTypes(...SUPPORTED_STICKY_CHANNEL_TYPES)
          .setRequired(false)
      )
      .addIntegerOption((option) =>
        option
          .setName("cooldown_seconds")
          .setDescription("Jeda auto-refresh dalam detik")
          .setMinValue(MIN_COOLDOWN_SECONDS)
          .setMaxValue(MAX_COOLDOWN_SECONDS)
          .setRequired(false)
      )
      .addStringOption((option) =>
        option
          .setName("tampilan")
          .setDescription("Gaya pesan pinned chat")
          .addChoices(
            { name: "Embed Murphy (Rapi & Menonjol)", value: "embed" },
            { name: "Teks Simpel (Ringkas untuk chat Stage)", value: "plain" }
          )
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("remove")
      .setDescription("Hapus pinned / sticky chat dari channel")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel target (kosongkan = channel saat ini)")
          .addChannelTypes(...SUPPORTED_STICKY_CHANNEL_TYPES)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("resend")
      .setDescription("Paksa turunkan pinned / sticky chat ke paling bawah sekarang")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Channel target (kosongkan = channel saat ini)")
          .addChannelTypes(...SUPPORTED_STICKY_CHANNEL_TYPES)
          .setRequired(false)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("list")
      .setDescription("Lihat daftar pinned / sticky chat aktif di server")
  );

async function executeSlash(interaction, client) {
  if (!interaction.inGuild()) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Command sticky hanya bisa dipakai di server.")],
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

  if (subcommand === "create") {
    await openStickyCreateModal(interaction);
    return;
  }

  if (subcommand === "edit") {
    await openStickyEditModal(interaction);
    return;
  }

  if (subcommand === "remove") {
    await removeStickyNote(interaction, client);
    return;
  }

  if (subcommand === "resend") {
    await resendStickyNote(interaction, client);
    return;
  }

  if (subcommand === "list") {
    await listStickyNotes(interaction);
  }
}

module.exports = {
  DEFAULT_COOLDOWN_SECONDS,
  DEFAULT_STAGE_COOLDOWN_SECONDS,
  DEFAULT_STAGE_TITLE,
  MAX_COOLDOWN_SECONDS,
  MIN_COOLDOWN_SECONDS,
  SUPPORTED_STICKY_CHANNEL_TYPES,
  buildErrorEmbed,
  buildStickyEmbed,
  buildStickyListEmbed,
  buildSuccessEmbed,
  clampCooldown,
  deleteStickyMessage,
  executeSlash,
  getDefaultCooldownForChannel,
  handleStickyMessage,
  handleStickyModalSubmit,
  hasStickyPermission,
  isStageOrVoiceChannel,
  isSupportedStickyChannel,
  listStickyNotes,
  normalizeDisplayMode,
  openStickyCreateModal,
  openStickyEditModal,
  refreshStickyMessage,
  removeStickyNote,
  resendStickyNote,
  saveAndPublishSticky,
  slashData
};
