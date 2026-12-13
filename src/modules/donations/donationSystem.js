const crypto = require("node:crypto");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");
const { getGuildSettings, updateGuildSettings } = require("../../services/guildConfigService");
const {
  addDonatorValue,
  buildGuestDonatorKey,
  getDonatorBoardUrl,
  getDonatorRankInfo,
  refreshDonatorBoardForGuild
} = require("../leaderboards/leaderboardSystem");
const { listDonators } = require("../../services/leaderboardStore");
const { createDonationCard, formatRupiah } = require("./donationCard");

const DONATION_MODAL_PREFIX = "donation:modal:";
const DONATION_NAME_INPUT_ID = "donation_donor_name";
const DONATION_AMOUNT_INPUT_ID = "donation_amount";
const DONATION_DATE_INPUT_ID = "donation_date";
const DONATION_NOTE_INPUT_ID = "donation_note";

const DEFAULT_DONATION_SETTINGS = {
  channelId: "",
  bridgeChannelId: "",
  pingRoleId: "everyone",
  supportUrl: "",
  webhookSecret: "",
  roleTiers: [],
  roleTierMode: "highest",
  accentColor: "#38bdf8"
};

function normalizeRoleTiers(rawTiers) {
  if (!Array.isArray(rawTiers)) return [];
  const byRoleId = new Map();
  for (const item of rawTiers) {
    const roleId = String(item?.roleId || "").trim();
    const minAmount = Number.parseInt(String(item?.minAmount || 0), 10);
    if (!/^\d{17,20}$/.test(roleId) || !Number.isInteger(minAmount) || minAmount <= 0) {
      continue;
    }
    byRoleId.set(roleId, { roleId, minAmount });
  }
  return [...byRoleId.values()].sort((a, b) => a.minAmount - b.minAmount);
}

function normalizeRoleTierMode(rawMode) {
  return String(rawMode || "highest").toLowerCase() === "stack" ? "stack" : "highest";
}

function computeTargetTierRoles(tiers, mode, totalAmount) {
  const sorted = normalizeRoleTiers(tiers);
  const safeAmount = Math.max(0, Number(totalAmount) || 0);
  const unlocked = sorted.filter((tier) => safeAmount >= tier.minAmount);
  const highestTier = unlocked.length ? unlocked[unlocked.length - 1] : null;
  const resolvedMode = normalizeRoleTierMode(mode);

  const desiredIds = new Set();
  if (resolvedMode === "stack") {
    for (const tier of unlocked) {
      desiredIds.add(tier.roleId);
    }
  } else if (highestTier) {
    desiredIds.add(highestTier.roleId);
  }

  return {
    desiredIds,
    unlocked,
    highestTier,
    mode: resolvedMode
  };
}

function isEveryonePing(guildId, pingRoleId) {
  return pingRoleId === "everyone" || (Boolean(guildId) && pingRoleId === guildId);
}

const RECENT_TX_TTL_MS = 24 * 60 * 60 * 1000;
const recentDonationTxIds = new Map();

function pruneRecentTxIds() {
  const now = Date.now();
  for (const [key, ts] of recentDonationTxIds.entries()) {
    if (now - ts > RECENT_TX_TTL_MS) {
      recentDonationTxIds.delete(key);
    }
  }
}

function markAndCheckDuplicateTx(guildId, txId) {
  const cleanId = String(txId || "").trim();
  if (!cleanId) return false;
  pruneRecentTxIds();
  const key = `${guildId}:${cleanId}`;
  if (recentDonationTxIds.has(key)) {
    return true;
  }
  recentDonationTxIds.set(key, Date.now());
  if (recentDonationTxIds.size > 500) {
    const oldest = recentDonationTxIds.keys().next().value;
    recentDonationTxIds.delete(oldest);
  }
  return false;
}

function generateWebhookSecret() {
  return crypto.randomBytes(16).toString("hex");
}

function getDonationSettings(guildId) {
  const settings = getGuildSettings(guildId, {
    donations: DEFAULT_DONATION_SETTINGS
  }).donations;

  return {
    ...DEFAULT_DONATION_SETTINGS,
    ...(settings || {}),
    roleTiers: normalizeRoleTiers(settings?.roleTiers),
    roleTierMode: normalizeRoleTierMode(settings?.roleTierMode)
  };
}

function updateDonationSettings(guildId, updater) {
  return updateGuildSettings(guildId, (current) => {
    const nextSettings = updater({
      ...DEFAULT_DONATION_SETTINGS,
      ...(current.donations || {})
    });

    return {
      ...current,
      donations: {
        ...DEFAULT_DONATION_SETTINGS,
        ...(nextSettings || {})
      }
    };
  });
}

function ensureDonationWebhookSecret(guildId, forceRotate = false) {
  const current = getDonationSettings(guildId);
  if (!forceRotate && current.webhookSecret) {
    return current.webhookSecret;
  }
  const nextSecret = generateWebhookSecret();
  updateDonationSettings(guildId, (settings) => ({
    ...settings,
    webhookSecret: nextSecret
  }));
  return nextSecret;
}

function hasDonationAdminPermission(member) {
  return member.permissions.has(PermissionFlagsBits.ManageGuild)
    || member.permissions.has(PermissionFlagsBits.ManageMessages);
}

function parseAmount(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  // Hapus desimal ",00" atau ".00" di belakang (misal "Rp 50.000,00" -> "50000")
  const withoutDecimals = String(raw || "").trim().replace(/[,.]00\b/g, "");
  const normalized = withoutDecimals.replace(/[^\d]/g, "");
  return Number.parseInt(normalized, 10);
}

