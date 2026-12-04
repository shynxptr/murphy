const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const { getGuildSettings, updateGuildSettings } = require("../../services/guildConfigService");

const INVITE_REGEX = /\b(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]+\b/i;
const LINK_REGEX = /\b(?:(?:https?:\/\/)|(?:www\.))[^\s<]+/i;

// Domain yang otomatis dibypass oleh Anti Link (streaming, musik, sosmed).
// Match berdasarkan hostname, jadi semua subdomain juga ikut bypass.
const DEFAULT_LINK_BYPASS_DOMAINS = [
  "youtube.com",
  "youtu.be",
  "music.youtube.com",
  "spotify.com",
  "soundcloud.com",
  "bandcamp.com",
  "deezer.com",
  "tidal.com",
  "apple.com",
  "instagram.com",
  "facebook.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "reddit.com",
  "twitch.tv",
  "vimeo.com",
  "dailymotion.com",
  "pinterest.com",
  "linkedin.com",
  "snapchat.com",
  "threads.net",
  "bsky.app",
  "bluesky.social"
];
const AUTOMOD_NOTICE_TTL_MS = 8000;
const STAFF_EXEMPT_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers
];

// Mapping kategori pelanggaran ke key di settings.logChannels.
// Harus sinkron dengan detectAutomodViolation output ruleLabel.
const AUTOMOD_LOG_CATEGORIES = [
  { key: "antiInvite", label: "Anti Invite" },
  { key: "antiLink", label: "Anti Link" },
  { key: "mentionLimit", label: "Mention Limit" },
  { key: "badWords", label: "Bad Words" }
];

// Nama thread yang dibuat/dicari di forum untuk tiap kategori.
// Format: "[Kategori] — Automod Log" biar unik dan mudah dicari.
function buildLogThreadName(categoryLabel) {
  return `[${categoryLabel}] — Automod Log`;
}

function getAutomodSettings(guildId) {
  return getGuildSettings(guildId, {
    automod: {
      logChannels: {
        antiInvite: "",
        antiLink: "",
        mentionLimit: "",
        badWords: ""
      },
      whitelistChannelIds: [],
      whitelistRoleIds: [],
      linkBypassDomains: [],
      antiInvite: {
        enabled: false
      },
      antiLink: {
        enabled: false
      },
      mentionLimit: 0,
      badWords: {
        enabled: false,
        words: []
      }
    }
  }).automod;
}

function updateAutomodSettings(guildId, updater) {
  return updateGuildSettings(guildId, (current) => {
    const currentSettings = getAutomodSettings(guildId);

    return {
      ...current,
      automod: updater(currentSettings, current.automod || {})
    };
  }).automod;
}

function setAutomodLogChannel(guildId, channelId) {
  return updateAutomodSettings(guildId, (current) => ({
    ...current,
    logChannels: {
      ...(current.logChannels || {}),
      // Legacy support: set ke semua kategori kalau dipanggil tanpa kategori
      antiInvite: channelId,
      antiLink: channelId,
      mentionLimit: channelId,
      badWords: channelId
    }
  }));
}

function setAutomodLogChannelForCategory(guildId, categoryKey, channelId) {
  return updateAutomodSettings(guildId, (current) => ({
    ...current,
    logChannels: {
      ...(current.logChannels || {}),
      [categoryKey]: channelId
    }
  }));
}

function setAutomodRuleEnabled(guildId, ruleKey, enabled) {
  return updateAutomodSettings(guildId, (current) => ({
    ...current,
    [ruleKey]: {
      ...(current[ruleKey] || {}),
      enabled
    }
  }));
}

