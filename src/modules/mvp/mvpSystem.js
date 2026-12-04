const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const {
  getGuildMvpState,
  getMvpEntry,
  listMvpEntries,
  updateGuildMvpState,
  updateMvpEntry
} = require("../../services/mvpStore");
const { getGuildSettings } = require("../../services/guildConfigService");
const { createMvpLeaderboardCard, warmupMvpCardBackground } = require("./mvpCard");

const MVP_TIMEZONE = "Asia/Jakarta";
const SEASON_RESET_DAY = 7;
const SEASON_1_START_KEY = "2026-12-07";

// Scoring constants
const CHAT_COOLDOWN_MS = 20 * 1000;
const CHAT_MIN_LENGTH = 3;
const CHAT_POINTS_PER_MSG = 1;
const CHAT_DAILY_CAP = 100;

const VOICE_TICK_MINUTES = 5;
const VOICE_POINTS_PER_TICK = 1; // +2 pts / 10 menit
const VOICE_DAILY_CAP = 120;

const STREAK_POINTS_PER_DAY = 15;

const STAFF_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers
];

const SHORT_MONTHS_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
];

function getWibDateParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: MVP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value])
  );
  return {
    year: Number.parseInt(parts.year, 10),
    month: Number.parseInt(parts.month, 10),
    day: Number.parseInt(parts.day, 10),
    hour: Number.parseInt(parts.hour, 10),
    minute: Number.parseInt(parts.minute, 10),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`
  };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/**
 * Returns the active season key ("YYYY-MM-07") for the given WIB date.
 * Season runs from day 7 (00:00 WIB) to next month day 7 (00:00 WIB).
 */
function computeSeasonWindow(date = new Date()) {
  const wib = getWibDateParts(date);
  let startYear = wib.year;
  let startMonth = wib.month;

  if (wib.day < SEASON_RESET_DAY) {
    startMonth -= 1;
    if (startMonth < 1) {
      startMonth = 12;
      startYear -= 1;
    }
  }

  let endYear = startYear;
  let endMonth = startMonth + 1;
  if (endMonth > 12) {
    endMonth = 1;
    endYear += 1;
  }

  const seasonKey = `${startYear}-${pad2(startMonth)}-${pad2(SEASON_RESET_DAY)}`;
  const isPreSeason = wib.dateKey < SEASON_1_START_KEY;
  const effectiveStartMonth = isPreSeason ? 12 : startMonth;
  const effectiveEndMonth = isPreSeason ? 1 : endMonth;

  return {
    seasonKey: isPreSeason ? SEASON_1_START_KEY : seasonKey,
    rangeLabel: `${SEASON_RESET_DAY} ${SHORT_MONTHS_ID[effectiveStartMonth - 1]} – ${SEASON_RESET_DAY} ${SHORT_MONTHS_ID[effectiveEndMonth - 1]}`,
    isPreSeason,
    wibDateKey: wib.dateKey
  };
}

function getTotalPoints(entry) {
  if (!entry) return 0;
  return Math.max(
    0,
    (Number(entry.chatPoints) || 0)
      + (Number(entry.voicePoints) || 0)
      + (Number(entry.streakPoints) || 0)
      + (Number(entry.bonusPoints) || 0)
  );
}

function isExcludedStaffMember(member, client) {
  if (!member || !member.guild || member.user?.bot) {
    return true;
  }

  if (member.id === member.guild.ownerId) {
    return true;
  }

  const botOwnerId = String(client?.config?.botOwnerId || "").trim();
  if (botOwnerId && member.id === botOwnerId) {
    return true;
  }

  // Exclude members with staff/moderation Discord permissions
  if (member.permissions && STAFF_PERMISSIONS.some((perm) => member.permissions.has(perm))) {
    return true;
  }

  const state = getGuildMvpState(member.guild.id);

  if (state.excludedUserIds.includes(member.id)) {
    return true;
  }

  if (state.excludedRoleIds.some((roleId) => member.roles?.cache?.has(roleId))) {
    return true;
  }

  // Also exclude configured ticket support role if set
  const guildSettings = getGuildSettings(member.guild.id, {});
  const supportRoleId = guildSettings?.tickets?.supportRoleId || client?.config?.tickets?.supportRoleId || "";
  if (supportRoleId && member.roles?.cache?.has(supportRoleId)) {
    return true;
  }

  // Exclude staff-duty role if configured
  const staffDutyRoleId = guildSettings?.staffDuty?.staffRoleId || "";
  if (staffDutyRoleId && member.roles?.cache?.has(staffDutyRoleId)) {
    return true;
  }

  return false;
}

function resetDailyCountersIfNeeded(entry, todayKey) {
  if (entry.dailyDate === todayKey) {
    return entry;
  }

  return {
    ...entry,
    dailyDate: todayKey,
    dailyChatPoints: 0,
    dailyVoicePoints: 0
  };
}

async function trackMvpChatMessage(message, client) {
  if (!message?.guild || !message.member || message.author?.bot) {
    return false;
  }

  const window = computeSeasonWindow();
  if (window.isPreSeason) {
    return false;
  }

  const content = String(message.content || "").trim();
  const prefix = String(client?.config?.prefix || "f").toLowerCase();
  if (content.length < CHAT_MIN_LENGTH || content.toLowerCase().startsWith(prefix)) {
    return false;
  }

  if (isExcludedStaffMember(message.member, client)) {
    return false;
  }

  const now = Date.now();
  const existing = getMvpEntry(message.guild.id, message.author.id);
  if (existing && now - (existing.lastChatAt || 0) < CHAT_COOLDOWN_MS) {
    return false;
  }

  let awarded = false;
  updateMvpEntry(message.guild.id, message.author.id, (current) => {
    const normalized = resetDailyCountersIfNeeded(current, window.wibDateKey);
    if (normalized.dailyChatPoints >= CHAT_DAILY_CAP) {
      return {
        ...normalized,
        lastChatAt: now
      };
    }

    const gain = Math.min(CHAT_POINTS_PER_MSG, CHAT_DAILY_CAP - normalized.dailyChatPoints);
    awarded = gain > 0;
    return {
      ...normalized,
      chatPoints: (normalized.chatPoints || 0) + gain,
      chatMessages: (normalized.chatMessages || 0) + 1,
      dailyChatPoints: normalized.dailyChatPoints + gain,
      lastChatAt: now
    };
  });

  return awarded;
}

async function trackMvpStreakUsers(guild, userIds = [], client) {
  if (!guild || !Array.isArray(userIds) || !userIds.length) {
    return;
  }

  const window = computeSeasonWindow();
  if (window.isPreSeason) {
    return;
  }

  for (const userId of userIds) {
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);

    if (!member || isExcludedStaffMember(member, client)) {
      continue;
    }

    updateMvpEntry(guild.id, userId, (current) => {
      if (current.lastStreakDate === window.wibDateKey) {
        return current;
      }

      return {
        ...current,
        streakPoints: (current.streakPoints || 0) + STREAK_POINTS_PER_DAY,
        streakDays: (current.streakDays || 0) + 1,
        lastStreakDate: window.wibDateKey
      };
    });
  }
}

function tickVoicePointsForGuild(guild, client) {
  const window = computeSeasonWindow();
  if (window.isPreSeason) {
    return;
  }

  const channelMembersMap = new Map();

  for (const voiceState of guild.voiceStates.cache.values()) {
    const channelId = voiceState.channelId;
    const member = voiceState.member;

    if (!channelId || !member || member.user?.bot) {
      continue;
    }

    if (guild.afkChannelId && channelId === guild.afkChannelId) {
      continue;
    }

    if (!channelMembersMap.has(channelId)) {
      channelMembersMap.set(channelId, []);
    }
    channelMembersMap.get(channelId).push(voiceState);
  }

  for (const states of channelMembersMap.values()) {
    // Minimal 2 orang non-bot di voice room
    if (states.length < 2) {
      continue;
    }

    for (const voiceState of states) {
      // Abaikan yang deafen (AFK farming)
      if (voiceState.selfDeaf || voiceState.serverDeaf) {
        continue;
      }

      const member = voiceState.member;
      if (isExcludedStaffMember(member, client)) {
        continue;
      }

      updateMvpEntry(guild.id, member.id, (current) => {
        const normalized = resetDailyCountersIfNeeded(current, window.wibDateKey);
        if (normalized.dailyVoicePoints >= VOICE_DAILY_CAP) {
          return normalized;
        }

        const gain = Math.min(VOICE_POINTS_PER_TICK, VOICE_DAILY_CAP - normalized.dailyVoicePoints);
        return {
          ...normalized,
          voicePoints: (normalized.voicePoints || 0) + gain,
          voiceMinutes: (normalized.voiceMinutes || 0) + VOICE_TICK_MINUTES,
          dailyVoicePoints: normalized.dailyVoicePoints + gain
        };
      });
    }
  }
}

function addMvpBonusPoints(guildId, userId, points, reason, moderatorId) {
  const numericPoints = Number.parseInt(String(points), 10);
  if (!Number.isInteger(numericPoints) || numericPoints === 0) {
    return null;
  }

  return updateMvpEntry(guildId, userId, (current) => {
    const history = Array.isArray(current.bonusHistory) ? [...current.bonusHistory] : [];
    history.unshift({
      points: numericPoints,
      reason: String(reason || "Bonus Admin").slice(0, 120),
      by: moderatorId || "",
      at: new Date().toISOString()
    });
    if (history.length > 20) {
      history.length = 20;
    }

    return {
      ...current,
      bonusPoints: (current.bonusPoints || 0) + numericPoints,
      bonusHistory: history
    };
  });
}

async function getRankedMvpEntries(guild, client, limit = 10) {
  const rawEntries = listMvpEntries(guild.id);
  const scored = rawEntries
    .map((entry) => ({
      ...entry,
      totalPoints: getTotalPoints(entry)
    }))
    .filter((entry) => entry.totalPoints > 0)
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if ((b.voiceMinutes || 0) !== (a.voiceMinutes || 0)) return (b.voiceMinutes || 0) - (a.voiceMinutes || 0);
      return (b.chatMessages || 0) - (a.chatMessages || 0);
    });

  const resolved = [];
  for (const entry of scored) {
    const member = guild.members.cache.get(entry.userId)
      || await guild.members.fetch(entry.userId).catch(() => null);

    if (!member || isExcludedStaffMember(member, client)) {
      continue;
    }

    resolved.push({
      ...entry,
      member,
      displayName: member.displayName || member.user.username,
      username: member.user.username,
      avatarUrl: member.user.displayAvatarURL({
        extension: "png",
        forceStatic: true,
        size: 256
      })
    });

    if (limit > 0 && resolved.length >= limit) {
      break;
    }
  }

  return resolved;
}

async function buildMvpBoardPayload(guild, client) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const topEntries = await getRankedMvpEntries(guild, client, 10);

  const cardAttachment = await createMvpLeaderboardCard({
    entries: topEntries,
    seasonNumber: state.seasonNumber || 1,
    seasonRangeLabel: window.rangeLabel,
    isPreSeason: window.isPreSeason
  });

  const top3Text = topEntries.slice(0, 3).map((e, idx) => {
    const medals = ["🥇", "🥈", "🥉"];
    return `${medals[idx]} <@${e.userId}> — **${e.totalPoints.toLocaleString("id-ID")} pts**`;
  }).join("\n");

  const embed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(`Murphy Valuable Person — Season ${state.seasonNumber || 1}`)
    .setDescription(
      window.isPreSeason
        ? `Season 1 dimulai **7 Desember 2026 (00:00 WIB)**.\nKumpulkan poin dari **Chat**, **Voice Aktif**, **Streak**, dan **Event**!\n*(Khusus member — staff tidak dihitung).*`
        : (top3Text
          ? `**Top 3 Sementara (${window.rangeLabel}):**\n${top3Text}`
          : `Periode **${window.rangeLabel}** sedang berlangsung. Belum ada poin tercatat!`)
    )
    .setImage("attachment://murphy-mvp-leaderboard.jpg")
    .setFooter({
      text: "Murphy. | path of our own. • Reset otomatis tiap tanggal 7 (00:00 WIB)"
    })
    .setTimestamp();

  return {
    embeds: [embed],
    files: [cardAttachment]
  };
}

async function refreshMvpBoardForGuild(guild, client) {
  const state = getGuildMvpState(guild.id);
  if (!state.boardChannelId) {
    return false;
  }

  const channel = guild.channels.cache.get(state.boardChannelId)
    || await guild.channels.fetch(state.boardChannelId).catch(() => null);

  if (!channel || channel.type !== ChannelType.GuildText) {
    return false;
  }

  const payload = await buildMvpBoardPayload(guild, client);

  if (state.boardMessageId) {
    const existingMessage = await channel.messages.fetch(state.boardMessageId).catch(() => null);
    if (existingMessage) {
      await existingMessage.edit(payload).catch(() => null);
      return true;
    }
  }

  const sent = await channel.send(payload).catch(() => null);
  if (sent) {
    updateGuildMvpState(guild.id, (cur) => ({
      ...cur,
      boardMessageId: sent.id
    }));
    return true;
  }

  return false;
}

async function rotateMvpRole(guild, previousUserId, newWinnerId, mvpRoleId) {
  if (!mvpRoleId) {
    return { assigned: false, reason: "Role MVP belum diatur." };
  }

  const role = guild.roles.cache.get(mvpRoleId)
    || await guild.roles.fetch(mvpRoleId).catch(() => null);

  if (!role || role.managed) {
    return { assigned: false, reason: "Role MVP tidak ditemukan atau managed." };
  }

  if (guild.members.me && guild.members.me.roles.highest.comparePositionTo(role) <= 0) {
    return { assigned: false, reason: "Posisi role bot harus di atas role MVP." };
  }

  if (previousUserId && previousUserId !== newWinnerId) {
    const prevMember = guild.members.cache.get(previousUserId)
      || await guild.members.fetch(previousUserId).catch(() => null);
    if (prevMember && prevMember.roles.cache.has(role.id)) {
      await prevMember.roles.remove(role, "MVP Season ended").catch(() => null);
    }
  }

  if (!newWinnerId) {
    return { assigned: false, reason: "Tidak ada pemenang." };
  }

  const winnerMember = guild.members.cache.get(newWinnerId)
    || await guild.members.fetch(newWinnerId).catch(() => null);
  if (!winnerMember) {
    return { assigned: false, reason: "Pemenang tidak ditemukan di server." };
  }

  await winnerMember.roles.add(role, "Murphy Valuable Person Winner").catch(() => null);
  return { assigned: true, role };
}

async function finalizeMvpSeasonForGuild(guild, client, { forceSeasonKey = "" } = {}) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const nextSeasonKey = forceSeasonKey || window.seasonKey;
  const ranked = await getRankedMvpEntries(guild, client, 3);
  const winner = ranked[0] || null;
  const closedSeasonNumber = state.seasonNumber || 1;
  const closedSeasonKey = state.seasonKey || SEASON_1_START_KEY;

  let roleResult = { assigned: false };
  if (winner) {
    roleResult = await rotateMvpRole(guild, state.currentMvpUserId, winner.userId, state.mvpRoleId);
  }

  // Send announcement
  const announceChannelId = state.announceChannelId || state.boardChannelId;
  if (announceChannelId && winner) {
    const announceChannel = guild.channels.cache.get(announceChannelId)
      || await guild.channels.fetch(announceChannelId).catch(() => null);

    if (announceChannel && announceChannel.type === ChannelType.GuildText) {
      const podiumLines = ranked.map((entry, idx) => {
        const medals = ["🥇", "🥈", "🥉"];
        return `${medals[idx]} <@${entry.userId}> — **${entry.totalPoints.toLocaleString("id-ID")} PTS** *(Chat ${entry.chatMessages} • VC ${(entry.voiceMinutes / 60).toFixed(1)}h • Streak ${entry.streakDays}d)*`;
      }).join("\n");

      const announceEmbed = new EmbedBuilder()
        .setColor("#fbbf24")
        .setAuthor({ name: "Murphy. | path of our own." })
        .setTitle(`🏆 MURPHY VALUABLE PERSON — SEASON ${closedSeasonNumber}`)
        .setDescription(
          [
            `Selamat kepada <@${winner.userId}> sebagai **Best Member of The Month (MVP)** Season ${closedSeasonNumber}!`,
            "",
            "**Top 3 Podium:**",
            podiumLines,
            "",
            roleResult.assigned && state.mvpRoleId
              ? `Role <@&${state.mvpRoleId}> telah diberikan secara otomatis!`
              : "Terima kasih atas kontribusi & keaktifannya di Murphy!",
            "",
            `Season ${closedSeasonNumber + 1} resmi dimulai sekarang — poin di-reset ke 0!`
          ].join("\n")
        )
        .setThumbnail(winner.avatarUrl || null)
        .setFooter({ text: "Murphy Valuable Person • Best Member of The Month" })
        .setTimestamp();

      await announceChannel.send({
        content: `🎉 Selamat <@${winner.userId}>!`,
        embeds: [announceEmbed]
      }).catch(() => null);
    }
  }

  // Archive to Hall of Fame & reset entries
  updateGuildMvpState(guild.id, (cur) => {
    const hallOfFame = Array.isArray(cur.hallOfFame) ? [...cur.hallOfFame] : [];
    if (winner) {
      hallOfFame.unshift({
        seasonNumber: closedSeasonNumber,
        seasonKey: closedSeasonKey,
        closedAt: new Date().toISOString(),
        winnerUserId: winner.userId,
        winnerTag: winner.displayName,
        totalPoints: winner.totalPoints,
        top3: ranked.map((e) => ({
          userId: e.userId,
          displayName: e.displayName,
          totalPoints: e.totalPoints
        }))
      });
    }

    return {
      ...cur,
      seasonNumber: closedSeasonNumber + 1,
      seasonKey: nextSeasonKey,
      seasonStartedAt: new Date().toISOString(),
      currentMvpUserId: winner ? winner.userId : cur.currentMvpUserId,
      entries: {},
      hallOfFame
    };
  });

  await refreshMvpBoardForGuild(guild, client).catch(() => null);

  return {
    closedSeasonNumber,
    winner,
    ranked,
    roleAssigned: roleResult.assigned
  };
}

async function checkSeasonRolloverForGuild(guild, client) {
  const window = computeSeasonWindow();
  if (window.isPreSeason) {
    return false;
  }

  const state = getGuildMvpState(guild.id);
  if (state.seasonKey && state.seasonKey < window.seasonKey) {
    await finalizeMvpSeasonForGuild(guild, client, { forceSeasonKey: window.seasonKey });
    return true;
  }

  return false;
}

function startMvpScheduler(client) {
  if (client.mvpVoiceScheduler) {
    return;
  }

  warmupMvpCardBackground().catch((error) => {
    console.error("[MVP] Failed to warmup background:", error);
  });

  // Voice tick & season rollover check every 5 minutes
  client.mvpVoiceScheduler = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      checkSeasonRolloverForGuild(guild, client).catch((error) => {
        console.error(`[MVP] Rollover check failed for ${guild.id}:`, error);
      });
      try {
        tickVoicePointsForGuild(guild, client);
      } catch (error) {
        console.error(`[MVP] Voice tick failed for ${guild.id}:`, error);
      }
    }
  }, VOICE_TICK_MINUTES * 60 * 1000);

  if (typeof client.mvpVoiceScheduler.unref === "function") {
    client.mvpVoiceScheduler.unref();
  }

  // Board auto-refresh every 60 minutes
  client.mvpBoardScheduler = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      refreshMvpBoardForGuild(guild, client).catch((error) => {
        console.error(`[MVP] Board refresh failed for ${guild.id}:`, error);
      });
    }
  }, 60 * 60 * 1000);

  if (typeof client.mvpBoardScheduler.unref === "function") {
    client.mvpBoardScheduler.unref();
  }
}

module.exports = {
  CHAT_DAILY_CAP,
  VOICE_DAILY_CAP,
  STREAK_POINTS_PER_DAY,
  addMvpBonusPoints,
  buildMvpBoardPayload,
  computeSeasonWindow,
  finalizeMvpSeasonForGuild,
  getGuildMvpState,
  getMvpEntry,
  getRankedMvpEntries,
  getTotalPoints,
  isExcludedStaffMember,
  refreshMvpBoardForGuild,
  startMvpScheduler,
  trackMvpChatMessage,
  trackMvpStreakUsers,
  updateGuildMvpState
};