function isValidHttpUrl(raw) {
  try {
    const parsed = new URL(String(raw || "").trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function getGuildIconUrl(guild) {
  return guild.iconURL({
    extension: "png",
    forceStatic: true,
    size: 128
  }) || null;
}

function isSupportedDonationChannel(channel) {
  return Boolean(channel?.isTextBased?.() && channel?.messages);
}

function buildErrorEmbed(description) {
  return new EmbedBuilder()
    .setColor("#ef4444")
    .setTitle("Donation Error")
    .setDescription(description)
    .setFooter({ text: "Murphy. | path of our own." })
    .setTimestamp();
}

function buildSuccessEmbed(title, description) {
  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "Murphy. | path of our own." })
    .setTimestamp();
}

function buildDonationStatusEmbed(guild, client) {
  const settings = getDonationSettings(guild.id);
  const boardUrl = getDonatorBoardUrl(guild, client);
  const webhookCfg = client?.config?.donationWebhook || {};
  const webhookEnabled = webhookCfg.enabled !== false;

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle("Pengaturan Murphy Donation System")
    .addFields(
      {
        name: "Channel Announce Donasi",
        value: settings.channelId ? `<#${settings.channelId}>` : "Belum diatur (`/donasi set-channel`)",
        inline: false
      },
      {
        name: "Link Leaderboard Top Spender",
        value: boardUrl
          ? `[Terhubung ke Top Spender Board](${boardUrl})`
          : "Belum diatur (set dulu via `fsetleaderboardchannel #channel`)",
        inline: false
      },
      {
        name: "Role Ping Announce",
        value: isEveryonePing(guild.id, settings.pingRoleId)
          ? "@everyone"
          : (settings.pingRoleId ? `<@&${settings.pingRoleId}>` : "Dimatikan (tidak ping role)"),
        inline: true
      },
      {
        name: "Tombol Support URL",
        value: settings.supportUrl ? `[Aktif](${settings.supportUrl})` : "Tidak dipasang",
        inline: true
      },
      {
        name: "Auto-Role Top Spender",
        value: settings.roleTiers.length
          ? [
            `Mode: **${settings.roleTierMode === "stack" ? "Stack (Tumpuk semua tier)" : "Upgrade (1 role tertinggi)"}**`,
            ...settings.roleTiers.map((t, idx) => `${idx + 1}. ≥ **${formatRupiah(t.minAmount)}** → <@&${t.roleId}>`)
          ].join("\n")
          : "Belum ada tier (`/donasi tier-add`)",
        inline: false
      },
      {
        name: "Saweria Discord Bridge",
        value: settings.bridgeChannelId
          ? `<#${settings.bridgeChannelId}> *(aktif menangkap webhook Discord Saweria)*`
          : "Belum diatur (`/donasi set-saweria-bridge`)",
        inline: false
      },
      {
        name: "Mode Hybrid Webhook",
        value: webhookEnabled
          ? `Aktif (Port \`${webhookCfg.port || 3219}\`) — lihat URL di \`/donasi webhook\``
          : "Nonaktif di `.env`",
        inline: false
      }
    )
    .setFooter({
      text: "Murphy. | path of our own.",
      iconURL: getGuildIconUrl(guild) || undefined
    })
    .setTimestamp();
}

function buildDonationModal(member = null) {
  const displayName = member?.displayName || member?.user?.globalName || member?.user?.username || "";
  const modal = new ModalBuilder()
    .setCustomId(`${DONATION_MODAL_PREFIX}${member?.id || "manual"}`)
    .setTitle("Catat & Announce Donasi");

  const donorNameInput = new TextInputBuilder()
    .setCustomId(DONATION_NAME_INPUT_ID)
    .setLabel("Nama Donatur (opsional jika tag member)")
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(100);

  if (displayName) {
    donorNameInput.setValue(displayName.slice(0, 100));
  }

  const amountInput = new TextInputBuilder()
    .setCustomId(DONATION_AMOUNT_INPUT_ID)
    .setLabel("Nominal Donasi (Rp)")
    .setPlaceholder("Contoh: 50000 atau Rp 50.000")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(30);

  const dateInput = new TextInputBuilder()
    .setCustomId(DONATION_DATE_INPUT_ID)
    .setLabel("Tanggal (opsional, kosong = hari ini)")
    .setPlaceholder("Contoh: 12/12/2026 atau kosongkan")
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(40);

  const noteInput = new TextInputBuilder()
    .setCustomId(DONATION_NOTE_INPUT_ID)
    .setLabel("Pesan / Catatan Donatur (opsional)")
    .setPlaceholder("Contoh: Semangat terus buat Murphy!")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(300);

  modal.addComponents(
    new ActionRowBuilder().addComponents(donorNameInput),
    new ActionRowBuilder().addComponents(amountInput),
    new ActionRowBuilder().addComponents(dateInput),
    new ActionRowBuilder().addComponents(noteInput)
  );

  return modal;
}

function parseDonationModalId(customId) {
  if (!customId.startsWith(DONATION_MODAL_PREFIX)) {
    return null;
  }

  const donorId = customId.slice(DONATION_MODAL_PREFIX.length);
  return {
    donorId: donorId && donorId !== "manual" ? donorId : ""
  };
}

function parseDonationDate(raw) {
  const value = String(raw || "").trim();
  if (!value) {
    return new Date();
  }

  const normalized = value.replace(/\./g, "/").replace(/-/g, "/");
  const dayFirstMatch = normalized.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);

  if (dayFirstMatch) {
    const [, day, month, year] = dayFirstMatch;
    const parsed = new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0, 0);
    if (
      parsed.getFullYear() === Number(year)
      && parsed.getMonth() === (Number(month) - 1)
      && parsed.getDate() === Number(day)
    ) {
      return parsed;
    }
  }

  const isoMatch = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const parsed = new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0, 0);
    if (
      parsed.getFullYear() === Number(year)
      && parsed.getMonth() === (Number(month) - 1)
      && parsed.getDate() === Number(day)
    ) {
      return parsed;
    }
  }

  return null;
}

function formatDonationDate(date) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date());
}

async function resolveDonationChannel(guild) {
  const settings = getDonationSettings(guild.id);
  if (!settings.channelId) {
    return null;
  }

  const channel = guild.channels.cache.get(settings.channelId)
    || await guild.channels.fetch(settings.channelId).catch(() => null);

  return isSupportedDonationChannel(channel) ? channel : null;
}

/**
 * Mencocokkan donatur dari webhook (Saweria/Trakteer/BagiBagi/Sociabuzz)
 * dengan member Discord server secara otomatis lewat ID, @username, atau nama.
 */