// Ambil hostname dari sebuah URL mentah. Return lowercase tanpa path/port.
// Kalau ga bisa di-parse, return string kosong.
function extractHostname(rawUrl) {
  try {
    const withScheme = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const url = new URL(withScheme);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

// Cek apakah link boleh dibypass (domainnya streaming/musik/sosmed atau custom).
function isLinkBypassed(rawUrl, settings) {
  const hostname = extractHostname(rawUrl);
  if (!hostname) {
    return false;
  }

  // Cek domain + semua parent domain-nya.
  // Mis. "music.youtube.com" → cek "music.youtube.com", "youtube.com".
  const parts = hostname.split(".");
  const candidates = [];
  for (let i = 0; i < parts.length - 1; i++) {
    candidates.push(parts.slice(i).join("."));
  }

  const allBypass = [...DEFAULT_LINK_BYPASS_DOMAINS, ...(settings.linkBypassDomains || [])];

  return candidates.some((candidate) => allBypass.includes(candidate));
}

function normalizeDomain(value) {
  return value?.toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim() || "";
}

function addLinkBypass(guildId, domain) {
  const normalized = normalizeDomain(domain);

  if (!normalized || !normalized.includes(".")) {
    return {
      ok: false,
      reason: "Domain tidak valid. Contoh yang valid: `youtube.com`, `spotify.com`."
    };
  }

  const settings = getAutomodSettings(guildId);
  const currentList = settings.linkBypassDomains || [];

  if (currentList.includes(normalized) || DEFAULT_LINK_BYPASS_DOMAINS.includes(normalized)) {
    return {
      ok: false,
      reason: `Domain \`${normalized}\` sudah ada di daftar bypass (built-in atau custom).`
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      linkBypassDomains: [...(current.linkBypassDomains || []), normalized].sort((a, b) => a.localeCompare(b))
    }))
  };
}

function removeLinkBypass(guildId, domain) {
  const normalized = normalizeDomain(domain);

  if (!normalized) {
    return {
      ok: false,
      reason: "Domain tidak valid."
    };
  }

  if (DEFAULT_LINK_BYPASS_DOMAINS.includes(normalized)) {
    return {
      ok: false,
      reason: `Domain \`${normalized}\` adalah built-in bypass dan tidak bisa dihapus.`
    };
  }

  const settings = getAutomodSettings(guildId);

  if (!(settings.linkBypassDomains || []).includes(normalized)) {
    return {
      ok: false,
      reason: `Domain \`${normalized}\` tidak ada di daftar bypass custom.`
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      linkBypassDomains: (current.linkBypassDomains || []).filter((entry) => entry !== normalized)
    }))
  };
}

function setMentionLimit(guildId, limit) {
  return updateAutomodSettings(guildId, (current) => ({
    ...current,
    mentionLimit: limit
  }));
}

function normalizeTerm(value) {
  return value?.toLowerCase().trim().replace(/\s+/g, " ") || "";
}

function addBadWord(guildId, word) {
  const normalizedWord = normalizeTerm(word);

  if (!normalizedWord) {
    return {
      ok: false,
      reason: "Kata yang ingin ditambahkan tidak valid."
    };
  }

  const settings = getAutomodSettings(guildId);

  if (settings.badWords.words.includes(normalizedWord)) {
    return {
      ok: false,
      reason: "Kata itu sudah ada di daftar bad words."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      badWords: {
        ...(current.badWords || {}),
        words: [...(current.badWords?.words || []), normalizedWord].sort((left, right) => left.localeCompare(right))
      }
    }))
  };
}

function removeBadWord(guildId, word) {
  const normalizedWord = normalizeTerm(word);
  const settings = getAutomodSettings(guildId);

  if (!settings.badWords.words.includes(normalizedWord)) {
    return {
      ok: false,
      reason: "Kata itu tidak ada di daftar bad words."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      badWords: {
        ...(current.badWords || {}),
        words: (current.badWords?.words || []).filter((entry) => entry !== normalizedWord)
      }
    }))
  };
}

function addWhitelistChannel(guildId, channelId) {
  const settings = getAutomodSettings(guildId);

  if (settings.whitelistChannelIds.includes(channelId)) {
    return {
      ok: false,
      reason: "Channel itu sudah ada di whitelist automod."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      whitelistChannelIds: [...(current.whitelistChannelIds || []), channelId]
    }))
  };
}