async function resolveWebhookDonorMember(guild, donorName = "", note = "", explicitUserId = "") {
  if (!guild) return null;

  const tryFetchId = async (rawId) => {
    if (!rawId || !/^\d{17,20}$/.test(rawId)) return null;
    const member = guild.members.cache.get(rawId)
      || await guild.members.fetch(rawId).catch(() => null);
    return member && !member.user.bot ? member : null;
  };

  // 1. Explicit Discord user ID
  if (explicitUserId) {
    const byExplicit = await tryFetchId(String(explicitUserId).replace(/[^\d]/g, ""));
    if (byExplicit) return byExplicit;
  }

  const combinedText = `${donorName || ""} ${note || ""}`;

  // 2. Mention <@123456...> atau raw Discord snowflake ID di nama/pesan
  const idMatch = combinedText.match(/<@!?(\d{17,20})>|\b(\d{17,20})\b/);
  if (idMatch) {
    const byId = await tryFetchId(idMatch[1] || idMatch[2]);
    if (byId) return byId;
  }

  // Ensure cache has members for username matching
  if (guild.members.cache.size < Math.min(guild.memberCount || 0, 50)) {
    await guild.members.fetch().catch(() => null);
  }

  const members = [...guild.members.cache.values()].filter((m) => !m.user.bot);
  const normalizeClean = (val) => String(val || "").toLowerCase().replace(/[^a-z0-9._]/g, "");
  const findByNameToken = (rawToken) => {
    const token = String(rawToken || "").trim().replace(/^@/, "").toLowerCase();
    if (!token || token.length < 2) return null;

    // Exact match username / globalName / displayName
    const exact = members.find((m) => (
      m.user.username.toLowerCase() === token
      || (m.user.globalName && m.user.globalName.toLowerCase() === token)
      || (m.displayName && m.displayName.toLowerCase() === token)
    ));
    if (exact) return exact;

    // Clean match (abaikan simbol dekorasi nickname seperti "✦ sensen" / "| AFK | sensen") jika unik
    const cleanToken = normalizeClean(token);
    if (cleanToken.length >= 3) {
      const candidates = members.filter((m) => (
        normalizeClean(m.user.username) === cleanToken
        || normalizeClean(m.user.globalName) === cleanToken
        || normalizeClean(m.displayName) === cleanToken
        || (m.displayName && m.displayName.toLowerCase().split(/[\s|•·/]+/).includes(token))
      ));
      if (candidates.length === 1) {
        return candidates[0];
      }
    }
    return null;
  };

  // 3. Pola "@username" di dalam pesan atau nama
  const handleMatches = [...combinedText.matchAll(/@([a-zA-Z0-9._]{2,32})/g)];
  for (const match of handleMatches) {
    const found = findByNameToken(match[1]);
    if (found) return found;
  }

  // 4. Nama donatur persis sama dengan username / displayName member
  const cleanName = String(donorName || "").trim();
  if (cleanName && !/^(anonim|anonymous|someone|seseorang|guest)$/i.test(cleanName)) {
    const found = findByNameToken(cleanName);
    if (found) return found;
  }

  return null;
}

function buildDonationActionRow(boardUrl, supportUrl) {
  const buttons = [];

  if (boardUrl && isValidHttpUrl(boardUrl)) {
    buttons.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Lihat Top Spender")
        .setEmoji("🏆")
        .setURL(boardUrl)
    );
  }

  if (supportUrl && isValidHttpUrl(supportUrl)) {
    buttons.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Ikut Support")
        .setEmoji("💙")
        .setURL(supportUrl)
    );
  }

  if (!buttons.length) {
    return [];
  }

  return [new ActionRowBuilder().addComponents(...buttons)];
}

async function syncDonatorAutoRolesForMember(guild, member, totalAmount) {
  if (!guild || !member || member.user?.bot) {
    return {
      ok: false,
      addedRoleIds: [],
      removedRoleIds: [],
      skippedRoleIds: [],
      highestTier: null
    };
  }

  const settings = getDonationSettings(guild.id);
  const tiers = normalizeRoleTiers(settings.roleTiers);
  if (!tiers.length) {
    return {
      ok: true,
      addedRoleIds: [],
      removedRoleIds: [],
      skippedRoleIds: [],
      highestTier: null
    };
  }

  const { desiredIds, highestTier } = computeTargetTierRoles(tiers, settings.roleTierMode, totalAmount);
  const addedRoleIds = [];
  const removedRoleIds = [];
  const skippedRoleIds = [];

  for (const tier of tiers) {
    const role = guild.roles.cache.get(tier.roleId)
      || await guild.roles.fetch(tier.roleId).catch(() => null);
    if (!role) continue;

    const shouldHave = desiredIds.has(tier.roleId);
    const hasRole = member.roles.cache.has(tier.roleId);

    if (shouldHave && !hasRole) {
      if (!role.editable) {
        skippedRoleIds.push(tier.roleId);
        continue;
      }
      const ok = await member.roles.add(role, `Auto-role Top Spender (${formatRupiah(totalAmount)})`).then(() => true).catch(() => false);
      if (ok) {
        addedRoleIds.push(tier.roleId);
      } else {
        skippedRoleIds.push(tier.roleId);
      }
    } else if (!shouldHave && hasRole) {
      if (!role.editable) {
        skippedRoleIds.push(tier.roleId);
        continue;
      }
      const ok = await member.roles.remove(role, "Penyesuaian tier Auto-role Top Spender").then(() => true).catch(() => false);
      if (ok) {
        removedRoleIds.push(tier.roleId);
      } else {
        skippedRoleIds.push(tier.roleId);
      }
    }
  }

  return {
    ok: true,
    addedRoleIds,
    removedRoleIds,
    skippedRoleIds,
    highestTier
  };
}

async function syncAllDonatorAutoRolesForGuild(guild) {
  const settings = getDonationSettings(guild.id);
  const tiers = normalizeRoleTiers(settings.roleTiers);

  if (!tiers.length) {
    return {
      ok: false,
      reason: "Belum ada tier auto-role yang diatur. Tambah dulu lewat `/donasi tier-add nominal:<Rp> role:@Role`."
    };
  }

  const allEntries = listDonators(guild.id);
  const amountByUserId = new Map();
  let guestSkipped = 0;

  for (const entry of allEntries) {
    const uid = String(entry?.userId || "");
    if (entry?.isGuest || uid.startsWith("guest:") || !/^\d{17,20}$/.test(uid)) {
      guestSkipped += 1;
      continue;
    }
    amountByUserId.set(uid, Number(entry.amount) || 0);
  }

  // Pastikan member cache terisi supaya bisa juga bersihkan member yg pegang role tier tapi tidak ada di DB
  await guild.members.fetch().catch(() => null);

  const tierRoleIds = new Set(tiers.map((t) => t.roleId));
  const targetUserIds = new Set(amountByUserId.keys());
  for (const member of guild.members.cache.values()) {
    if (member.user?.bot) continue;
    if (member.roles.cache.some((r) => tierRoleIds.has(r.id))) {
      targetUserIds.add(member.id);
    }
  }

  let checkedCount = 0;
  let updatedMembers = 0;
  let addedCount = 0;
  let removedCount = 0;
  let missingMembers = 0;
  const uneditableRoleIds = new Set();

  for (const userId of targetUserIds) {
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);
    if (!member) {
      missingMembers += 1;
      continue;
    }

    checkedCount += 1;
    const totalAmount = amountByUserId.get(userId) || 0;
    const res = await syncDonatorAutoRolesForMember(guild, member, totalAmount);

    if (res.addedRoleIds.length || res.removedRoleIds.length) {
      updatedMembers += 1;
      addedCount += res.addedRoleIds.length;
      removedCount += res.removedRoleIds.length;
    }
    for (const rid of res.skippedRoleIds) {
      uneditableRoleIds.add(rid);
    }
  }

  return {
    ok: true,
    dbCount: amountByUserId.size,
    checkedCount,
    updatedMembers,
    addedCount,
    removedCount,
    guestSkipped,
    missingMembers,
    uneditableRoleIds: [...uneditableRoleIds]
  };
}

/**
 * Core Hybrid Publisher: dipakai oleh Manual Slash/Modal DAN Webhook Otomatis!
 */
async function publishDonationAnnouncement(guild, client, {
  donorMember = null,
  donorName = "",
  amount = 0,
  note = "",
  source = "manual",
  date = new Date(),
  txId = "",
  isTest = false
}) {
  const targetChannel = await resolveDonationChannel(guild);
  if (!targetChannel) {
    return {
      ok: false,
      reason: "Channel donasi belum diatur atau tidak valid. Jalankan `/donasi set-channel` dulu."
    };
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    return {
      ok: false,
      reason: "Nominal donasi harus berupa angka lebih besar dari 0."
    };
  }

  if (!isTest && txId && markAndCheckDuplicateTx(guild.id, txId)) {
    return {
      ok: true,
      duplicate: true,
      reason: "Transaksi donasi ini sudah diproses sebelumnya."
    };
  }

  const settings = getDonationSettings(guild.id);
  const resolvedName = String(donorName || "").trim()
    || donorMember?.displayName
    || donorMember?.user?.globalName
    || donorMember?.user?.username
    || "Donatur Murphy";

  const resolvedHandle = donorMember ? `@${donorMember.user.username}` : "";
  const avatarUrl = donorMember
    ? donorMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
    : "";

  const leaderboardKey = donorMember ? donorMember.id : buildGuestDonatorKey(resolvedName);
  let rankBefore = null;
  let rankInfo = {
    amount: 0,
    rank: null,
    totalDonators: 0,
    gapToFirst: 0,
    isLeader: false
  };
  let refreshedBoard = false;
  let roleSyncResult = { addedRoleIds: [], removedRoleIds: [], skippedRoleIds: [], highestTier: null };

  if (!isTest) {
    rankBefore = getDonatorRankInfo(guild.id, leaderboardKey);
    addDonatorValue(
      guild.id,
      leaderboardKey,
      amount,
      donorMember ? { isGuest: false } : { displayName: resolvedName, isGuest: true }
    );
    rankInfo = getDonatorRankInfo(guild.id, leaderboardKey);
    refreshedBoard = await refreshDonatorBoardForGuild(guild, client).catch(() => false);
    if (donorMember) {
      roleSyncResult = await syncDonatorAutoRolesForMember(guild, donorMember, rankInfo.amount).catch(() => roleSyncResult);
    }
  } else {
    const existing = getDonatorRankInfo(guild.id, leaderboardKey);
    rankInfo = {
      ...existing,
      amount: (existing.amount || 0) + amount,
      rank: existing.rank || 1,
      isLeader: existing.rank === 1 || !existing.rank
    };
  }

  const isNewLeader = Boolean(
    rankInfo.rank === 1
    && (!rankBefore || rankBefore.rank !== 1)
  );

  const boardUrl = getDonatorBoardUrl(guild, client);
  const cardAttachment = await createDonationCard({
    donorName: resolvedName,
    donorHandle: resolvedHandle || "Saweria / Supporter",
    avatarUrl,
    amount,
    totalAmount: rankInfo.amount || amount,
    rank: rankInfo.rank,
    isNewLeader,
    gapToFirst: rankInfo.gapToFirst || 0,
    isLinkedMember: true,
    note,
    dateLabel: formatDonationDate(date),
    source: isTest ? "test" : source
  });

  const pingEveryone = isEveryonePing(guild.id, settings.pingRoleId);
  const pingParts = [];
  if (!isTest) {
    if (pingEveryone) {
      pingParts.push("@everyone");
    } else if (settings.pingRoleId) {
      pingParts.push(`<@&${settings.pingRoleId}>`);
    }
  }

  const donorDisplay = donorMember ? `<@${donorMember.id}>` : `**${resolvedName.replace(/[@`*_~|<>]/g, "")}**`;
  const headline = isNewLeader
    ? `👑 **NEW #1 TOP SPENDER!** Terima kasih ${donorDisplay} atas donasi **${formatRupiah(amount)}** untuk Murphy!`
    : `✨ Terima kasih ${donorDisplay} atas donasi **${formatRupiah(amount)}** untuk Murphy!`;

  const subLine = rankInfo.rank
    ? `Total akumulasi: **${formatRupiah(rankInfo.amount)}** • Peringkat **#${rankInfo.rank}** di Top Spender.`
    : "";

  const unlockedRoleLine = roleSyncResult.addedRoleIds.length
    ? `🎖️ Selamat! ${donorDisplay} mendapatkan role ${roleSyncResult.addedRoleIds.map((id) => `<@&${id}>`).join(", ")}!`
    : "";

  const contentLines = [
    [...pingParts, headline].join(" ").trim(),
    subLine,
    unlockedRoleLine
  ].filter(Boolean);

  const components = buildDonationActionRow(boardUrl, settings.supportUrl);

  const sentMessage = await targetChannel.send({
    content: contentLines.join("\n"),
    files: [cardAttachment],
    components,
    allowedMentions: {
      parse: pingEveryone && !isTest ? ["everyone"] : [],
      roles: !pingEveryone && settings.pingRoleId && !isTest ? [settings.pingRoleId] : [],
      users: donorMember && !isTest ? [donorMember.id] : []
    }
  }).catch((error) => {
    console.error("[Donation] Failed to send donation announcement:", error);
    return null;
  });

  if (!sentMessage) {
    return {
      ok: false,
      reason: "Gagal mengirim announce donasi ke channel target. Cek permission bot di channel tersebut."
    };
  }

  return {
    ok: true,
    duplicate: false,
    sentMessage,
    targetChannel,
    donorMember,
    donorName: resolvedName,
    amount,
    rankInfo,
    isNewLeader,
    refreshedBoard,
    boardUrl,
    roleSyncResult
  };
}