function removeWhitelistChannel(guildId, channelId) {
  const settings = getAutomodSettings(guildId);

  if (!settings.whitelistChannelIds.includes(channelId)) {
    return {
      ok: false,
      reason: "Channel itu tidak ada di whitelist automod."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      whitelistChannelIds: (current.whitelistChannelIds || []).filter((entry) => entry !== channelId)
    }))
  };
}

function addWhitelistRole(guildId, roleId) {
  const settings = getAutomodSettings(guildId);

  if (settings.whitelistRoleIds.includes(roleId)) {
    return {
      ok: false,
      reason: "Role itu sudah ada di whitelist automod."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      whitelistRoleIds: [...(current.whitelistRoleIds || []), roleId]
    }))
  };
}

function removeWhitelistRole(guildId, roleId) {
  const settings = getAutomodSettings(guildId);

  if (!settings.whitelistRoleIds.includes(roleId)) {
    return {
      ok: false,
      reason: "Role itu tidak ada di whitelist automod."
    };
  }

  return {
    ok: true,
    settings: updateAutomodSettings(guildId, (current) => ({
      ...current,
      whitelistRoleIds: (current.whitelistRoleIds || []).filter((entry) => entry !== roleId)
    }))
  };
}

function hasStaffExemptPermission(member) {
  return STAFF_EXEMPT_PERMISSIONS.some((permission) => member.permissions.has(permission));
}

function countMentions(message) {
  return message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 1 : 0);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMatchedBadWord(content, words) {
  const normalizedContent = normalizeTerm(content);

  for (const word of words) {
    const normalizedWord = normalizeTerm(word);

    if (!normalizedWord) {
      continue;
    }

    if (normalizedWord.includes(" ")) {
      if (normalizedContent.includes(normalizedWord)) {
        return normalizedWord;
      }

      continue;
    }

    const regex = new RegExp(`(^|\\W)${escapeRegex(normalizedWord)}(?=$|\\W)`, "i");

    if (regex.test(content)) {
      return normalizedWord;
    }
  }

  return null;
}

function detectAutomodViolation(message, settings) {
  const content = message.content || "";

  if (settings.antiInvite.enabled) {
    const inviteMatch = content.match(INVITE_REGEX);

    if (inviteMatch) {
      return {
        ruleKey: "antiInvite",
        ruleLabel: "Anti Invite",
        reason: "Link undangan Discord tidak diizinkan di channel ini.",
        details: inviteMatch[0]
      };
    }
  }

  if (settings.antiLink.enabled) {
    const linkMatches = content.match(new RegExp(LINK_REGEX.source, "gi"));

    if (linkMatches) {
      // Cek semua link di pesan. Kalau semua link ternyata bypass (streaming/musik/sosmed),
      // ga dianggap pelanggaran. Tapi kalau ada minimal satu link non-bypass → trigger.
      const blockedLink = linkMatches.find((link) => !isLinkBypassed(link, settings));

      if (blockedLink) {
        return {
          ruleKey: "antiLink",
          ruleLabel: "Anti Link",
          reason: "Link tidak diizinkan di channel ini.",
          details: blockedLink
        };
      }
    }
  }

  if (settings.mentionLimit > 0) {
    const mentionCount = countMentions(message);

    if (mentionCount > settings.mentionLimit) {
      return {
        ruleKey: "mentionLimit",
        ruleLabel: "Mention Limit",
        reason: `Pesan melebihi batas mention server (${settings.mentionLimit}).`,
        details: `${mentionCount} mention`
      };
    }
  }

  if (settings.badWords.enabled && settings.badWords.words.length) {
    const matchedWord = findMatchedBadWord(content, settings.badWords.words);

    if (matchedWord) {
      return {
        ruleKey: "badWords",
        ruleLabel: "Bad Words",
        reason: "Pesan mengandung kata yang diblokir automod.",
        details: matchedWord
      };
    }
  }

  return null;
}