async function addDonationRoleTier(interaction) {
  const rawNominal = interaction.options.getString("nominal", true);
  const role = interaction.options.getRole("role", true);
  const minAmount = parseAmount(rawNominal);

  if (!Number.isInteger(minAmount) || minAmount <= 0) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Nominal minimal harus berupa angka lebih besar dari 0 (contoh: `50000`).")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (role.id === interaction.guildId || role.managed) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Role `@everyone` atau role bawaan bot/boost tidak bisa dipakai sebagai auto-role donatur.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  updateDonationSettings(interaction.guildId, (current) => {
    const others = normalizeRoleTiers(current.roleTiers).filter((t) => t.roleId !== role.id);
    return {
      ...current,
      roleTiers: normalizeRoleTiers([...others, { roleId: role.id, minAmount }])
    };
  });

  const hierarchyNote = role.editable
    ? ""
    : "\n\n⚠️ **Perhatian:** Posisi role bot **Murphy** saat ini masih berada **di bawah** role ini di Server Settings → Roles. Geser role bot ke atas agar bot bisa memasangkan role secara otomatis!";

  await interaction.reply({
    embeds: [
      buildSuccessEmbed(
        "Tier Auto-Role Ditambahkan",
        `Member dengan total donasi ≥ **${formatRupiah(minAmount)}** akan otomatis mendapat role ${role}.\nJalankan \`/donasi sync-roles\` untuk langsung membagikan role ini ke donatur lama di database!${hierarchyNote}`
      )
    ],
    flags: MessageFlags.Ephemeral
  });
}

async function removeDonationRoleTier(interaction) {
  const role = interaction.options.getRole("role", true);
  const before = getDonationSettings(interaction.guildId).roleTiers;
  const exists = before.some((t) => t.roleId === role.id);

  if (!exists) {
    await interaction.reply({
      embeds: [buildErrorEmbed(`Role ${role} tidak ada di daftar tier auto-role donatur.`)],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    roleTiers: normalizeRoleTiers(current.roleTiers).filter((t) => t.roleId !== role.id)
  }));

  await interaction.reply({
    embeds: [buildSuccessEmbed("Tier Auto-Role Dihapus", `Role ${role} telah dihapus dari daftar tier auto-role Top Spender.`)],
    flags: MessageFlags.Ephemeral
  });
}

async function setDonationRoleTierMode(interaction) {
  const mode = normalizeRoleTierMode(interaction.options.getString("mode", true));

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    roleTierMode: mode
  }));

  await interaction.reply({
    embeds: [
      buildSuccessEmbed(
        "Mode Auto-Role Diperbarui",
        mode === "stack"
          ? "Mode diubah ke **Stack (Tumpuk)** — member mendapat semua role tier yang sudah tercapai.\nJalankan `/donasi sync-roles` untuk menerapkan ke semua member sekarang."
          : "Mode diubah ke **Upgrade (1 Role Tertinggi)** — member otomatis memakai 1 role tier tertingginya dan role tier di bawahnya dilepas.\nJalankan `/donasi sync-roles` untuk menerapkan ke semua member sekarang."
      )
    ],
    flags: MessageFlags.Ephemeral
  });
}

async function handleSyncDonationRolesSlash(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const result = await syncAllDonatorAutoRolesForGuild(interaction.guild);
  if (!result.ok) {
    await interaction.editReply({ embeds: [buildErrorEmbed(result.reason)] });
    return;
  }

  const lines = [
    `Sinkronisasi dari database Top Spender selesai!`,
    "",
    `• **Data Member di DB:** ${result.dbCount} member *(+ ${result.guestSkipped} guest dilewati)*`,
    `• **Member Diperiksa:** ${result.checkedCount} member`,
    `• **Member Diperbarui:** ${result.updatedMembers} member`,
    `• **Role Dipasang:** ${result.addedCount} • **Role Dilepas:** ${result.removedCount}`
  ];

  if (result.missingMembers > 0) {
    lines.push(`• **Sudah keluar server:** ${result.missingMembers} user`);
  }

  if (result.uneditableRoleIds.length > 0) {
    lines.push(
      "",
      `⚠️ **Role gagal diatur (posisi role bot masih di bawah):** ${result.uneditableRoleIds.map((id) => `<@&${id}>`).join(", ")}`
    );
  }

  await interaction.editReply({
    embeds: [buildSuccessEmbed("Sinkronisasi Auto-Role Selesai", lines.join("\n"))]
  });
}

async function setDonationBridgeChannel(interaction) {
  const channel = interaction.options.getChannel("channel");

  if (channel && !isSupportedDonationChannel(channel)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Channel bridge harus berupa text channel yang bisa dibaca bot.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    bridgeChannelId: channel ? channel.id : ""
  }));

  await interaction.reply({
    embeds: [
      buildSuccessEmbed(
        "Saweria Discord Bridge Diperbarui",
        channel
          ? [
            `Bot sekarang otomatis memantau pesan **Webhook Discord Saweria** di ${channel}.`,
            "",
            "**Template pesan yang disarankan di Saweria → Integration → Discord:**",
            "```",
            "Donatur: {donator}",
            "Nominal: {amount}",
            "Pesan: {message}",
            "```",
            "*(Format bawaan Saweria juga tetap terbaca otomatis!)*"
          ].join("\n")
          : "Saweria Discord Bridge dimatikan."
      )
    ],
    flags: MessageFlags.Ephemeral
  });
}

function parseSaweriaBridgeMessage(message) {
  const embedTexts = (message.embeds || []).flatMap((embed) => {
    const parts = [];
    if (embed.author?.name) parts.push(embed.author.name);
    if (embed.title) parts.push(embed.title);
    if (embed.description) parts.push(embed.description);
    if (Array.isArray(embed.fields)) {
      for (const f of embed.fields) {
        parts.push(`${f.name || ""}: ${f.value || ""}`);
      }
    }
    if (embed.footer?.text) parts.push(embed.footer.text);
    return parts;
  });

  const combined = [message.content || "", ...embedTexts]
    .map((s) => String(s).trim())
    .filter(Boolean)
    .join("\n")
    .trim();

  if (!combined) return null;

  // Bersihkan markdown bold/code/strike tanpa menghapus "_" agar username Discord (misal @sensen_) tetap utuh
  const plain = combined.replace(/[*`~]/g, "");

  // 1. Format terstruktur (Donatur: ... / Nominal: ... / Pesan: ...)
  const structDonor = plain.match(/^(?:donatur|nama|supporter|dari)\s*:\s*(.+)$/im);
  const structAmount = plain.match(/^(?:nominal|jumlah|amount|donasi)\s*:\s*(.+)$/im);
  const structNote = plain.match(/^(?:pesan|catatan|message)\s*:\s*([\s\S]+)$/im);

  if (structAmount) {
    const amount = parseAmount(structAmount[1]);
    if (Number.isInteger(amount) && amount > 0) {
      return {
        donorName: (structDonor?.[1] || "Donatur Saweria").trim(),
        amount,
        note: (structNote?.[1] || "").trim().slice(0, 300)
      };
    }
  }

  // 2. Format Saweria Discord (termasuk "Yay kamu dapet 1.000 dari jajang", "Rp...", "IDR...", dll)
  const currencyMatch = plain.match(/(?:Rp\.?|IDR)\s*([\d.,]+)/i)
    || plain.match(/(?:dapet|dapat|mendapat(?:kan)?|terima|menerima|got|received|memberikan|memberi|donated|gave|sebesar|mentraktir|mendukung)\s+(?:Rp\.?\s*|IDR\s*)?([\d.,]+)/i)
    || plain.match(/\b([\d.,]{3,})\s+(?:dari|from)\s+/i);
  if (!currencyMatch) return null;

  const amount = parseAmount(currencyMatch[1]);
  if (!Number.isInteger(amount) || amount <= 0) return null;

  const lines = plain.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0] || "";

  let donorName = "";
  const dariMatch = firstLine.match(/(?:dari|from)\s+([^\n!:]+)/i)
    || plain.match(/(?:dari|from)\s+([^\n!:]+)/i);
  const verbMatch = firstLine.match(/^(.+?)\s+(?:baru saja|just|telah|memberikan|memberi|donated|gave|mendukung|mentraktir)/i);

  if (dariMatch) {
    donorName = dariMatch[1];
  } else if (verbMatch) {
    donorName = verbMatch[1];
  } else if (message.embeds?.[0]?.title && !/(?:rp\.?|idr|\d[\d.,]*)/i.test(message.embeds[0].title)) {
    donorName = message.embeds[0].title;
  } else if (message.embeds?.[0]?.author?.name) {
    donorName = message.embeds[0].author.name;
  }

  donorName = String(donorName || "Donatur Saweria")
    .replace(/[*`~<>]/g, "")
    .replace(/^[^a-zA-Z0-9@_]+/, "")
    .trim() || "Donatur Saweria";

  const remainingLines = lines.slice(1).filter((line) => !/^(?:rp\.?|idr)?\s*[\d.,]+$/i.test(line));
  const note = remainingLines.join(" ").replace(/^["“]|["”]$/g, "").trim().slice(0, 300);

  return {
    donorName,
    amount,
    note
  };
}

async function handleDonationWebhookBridgeMessage(message, client) {
  if (!message?.guild || !message.webhookId) {
    return false;
  }

  const settings = getDonationSettings(message.guild.id);
  if (!settings.bridgeChannelId || settings.bridgeChannelId !== message.channelId) {
    return false;
  }

  const parsed = parseSaweriaBridgeMessage(message);
  if (!parsed) {
    console.warn("[DonationBridge] Webhook message received in bridge channel but could not parse amount:", {
      channelId: message.channelId,
      content: message.content?.slice(0, 200),
      embedsCount: message.embeds?.length || 0
    });
    return false;
  }

  console.log(`[DonationBridge] Parsed Saweria donation: donor="${parsed.donorName}", amount=${parsed.amount}`);

  const donorMember = await resolveWebhookDonorMember(
    message.guild,
    parsed.donorName,
    parsed.note
  );

  const result = await publishDonationAnnouncement(message.guild, client, {
    donorMember,
    donorName: parsed.donorName,
    amount: parsed.amount,
    note: parsed.note,
    source: "saweria",
    txId: `bridge:${message.id}`
  });

  if (!result.ok) {
    console.error("[DonationBridge] Failed to publish announcement:", result.reason);
    return false;
  }

  if (settings.channelId === settings.bridgeChannelId && message.deletable) {
    await message.delete().catch(() => null);
  }

  return true;
}