function isAutomodExempt(message, settings) {
  if (!message.member) {
    return true;
  }

  if (hasStaffExemptPermission(message.member)) {
    return true;
  }

  if (settings.whitelistChannelIds.includes(message.channelId)) {
    return true;
  }

  return message.member.roles.cache.some((role) => settings.whitelistRoleIds.includes(role.id));
}

function truncateText(value, maxLength = 600) {
  if (!value) {
    return "`-`";
  }

  return value.length > maxLength
    ? `${value.slice(0, maxLength - 3).trimEnd()}...`
    : value;
}

async function sendTemporaryNotice(message, reason) {
  const notice = await message.channel.send({
    content: `${message.author}, pesan kamu dihapus oleh automod.\nAlasan: ${reason}`
  }).catch(() => null);

  if (!notice) {
    return;
  }

  setTimeout(() => {
    notice.delete().catch(() => null);
  }, AUTOMOD_NOTICE_TTL_MS);
}

function buildAutomodLogEmbed(message, violation) {
  return new EmbedBuilder()
    .setColor("#ef4444")
    .setTitle(`Automod Triggered: ${violation.ruleLabel}`)
    .addFields(
      {
        name: "User",
        value: `${message.author} (\`${message.author.tag}\`)`,
        inline: false
      },
      {
        name: "Channel",
        value: `${message.channel}`,
        inline: true
      },
      {
        name: "Match",
        value: `\`${truncateText(violation.details, 120)}\``,
        inline: true
      },
      {
        name: "Message",
        value: truncateText(message.content, 1000),
        inline: false
      }
    )
    .setFooter({
      text: `Guild ID: ${message.guild.id} | User ID: ${message.author.id}`
    })
    .setTimestamp();
}

// Kirim log ke thread yang sudah ada di forum. Kalau belum ada, buat thread baru
// dengan nama yang fix per kategori (mis. "[Anti Invite] — Automod Log").
// Semua log kategori yang sama bakal balas ke thread yang sama.
async function sendAutomodLogToForum(guild, forumChannel, categoryLabel, embed) {
  const threadName = buildLogThreadName(categoryLabel);

  // Cari thread yang sudah ada di forum dengan nama yang matching.
  // archived threads bisa di-unarchive, jadi kita fetch dulu.
  const existingThread = forumChannel.threads.cache.find(
    (thread) => thread.name === threadName && !thread.archived
  );

  if (existingThread) {
    await existingThread.send({ embeds: [embed] }).catch(() => null);
    return;
  }

  // Cek archived threads juga
  const archivedThreads = await forumChannel.threads.fetchArchived({ limit: 100 }).catch(() => null);
  const archivedMatch = archivedThreads?.threads.find(
    (thread) => thread.name === threadName
  );

  if (archivedMatch) {
    // Unarchive dulu kalau perlu, baru kirim
    if (archivedMatch.archived) {
      await archivedMatch.setArchived(false, "Automod log resume").catch(() => null);
    }
    await archivedMatch.send({ embeds: [embed] }).catch(() => null);
    return;
  }

  // Belum ada thread untuk kategori ini → buat thread baru
  await forumChannel.threads.create({
    name: threadName,
    message: { embeds: [embed] },
    appliedTags: []
  }).catch(() => null);
}

async function sendAutomodLog(guild, settings, embed, violation) {
  // Kalau violation ga punya ruleKey (kasus legacy/manual), skip
  if (!violation?.ruleKey) {
    return;
  }

  const logChannelId = settings.logChannels?.[violation.ruleKey];

  // Hanya pakai logChannels baru. Kalau ga diset, log ga dikirim.
  if (!logChannelId) {
    return;
  }

  const logChannel = guild.channels.cache.get(logChannelId)
    || await guild.channels.fetch(logChannelId).catch(() => null);

  if (!logChannel) {
    return;
  }

  // Forum channel: kirim ke thread per kategori
  if (logChannel.type === ChannelType.GuildForum) {
    await sendAutomodLogToForum(guild, logChannel, violation.ruleLabel, embed);
    return;
  }

  // Text channel fallback: kirim embed langsung (kalau admin set text channel)
  if (logChannel.type === ChannelType.GuildText) {
    await logChannel.send({ embeds: [embed] }).catch(() => null);
  }
}