async function setDonationChannel(interaction) {
  const channel = interaction.options.getChannel("channel", true);

  if (!isSupportedDonationChannel(channel)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Channel donasi harus berupa text/announcement channel yang bisa dipakai bot kirim pesan.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    channelId: channel.id
  }));

  await interaction.reply({
    embeds: [buildSuccessEmbed("Channel Donasi Diperbarui", `Announce donasi sekarang akan dikirim ke ${channel}.`)],
    flags: MessageFlags.Ephemeral
  });
}

async function setDonationPingRole(interaction) {
  const role = interaction.options.getRole("role");
  const isEveryone = Boolean(role && role.id === interaction.guildId);
  const nextPingValue = !role ? "" : (isEveryone ? "everyone" : role.id);

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    pingRoleId: nextPingValue
  }));

  let description = "Ping role saat announce donasi dimatikan.";
  if (isEveryone) {
    description = "Tiap announce donasi sekarang akan tag **@everyone**.\n*(Pastikan role bot Murphy punya permission **Mention Everyone** di channel donasi ya.)*";
  } else if (role) {
    description = `Tiap announce donasi sekarang akan mention ${role}.`;
  }

  await interaction.reply({
    embeds: [buildSuccessEmbed("Role Ping Donasi Diperbarui", description)],
    flags: MessageFlags.Ephemeral
  });
}

async function setDonationSupportUrl(interaction) {
  const rawUrl = interaction.options.getString("url")?.trim() || "";

  if (rawUrl && !isValidHttpUrl(rawUrl)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("URL tidak valid. Pastikan diawali `https://` (contoh: `https://saweria.co/murphy`).")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  updateDonationSettings(interaction.guildId, (current) => ({
    ...current,
    supportUrl: rawUrl
  }));

  await interaction.reply({
    embeds: [
      buildSuccessEmbed(
        "Tombol Support Diperbarui",
        rawUrl
          ? `Tombol kedua **💙 Ikut Support** akan mengarah ke: ${rawUrl}`
          : "Tombol kedua **Ikut Support** dihapus (hanya tampil tombol **Lihat Top Spender**)."
      )
    ],
    flags: MessageFlags.Ephemeral
  });
}

async function showDonationSettings(interaction, client) {
  await interaction.reply({
    embeds: [buildDonationStatusEmbed(interaction.guild, client)],
    flags: MessageFlags.Ephemeral
  });
}

async function showDonationWebhookInfo(interaction, client, forceRotate = false) {
  const secret = ensureDonationWebhookSecret(interaction.guildId, forceRotate);
  const webhookCfg = client?.config?.donationWebhook || {};
  const port = webhookCfg.port || 3219;
  const baseUrl = String(webhookCfg.publicUrl || "").trim().replace(/\/+$/, "")
    || `http://<IP-VPS-KAMU>:${port}`;

  const universalUrl = `${baseUrl}/webhook/donation/${interaction.guildId}/${secret}`;
  const saweriaUrl = `${baseUrl}/webhook/saweria/${interaction.guildId}/${secret}`;
  const trakteerUrl = `${baseUrl}/webhook/trakteer/${interaction.guildId}/${secret}`;
  const bagibagiUrl = `${baseUrl}/webhook/bagibagi/${interaction.guildId}/${secret}`;
  const sociabuzzUrl = `${baseUrl}/webhook/sociabuzz/${interaction.guildId}/${secret}`;

  const embed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(forceRotate ? "Webhook Secret Baru Dibuat" : "Setup Webhook Donasi Otomatis")
    .setDescription([
      "Tempel URL sesuai platform donasi kamu (jangan bagikan URL ini ke publik!).",
      "",
      "**Saweria** *(Integration → Webhook)*:",
      `\`${saweriaUrl}\``,
      "**Trakteer** *(Manage → Integration → Webhook)*:",
      `\`${trakteerUrl}\``,
      "**BagiBagi / Sociabuzz**:",
      `\`${bagibagiUrl}\``,
      `\`${sociabuzzUrl}\``,
      "**Universal JSON** *(custom / n8n / Zapier)*:",
      `\`${universalUrl}\``,
      "",
      "**Cara agar otomatis masuk Leaderboard Top Spender:**",
      "Minta donatur tulis `@username` Discord-nya di kolom **Nama** atau **Pesan** donasi (contoh: `Buat VPS @sensen`). Bot otomatis mencocokkan member, menambah poin Top Spender, refresh board, dan kirim kartu announce!"
    ].join("\n"))
    .setFooter({ text: `Port Webhook: ${port} • Jangan lupa buka TCP:${port} di firewall VPS` })
    .setTimestamp();

  await interaction.reply({
    embeds: [embed],
    flags: MessageFlags.Ephemeral
  });
}

async function handleQuickDonationSlash(interaction, client) {
  const rawNominal = interaction.options.getString("nominal")?.trim() || "";
  const memberOption = interaction.options.getMember("member")
    || (interaction.options.getUser("member")
      ? await interaction.guild.members.fetch(interaction.options.getUser("member", true).id).catch(() => null)
      : null);

  // Jika nominal tidak diisi langsung di slash command, buka Modal cepat!
  if (!rawNominal) {
    await interaction.showModal(buildDonationModal(memberOption));
    return;
  }

  const amount = parseAmount(rawNominal);
  if (!Number.isInteger(amount) || amount <= 0) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Nominal donasi harus berupa angka valid yang lebih besar dari 0.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const donorNameInput = interaction.options.getString("nama")?.trim() || "";
  const note = interaction.options.getString("catatan")?.trim() || "";
  const source = interaction.options.getString("sumber") || "manual";

  if (!memberOption && !donorNameInput) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Pilih `member:@user` atau isi opsi `nama` donatur ya.")],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const result = await publishDonationAnnouncement(interaction.guild, client, {
    donorMember: memberOption,
    donorName: donorNameInput,
    amount,
    note,
    source
  });

  if (!result.ok) {
    await interaction.editReply({ embeds: [buildErrorEmbed(result.reason)] });
    return;
  }

  const lines = [
    `Kartu announce donasi berhasil dikirim ke ${result.targetChannel}!`,
    `[Buka pesan announce](${result.sentMessage.url})`
  ];

  if (result.donorMember) {
    lines.push(
      `Total donasi <@${result.donorMember.id}> sekarang **${formatRupiah(result.rankInfo.amount)}** (Peringkat **#${result.rankInfo.rank}**).`
    );
    lines.push(
      result.refreshedBoard
        ? "Board **Top Spender** sudah otomatis ter-refresh & terhubung di tombol announce."
        : "Leaderboard channel belum diset (`fsetleaderboardchannel #channel`), jadi tombol leaderboard belum aktif."
    );
  } else {
    lines.push("Top Spender tidak ikut ditambah karena donatur tidak ditautkan ke member Discord.");
  }

  await interaction.editReply({
    embeds: [buildSuccessEmbed("Donasi Berhasil Di-Announce", lines.join("\n"))]
  });
}

async function handleTestDonationSlash(interaction, client) {
  const memberOption = interaction.options.getMember("member")
    || (interaction.options.getUser("member")
      ? await interaction.guild.members.fetch(interaction.options.getUser("member", true).id).catch(() => null)
      : interaction.member);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const result = await publishDonationAnnouncement(interaction.guild, client, {
    donorMember: memberOption,
    amount: 100000,
    note: "Semangat terus buat Murphy! Ini adalah preview announce donasi.",
    source: "test",
    isTest: true
  });

  if (!result.ok) {
    await interaction.editReply({ embeds: [buildErrorEmbed(result.reason)] });
    return;
  }

  await interaction.editReply({
    embeds: [
      buildSuccessEmbed(
        "Preview Announce Terkirim",
        `Preview kartu donasi dikirim ke ${result.targetChannel} ([buka pesan](${result.sentMessage.url})).\n*Data leaderboard asli tidak berubah.*`
      )
    ]
  });
}

async function handleDonationModalSubmit(interaction, client) {
  const meta = parseDonationModalId(interaction.customId);
  if (!meta) {
    return false;
  }

  if (!interaction.inGuild()) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Pencatatan donasi hanya bisa dipakai di server.")],
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  if (!hasDonationAdminPermission(interaction.member)) {
    await interaction.reply({
      embeds: [buildErrorEmbed("Kamu tidak punya izin untuk mencatat donasi.")],
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => null);

  const amount = parseAmount(interaction.fields.getTextInputValue(DONATION_AMOUNT_INPUT_ID));
  const donorNameInput = interaction.fields.getTextInputValue(DONATION_NAME_INPUT_ID)?.trim() || "";
  const rawDate = interaction.fields.getTextInputValue(DONATION_DATE_INPUT_ID)?.trim() || "";
  const note = interaction.fields.getTextInputValue(DONATION_NOTE_INPUT_ID)?.trim() || "";

  if (!Number.isInteger(amount) || amount <= 0) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Nominal donasi harus berupa angka valid yang lebih besar dari 0.")]
    }).catch(() => null);
    return true;
  }

  const donationDate = parseDonationDate(rawDate);
  if (!donationDate) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Format tanggal tidak valid. Gunakan `dd/mm/yyyy`, `dd-mm-yyyy`, atau kosongkan untuk hari ini.")]
    }).catch(() => null);
    return true;
  }

  const donorMember = meta.donorId
    ? interaction.guild.members.cache.get(meta.donorId)
      || await interaction.guild.members.fetch(meta.donorId).catch(() => null)
    : null;

  if (!donorMember && !donorNameInput) {
    await interaction.editReply({
      embeds: [buildErrorEmbed("Isi nama donatur atau jalankan `/donasi kirim member:@user` supaya target donatur jelas.")]
    }).catch(() => null);
    return true;
  }

  const result = await publishDonationAnnouncement(interaction.guild, client, {
    donorMember,
    donorName: donorNameInput,
    amount,
    note,
    source: "manual",
    date: donationDate
  });

  if (!result.ok) {
    await interaction.editReply({
      embeds: [buildErrorEmbed(result.reason)]
    }).catch(() => null);
    return true;
  }

  const responseLines = [
    `Kartu announce donasi berhasil dikirim ke ${result.targetChannel}!`,
    `[Buka pesan announce](${result.sentMessage.url})`
  ];

  if (result.donorMember) {
    responseLines.push(
      `Total donasi <@${result.donorMember.id}> sekarang **${formatRupiah(result.rankInfo.amount)}** (Peringkat **#${result.rankInfo.rank}**).`
    );
    if (!result.refreshedBoard) {
      responseLines.push("Panel Top Spender belum ikut diperbarui karena channel leaderboard belum diset.");
    }
  } else {
    responseLines.push("Top Spender tidak diupdate otomatis karena donatur belum ditautkan ke member server.");
  }

  await interaction.editReply({
    embeds: [buildSuccessEmbed("Donasi Berhasil Di-Announce", responseLines.join("\n"))]
  }).catch(() => null);

  return true;
}

module.exports = {
  DEFAULT_DONATION_SETTINGS,
  addDonationRoleTier,
  computeTargetTierRoles,
  ensureDonationWebhookSecret,
  getDonationSettings,
  handleDonationModalSubmit,
  handleDonationWebhookBridgeMessage,
  handleQuickDonationSlash,
  handleSyncDonationRolesSlash,
  handleTestDonationSlash,
  hasDonationAdminPermission,
  normalizeRoleTierMode,
  normalizeRoleTiers,
  parseAmount,
  parseSaweriaBridgeMessage,
  publishDonationAnnouncement,
  removeDonationRoleTier,
  resolveWebhookDonorMember,
  setDonationBridgeChannel,
  setDonationChannel,
  setDonationPingRole,
  setDonationRoleTierMode,
  setDonationSupportUrl,
  showDonationSettings,
  showDonationWebhookInfo,
  syncAllDonatorAutoRolesForGuild,
  syncDonatorAutoRolesForMember
};