function hasActiveAutomodRules(settings) {
  return Boolean(
    settings.antiInvite.enabled
    || settings.antiLink.enabled
    || settings.mentionLimit > 0
    || (settings.badWords.enabled && settings.badWords.words.length)
  );
}

const MAX_AUTOMOD_SNIPES_PER_CHANNEL = 15;
const MAX_AUTOMOD_SNIPES_PER_GUILD = 25;
const automodSnipesByChannel = new Map();
const automodSnipesByGuild = new Map();

function recordAutomodSnipe(message, violation) {
  if (!message?.guild?.id || !message?.channel?.id) {
    return;
  }

  const entry = {
    messageId: message.id,
    guildId: message.guild.id,
    channelId: message.channel.id,
    channelName: message.channel.name || "",
    authorId: message.author?.id || "",
    authorTag: message.author?.tag || message.author?.username || "Unknown",
    authorAvatarUrl: typeof message.author?.displayAvatarURL === "function"
      ? message.author.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
      : "",
    content: truncateText(message.content || "", 2000),
    attachments: message.attachments?.size
      ? [...message.attachments.values()].map((item) => ({
        name: item.name || "attachment",
        url: item.url
      }))
      : [],
    ruleKey: violation?.ruleKey || "",
    ruleLabel: violation?.ruleLabel || "Automod",
    reason: violation?.reason || "",
    details: truncateText(violation?.details || "", 200),
    deletedAt: Date.now()
  };

  const channelKey = `${message.guild.id}:${message.channel.id}`;
  const channelList = automodSnipesByChannel.get(channelKey) || [];
  channelList.unshift(entry);
  if (channelList.length > MAX_AUTOMOD_SNIPES_PER_CHANNEL) {
    channelList.length = MAX_AUTOMOD_SNIPES_PER_CHANNEL;
  }
  automodSnipesByChannel.set(channelKey, channelList);

  const guildList = automodSnipesByGuild.get(message.guild.id) || [];
  guildList.unshift(entry);
  if (guildList.length > MAX_AUTOMOD_SNIPES_PER_GUILD) {
    guildList.length = MAX_AUTOMOD_SNIPES_PER_GUILD;
  }
  automodSnipesByGuild.set(message.guild.id, guildList);
}

function getAutomodSnipes(guildId, channelId) {
  if (!guildId || !channelId) {
    return [];
  }

  return automodSnipesByChannel.get(`${guildId}:${channelId}`) || [];
}

function getGuildAutomodSnipes(guildId) {
  if (!guildId) {
    return [];
  }

  return automodSnipesByGuild.get(guildId) || [];
}

async function handleAutomodMessage(message) {
  const settings = getAutomodSettings(message.guild.id);

  if (!hasActiveAutomodRules(settings)) {
    return false;
  }

  if (isAutomodExempt(message, settings)) {
    return false;
  }

  const violation = detectAutomodViolation(message, settings);

  if (!violation) {
    return false;
  }

  const deleted = await message.delete().then(() => true).catch(() => false);

  if (!deleted) {
    return false;
  }

  recordAutomodSnipe(message, violation);

  await Promise.allSettled([
    sendTemporaryNotice(message, violation.reason),
    sendAutomodLog(message.guild, settings, buildAutomodLogEmbed(message, violation), violation)
  ]);

  return true;
}

function formatToggle(enabled) {
  return enabled ? "`on`" : "`off`";
}

function buildAutomodStatusEmbed(guild) {
  const settings = getAutomodSettings(guild.id);
  const whitelistChannels = settings.whitelistChannelIds.length
    ? settings.whitelistChannelIds.map((channelId) => `<#${channelId}>`).join(", ")
    : "`none`";
  const whitelistRoles = settings.whitelistRoleIds.length
    ? settings.whitelistRoleIds.map((roleId) => `<@&${roleId}>`).join(", ")
    : "`none`";

  const FIELD_LIMIT = 1024;

  function buildBadWordFields(words) {
    if (!words.length) {
      return [{ name: "Bad Word List", value: "`none`", inline: false }];
    }

    const fields = [];
    let current = "";
    let fieldIndex = 0;

    for (const word of words) {
      const formatted = `\`${word}\``;
      const separator = current ? ", " : "";
      const next = current + separator + formatted;

      if (next.length > FIELD_LIMIT) {
        if (current) {
          fields.push({
            name: fieldIndex === 0 ? `Bad Word List (${words.length})` : "Bad Word List (cont.)",
            value: current,
            inline: false
          });
          fieldIndex++;
        }

        current = formatted;
      } else {
        current = next;
      }
    }

    if (current) {
      fields.push({
        name: fieldIndex === 0 ? `Bad Word List (${words.length})` : "Bad Word List (cont.)",
        value: current,
        inline: false
      });
    }

    return fields;
  }

  const embed = new EmbedBuilder()
    .setColor("#111827")
    .setTitle("Automod Lite Status")
    .setDescription("Semua rule disiapkan dulu dalam keadaan off, lalu bisa dinyalakan kapan saja.")
    .addFields(
      {
        name: "Rules",
        value: [
          `Anti Invite: ${formatToggle(settings.antiInvite.enabled)}`,
          `Anti Link: ${formatToggle(settings.antiLink.enabled)}`,
          `Bad Words: ${formatToggle(settings.badWords.enabled)}`,
          `Mention Limit: ${settings.mentionLimit > 0 ? `\`${settings.mentionLimit}\`` : "`off`"}`
        ].join("\n"),
        inline: true
      },
      {
        name: "Log Channels (Forum per Kategori)",
        value: AUTOMOD_LOG_CATEGORIES.map((cat) => {
          const channelId = settings.logChannels?.[cat.key];
          return `${cat.label}: ${channelId ? `<#${channelId}>` : "`none`"}`;
        }).join("\n"),
        inline: true
      },
      {
        name: "Routing",
        value: [
          `Whitelisted Channels: ${whitelistChannels}`,
          `Whitelisted Roles: ${whitelistRoles}`
        ].join("\n"),
        inline: true
      },
      {
        name: "Link Bypass (Anti Link)",
        value: [
          `Built-in: \`${DEFAULT_LINK_BYPASS_DOMAINS.length} domains\` (YouTube, Spotify, IG, TikTok, dll)`,
          `Custom: ${(settings.linkBypassDomains || []).length
            ? settings.linkBypassDomains.map((d) => `\`${d}\``).join(", ")
            : "`none`"}`
        ].join("\n"),
        inline: false
      },
      ...buildBadWordFields(settings.badWords.words)
    )
    .setFooter({
      text: `${guild.name} automod configuration`
    })
    .setTimestamp();

  return embed;
}


module.exports = {
  addBadWord,
  addLinkBypass,
  addWhitelistChannel,
  addWhitelistRole,
  AUTOMOD_LOG_CATEGORIES,
  DEFAULT_LINK_BYPASS_DOMAINS,
  buildAutomodStatusEmbed,
  getAutomodSettings,
  getAutomodSnipes,
  getGuildAutomodSnipes,
  handleAutomodMessage,
  removeBadWord,
  removeLinkBypass,
  removeWhitelistChannel,
  removeWhitelistRole,
  setAutomodLogChannel,
  setAutomodLogChannelForCategory,
  setAutomodRuleEnabled,
  setMentionLimit
};
