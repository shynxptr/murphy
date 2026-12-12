const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const {
  getGuildMvpState,
  getMvpEntry,
  getSeasonMvpEntry,
  listMvpEntries,
  listSeasonMvpEntries,
  updateGuildMvpState,
  updateMvpEntry,
  updateSeasonMvpEntry
} = require("../../services/mvpStore");
const { getGuildSettings } = require("../../services/guildConfigService");
const { createMvpLeaderboardCard, warmupMvpCardBackground } = require("./mvpCard");

const MVP_TIMEZONE = "Asia/Jakarta";
const SEASON_RESET_DAY = 7;
const MONTHS_PER_SEASON = 3;
const OFF_SEASON_DAYS = 14;
const SEASON_1_START_YEAR = 2026;
const SEASON_1_START_MONTH = 12;
const SEASON_1_START_DAY = 7;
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

function makeUtcDate(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day));
}

function addCalendarMonths(utcDate, deltaMonths) {
  const y = utcDate.getUTCFullYear();
  const m = utcDate.getUTCMonth();
  const d = utcDate.getUTCDate();
  const targetFirst = new Date(Date.UTC(y, m + deltaMonths, 1));
  const lastDayOfTarget = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), Math.min(d, lastDayOfTarget)));
}

function addCalendarDays(utcDate, deltaDays) {
  return new Date(utcDate.getTime() + deltaDays * 24 * 60 * 60 * 1000);
}

function formatUtcDateKey(utcDate) {
  return `${utcDate.getUTCFullYear()}-${pad2(utcDate.getUTCMonth() + 1)}-${pad2(utcDate.getUTCDate())}`;
}

function formatShortDateId(utcDate) {
  return `${utcDate.getUTCDate()} ${SHORT_MONTHS_ID[utcDate.getUTCMonth()]}`;
}

/**
 * Returns the active monthly period, 3-month Season, or 2-week Off-Season window (WIB).
 * - Season 1 starts 7 Dec 2026 (00:00 WIB), lasts 3 months (Month 1, 2, 3).
 * - Between every Season, there is a 14-day (2-week) Off-Season break.
 * - Monthly MVP resets at the end of each month; Grand MVP is crowned at the end of Month 3.
 */
function computeSeasonWindow(date = new Date()) {
  const wib = getWibDateParts(date);
  const todayUtc = makeUtcDate(wib.year, wib.month, wib.day);
  const season1Start = makeUtcDate(SEASON_1_START_YEAR, SEASON_1_START_MONTH, SEASON_1_START_DAY);

  if (todayUtc < season1Start) {
    return {
      seasonNumber: 1,
      monthInSeason: 1,
      periodKey: SEASON_1_START_KEY,
      seasonKey: SEASON_1_START_KEY,
      monthRangeLabel: "7 Des – 7 Jan",
      seasonRangeLabel: "7 Des – 7 Mar",
      rangeLabel: "7 Des – 7 Jan",
      isPreSeason: true,
      isOffSeason: false,
      nextSeasonStartLabel: "7 Des",
      wibDateKey: wib.dateKey
    };
  }

  let seasonNumber = 1;
  let seasonStart = season1Start;

  while (seasonNumber < 200) {
    const m1End = addCalendarMonths(seasonStart, 1);
    const m2End = addCalendarMonths(seasonStart, 2);
    const seasonEnd = addCalendarMonths(seasonStart, MONTHS_PER_SEASON);
    const nextSeasonStart = addCalendarDays(seasonEnd, OFF_SEASON_DAYS);

    if (todayUtc < seasonEnd) {
      let monthInSeason = 1;
      let periodStart = seasonStart;
      let periodEnd = m1End;

      if (todayUtc >= m2End) {
        monthInSeason = 3;
        periodStart = m2End;
        periodEnd = seasonEnd;
      } else if (todayUtc >= m1End) {
        monthInSeason = 2;
        periodStart = m1End;
        periodEnd = m2End;
      }

      const monthRangeLabel = `${formatShortDateId(periodStart)} – ${formatShortDateId(periodEnd)}`;
      const seasonRangeLabel = `${formatShortDateId(seasonStart)} – ${formatShortDateId(seasonEnd)}`;

      return {
        seasonNumber,
        monthInSeason,
        periodKey: formatUtcDateKey(periodStart),
        seasonKey: formatUtcDateKey(seasonStart),
        monthRangeLabel,
        seasonRangeLabel,
        rangeLabel: monthRangeLabel,
        isPreSeason: false,
        isOffSeason: false,
        nextSeasonStartLabel: formatShortDateId(nextSeasonStart),
        wibDateKey: wib.dateKey
      };
    }

    if (todayUtc < nextSeasonStart) {
      const offRangeLabel = `${formatShortDateId(seasonEnd)} – ${formatShortDateId(nextSeasonStart)}`;
      return {
        seasonNumber: seasonNumber + 1,
        monthInSeason: 1,
        periodKey: `off:${formatUtcDateKey(seasonEnd)}`,
        seasonKey: formatUtcDateKey(nextSeasonStart),
        monthRangeLabel: offRangeLabel,
        seasonRangeLabel: offRangeLabel,
        rangeLabel: offRangeLabel,
        isPreSeason: false,
        isOffSeason: true,
        nextSeasonStartLabel: formatShortDateId(nextSeasonStart),
        wibDateKey: wib.dateKey
      };
    }

    seasonNumber += 1;
    seasonStart = nextSeasonStart;
  }

  return {
    seasonNumber: 1,
    monthInSeason: 1,
    periodKey: SEASON_1_START_KEY,
    seasonKey: SEASON_1_START_KEY,
    monthRangeLabel: "7 Des – 7 Jan",
    seasonRangeLabel: "7 Des – 7 Mar",
    rangeLabel: "7 Des – 7 Jan",
    isPreSeason: false,
    isOffSeason: false,
    nextSeasonStartLabel: "",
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
  if (window.isPreSeason || window.isOffSeason) {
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

  let gainAwarded = 0;
  updateMvpEntry(message.guild.id, message.author.id, (current) => {
    const normalized = resetDailyCountersIfNeeded(current, window.wibDateKey);
    if (normalized.dailyChatPoints >= CHAT_DAILY_CAP) {
      return {
        ...normalized,
        lastChatAt: now
      };
    }

    const gain = Math.min(CHAT_POINTS_PER_MSG, CHAT_DAILY_CAP - normalized.dailyChatPoints);
    gainAwarded = gain;
    return {
      ...normalized,
      chatPoints: (normalized.chatPoints || 0) + gain,
      chatMessages: (normalized.chatMessages || 0) + 1,
      dailyChatPoints: normalized.dailyChatPoints + gain,
      lastChatAt: now
    };
  });

  if (gainAwarded > 0) {
    updateSeasonMvpEntry(message.guild.id, message.author.id, (current) => ({
      ...current,
      chatPoints: (current.chatPoints || 0) + gainAwarded,
      chatMessages: (current.chatMessages || 0) + 1
    }));
  }

  return gainAwarded > 0;
}

async function trackMvpStreakUsers(guild, userIds = [], client) {
  if (!guild || !Array.isArray(userIds) || !userIds.length) {
    return;
  }

  const window = computeSeasonWindow();
  if (window.isPreSeason || window.isOffSeason) {
    return;
  }

  for (const userId of userIds) {
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);

    if (!member || isExcludedStaffMember(member, client)) {
      continue;
    }

    let streakAwarded = false;
    updateMvpEntry(guild.id, userId, (current) => {
      if (current.lastStreakDate === window.wibDateKey) {
        return current;
      }

      streakAwarded = true;
      return {
        ...current,
        streakPoints: (current.streakPoints || 0) + STREAK_POINTS_PER_DAY,
        streakDays: (current.streakDays || 0) + 1,
        lastStreakDate: window.wibDateKey
      };
    });

    if (streakAwarded) {
      updateSeasonMvpEntry(guild.id, userId, (current) => ({
        ...current,
        streakPoints: (current.streakPoints || 0) + STREAK_POINTS_PER_DAY,
        streakDays: (current.streakDays || 0) + 1
      }));
    }
  }
}

function tickVoicePointsForGuild(guild, client) {
  const window = computeSeasonWindow();
  if (window.isPreSeason || window.isOffSeason) {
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

      let voiceGain = 0;
      updateMvpEntry(guild.id, member.id, (current) => {
        const normalized = resetDailyCountersIfNeeded(current, window.wibDateKey);
        if (normalized.dailyVoicePoints >= VOICE_DAILY_CAP) {
          return normalized;
        }

        const gain = Math.min(VOICE_POINTS_PER_TICK, VOICE_DAILY_CAP - normalized.dailyVoicePoints);
        voiceGain = gain;
        return {
          ...normalized,
          voicePoints: (normalized.voicePoints || 0) + gain,
          voiceMinutes: (normalized.voiceMinutes || 0) + VOICE_TICK_MINUTES,
          dailyVoicePoints: normalized.dailyVoicePoints + gain
        };
      });

      if (voiceGain > 0) {
        updateSeasonMvpEntry(guild.id, member.id, (current) => ({
          ...current,
          voicePoints: (current.voicePoints || 0) + voiceGain,
          voiceMinutes: (current.voiceMinutes || 0) + VOICE_TICK_MINUTES
        }));
      }
    }
  }
}

function addMvpBonusPoints(guildId, userId, points, reason, moderatorId) {
  const numericPoints = Number.parseInt(String(points), 10);
  if (!Number.isInteger(numericPoints) || numericPoints === 0) {
    return null;
  }

  updateSeasonMvpEntry(guildId, userId, (current) => ({
    ...current,
    bonusPoints: (current.bonusPoints || 0) + numericPoints
  }));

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

async function getRankedEntriesFromList(guild, client, rawEntries, limit = 10) {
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

async function getRankedMvpEntries(guild, client, limit = 10) {
  return getRankedEntriesFromList(guild, client, listMvpEntries(guild.id), limit);
}

async function getRankedSeasonMvpEntries(guild, client, limit = 10) {
  return getRankedEntriesFromList(guild, client, listSeasonMvpEntries(guild.id), limit);
}

async function buildMvpBoardPayload(guild, client, { mode = "monthly" } = {}) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const isSeasonMode = mode === "season";
  const topEntries = isSeasonMode
    ? await getRankedSeasonMvpEntries(guild, client, 10)
    : await getRankedMvpEntries(guild, client, 10);

  const seasonNumber = state.seasonNumber || window.seasonNumber || 1;
  const monthInSeason = state.monthInSeason || window.monthInSeason || 1;

  const cardAttachment = await createMvpLeaderboardCard({
    entries: window.isOffSeason ? [] : topEntries,
    seasonNumber,
    monthInSeason,
    seasonRangeLabel: isSeasonMode ? window.seasonRangeLabel : window.monthRangeLabel,
    subtitle: window.isOffSeason
      ? `Off-Season Break • Season ${window.seasonNumber} Dimulai ${window.nextSeasonStartLabel}`
      : isSeasonMode
        ? `Grand MVP Standings — Season ${seasonNumber} (3 Bulan)`
        : "Best Member of The Month",
    footerLeft: window.isOffSeason
      ? `Jeda 2 minggu antar season • Poin aktif lagi ${window.nextSeasonStartLabel} (00:00 WIB)`
      : isSeasonMode
        ? `Akumulasi 3 bulan • Penobatan Grand MVP di akhir Season ${seasonNumber}`
        : "Reset bulanan tiap periode  •  Gunakan /mvp untuk cek detail poinmu",
    footerRight: window.isOffSeason ? `Off-Season • ${window.monthRangeLabel}` : "",
    isPreSeason: window.isPreSeason,
    isOffSeason: window.isOffSeason,
    nextSeasonStartLabel: window.nextSeasonStartLabel,
    isSeasonMode
  });

  const top3Text = topEntries.slice(0, 3).map((e, idx) => {
    const medals = ["🥇", "🥈", "🥉"];
    return `${medals[idx]} <@${e.userId}> — **${e.totalPoints.toLocaleString("id-ID")} pts**`;
  }).join("\n");

  const accentColor = window.isOffSeason ? "#64748b" : (isSeasonMode ? "#fbbf24" : "#38bdf8");

  const imageEmbed = new EmbedBuilder()
    .setColor(accentColor)
    .setImage("attachment://murphy-mvp-leaderboard.jpg");

  const listEmbed = new EmbedBuilder()
    .setColor(accentColor)
    .setTitle(
      window.isOffSeason
        ? `Off-Season MVP — Jeda 2 Minggu (${window.monthRangeLabel})`
        : isSeasonMode
          ? `Grand MVP Standings — Season ${seasonNumber} (${window.seasonRangeLabel})`
          : `Murphy Valuable Person — Season ${seasonNumber} • Month ${monthInSeason}`
    )
    .setDescription(
      window.isPreSeason
        ? `Season 1 dimulai **7 Desember 2026 (00:00 WIB)** *(1 Season = 3 bulan, jeda 2 minggu antar season)*.\n*(Khusus member — staff tidak dihitung).*`
        : window.isOffSeason
          ? `Sedang dalam **jeda off-season 2 minggu** (${window.monthRangeLabel}).\n**Season ${window.seasonNumber} • Month 1** akan dimulai pada **${window.nextSeasonStartLabel} (00:00 WIB)**!`
          : (top3Text
            ? `**Top 3 Sementara (${isSeasonMode ? window.seasonRangeLabel : window.monthRangeLabel}):**\n${top3Text}`
            : `Periode **${isSeasonMode ? window.seasonRangeLabel : window.monthRangeLabel}** sedang berlangsung. Belum ada poin tercatat!`)
    )
    .setFooter({
      text: window.isOffSeason
        ? `Murphy. | path of our own. • Season ${window.seasonNumber} dimulai ${window.nextSeasonStartLabel}`
        : isSeasonMode
          ? `Murphy. | path of our own. • Grand MVP diumumkan akhir Season ${seasonNumber}`
          : `Murphy. | path of our own. • Season ${seasonNumber} (${window.seasonRangeLabel}) • Jeda 2 minggu antar season`
    })
    .setTimestamp();

  return {
    embeds: [imageEmbed, listEmbed],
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
      await existingMessage.edit({ ...payload, attachments: [] }).catch(() => null);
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

async function finalizeMvpSeasonForGuild(guild, client, { forcePeriodKey = "", forceSeasonKey = "" } = {}) {
  const state = getGuildMvpState(guild.id);
  const window = computeSeasonWindow();
  const closedSeasonNumber = state.seasonNumber || 1;
  const closedMonthInSeason = state.monthInSeason || 1;
  const closedPeriodKey = state.periodKey || SEASON_1_START_KEY;
  const isEndOfSeason = closedMonthInSeason >= MONTHS_PER_SEASON;

  const monthlyRanked = await getRankedMvpEntries(guild, client, 3);
  const monthlyWinner = monthlyRanked[0] || null;

  let monthlyRoleResult = { assigned: false };
  if (monthlyWinner) {
    monthlyRoleResult = await rotateMvpRole(guild, state.currentMvpUserId, monthlyWinner.userId, state.mvpRoleId);
  }

  let grandRanked = [];
  let grandWinner = null;
  let grandRoleResult = { assigned: false };

  if (isEndOfSeason) {
    grandRanked = await getRankedSeasonMvpEntries(guild, client, 3);
    grandWinner = grandRanked[0] || null;
    if (grandWinner && state.grandMvpRoleId) {
      grandRoleResult = await rotateMvpRole(guild, state.currentGrandMvpUserId, grandWinner.userId, state.grandMvpRoleId);
    }
  }

  // Send announcement(s)
  const announceChannelId = state.announceChannelId || state.boardChannelId;
  if (announceChannelId && (monthlyWinner || grandWinner)) {
    const announceChannel = guild.channels.cache.get(announceChannelId)
      || await guild.channels.fetch(announceChannelId).catch(() => null);

    if (announceChannel && announceChannel.type === ChannelType.GuildText) {
      if (monthlyWinner) {
        const podiumLines = monthlyRanked.map((entry, idx) => {
          const medals = ["🥇", "🥈", "🥉"];
          return `${medals[idx]} <@${entry.userId}> — **${entry.totalPoints.toLocaleString("id-ID")} PTS** *(Chat ${entry.chatMessages} • VC ${(entry.voiceMinutes / 60).toFixed(1)}h • Streak ${entry.streakDays}d)*`;
        }).join("\n");

        const announceEmbed = new EmbedBuilder()
          .setColor("#38bdf8")
          .setAuthor({ name: "Murphy. | path of our own." })
          .setTitle(`🏆 MURPHY VALUABLE PERSON — S${closedSeasonNumber} MONTH ${closedMonthInSeason}`)
          .setDescription(
            [
              `Selamat kepada <@${monthlyWinner.userId}> sebagai **Best Member of The Month (MVP)** Season ${closedSeasonNumber} Bulan ${closedMonthInSeason}!`,
              "",
              "**Top 3 Bulanan:**",
              podiumLines,
              "",
              monthlyRoleResult.assigned && state.mvpRoleId
                ? `Role <@&${state.mvpRoleId}> telah diberikan secara otomatis!`
                : "Terima kasih atas kontribusi & keaktifannya di Murphy!",
              "",
              isEndOfSeason
                ? `Bulan ke-3 selesai — Season ${closedSeasonNumber} resmi ditutup!`
                : `Poin bulanan di-reset untuk **Season ${closedSeasonNumber} • Month ${closedMonthInSeason + 1}** *(akumulasi Season ${closedSeasonNumber} tetap berlanjut menuju Grand MVP)*!`
            ].join("\n")
          )
          .setThumbnail(monthlyWinner.avatarUrl || null)
          .setFooter({ text: "Murphy Valuable Person • Best Member of The Month" })
          .setTimestamp();

        await announceChannel.send({
          content: `🎉 Selamat <@${monthlyWinner.userId}>!`,
          embeds: [announceEmbed]
        }).catch(() => null);
      }

      if (isEndOfSeason && grandWinner) {
        const grandPodiumLines = grandRanked.map((entry, idx) => {
          const medals = ["👑", "🥈", "🥉"];
          return `${medals[idx]} <@${entry.userId}> — **${entry.totalPoints.toLocaleString("id-ID")} PTS** *(akumulasi 3 bulan)*`;
        }).join("\n");

        const grandEmbed = new EmbedBuilder()
          .setColor("#fbbf24")
          .setAuthor({ name: "Murphy. | path of our own." })
          .setTitle(`👑 GRAND MVP — SEASON ${closedSeasonNumber}`)
          .setDescription(
            [
              `Setelah 3 bulan perjalanan **Season ${closedSeasonNumber}**, selamat kepada <@${grandWinner.userId}> sebagai **GRAND MURPHY VALUABLE PERSON**!`,
              "",
              "**Top 3 Akumulasi Season:**",
              grandPodiumLines,
              "",
              grandRoleResult.assigned && state.grandMvpRoleId
                ? `Role eksklusif <@&${state.grandMvpRoleId}> telah diberikan!`
                : "Selamat atas pencapaian luar biasa selama 1 Season penuh!",
              "",
              `✨ Jeda **Off-Season 2 minggu** dimulai sekarang — **Season ${closedSeasonNumber + 1}** akan dibuka otomatis pada **${window.nextSeasonStartLabel} (00:00 WIB)**!`
            ].join("\n")
          )
          .setThumbnail(grandWinner.avatarUrl || null)
          .setFooter({ text: `Grand MVP Season ${closedSeasonNumber} • Murphy. | path of our own.` })
          .setTimestamp();

        await announceChannel.send({
          content: `👑 Selamat kepada Grand MVP Season ${closedSeasonNumber}: <@${grandWinner.userId}>!`,
          embeds: [grandEmbed]
        }).catch(() => null);
      }
    }
  }

  const nextSeasonNumber = isEndOfSeason ? closedSeasonNumber + 1 : closedSeasonNumber;
  const nextMonthInSeason = isEndOfSeason ? 1 : closedMonthInSeason + 1;
  const nextPeriodKey = forcePeriodKey || window.periodKey;
  const nextSeasonKey = isEndOfSeason ? (forceSeasonKey || window.seasonKey) : (state.seasonKey || window.seasonKey);

  // Archive to Hall of Fame & reset monthly (and season if Month 3 ended)
  updateGuildMvpState(guild.id, (cur) => {
    const hallOfFame = Array.isArray(cur.hallOfFame) ? [...cur.hallOfFame] : [];
    if (monthlyWinner) {
      hallOfFame.unshift({
        seasonNumber: closedSeasonNumber,
        monthInSeason: closedMonthInSeason,
        periodKey: closedPeriodKey,
        closedAt: new Date().toISOString(),
        winnerUserId: monthlyWinner.userId,
        winnerTag: monthlyWinner.displayName,
        totalPoints: monthlyWinner.totalPoints,
        top3: monthlyRanked.map((e) => ({
          userId: e.userId,
          displayName: e.displayName,
          totalPoints: e.totalPoints
        }))
      });
    }

    const seasonHallOfFame = Array.isArray(cur.seasonHallOfFame) ? [...cur.seasonHallOfFame] : [];
    if (isEndOfSeason && grandWinner) {
      seasonHallOfFame.unshift({
        seasonNumber: closedSeasonNumber,
        closedAt: new Date().toISOString(),
        winnerUserId: grandWinner.userId,
        winnerTag: grandWinner.displayName,
        totalPoints: grandWinner.totalPoints,
        top3: grandRanked.map((e) => ({
          userId: e.userId,
          displayName: e.displayName,
          totalPoints: e.totalPoints
        }))
      });
    }

    return {
      ...cur,
      seasonNumber: nextSeasonNumber,
      monthInSeason: nextMonthInSeason,
      periodKey: nextPeriodKey,
      seasonKey: nextSeasonKey,
      seasonStartedAt: isEndOfSeason ? new Date().toISOString() : cur.seasonStartedAt,
      currentMvpUserId: monthlyWinner ? monthlyWinner.userId : cur.currentMvpUserId,
      currentGrandMvpUserId: (isEndOfSeason && grandWinner) ? grandWinner.userId : cur.currentGrandMvpUserId,
      entries: {},
      seasonEntries: isEndOfSeason ? {} : (cur.seasonEntries || {}),
      hallOfFame,
      seasonHallOfFame
    };
  });

  await refreshMvpBoardForGuild(guild, client).catch(() => null);

  return {
    closedSeasonNumber,
    closedMonthInSeason,
    isEndOfSeason,
    winner: monthlyWinner,
    grandWinner,
    ranked: monthlyRanked,
    roleAssigned: monthlyRoleResult.assigned,
    grandRoleAssigned: grandRoleResult.assigned
  };
}

async function checkSeasonRolloverForGuild(guild, client) {
  const window = computeSeasonWindow();
  if (window.isPreSeason) {
    return false;
  }

  const state = getGuildMvpState(guild.id);
  const storedPeriodKey = state.periodKey || state.seasonKey || SEASON_1_START_KEY;

  if (storedPeriodKey === window.periodKey) {
    return false;
  }

  // Transitioning OUT of off-season into the new active season (no finalize needed — already finalized when entering off-season)
  if (storedPeriodKey.startsWith("off:") && !window.isOffSeason) {
    updateGuildMvpState(guild.id, (cur) => ({
      ...cur,
      seasonNumber: window.seasonNumber,
      monthInSeason: window.monthInSeason,
      periodKey: window.periodKey,
      seasonKey: window.seasonKey,
      seasonStartedAt: new Date().toISOString()
    }));
    await refreshMvpBoardForGuild(guild, client).catch(() => null);
    return true;
  }

  // Active month ended (either moving to next month in season, OR Month 3 ended -> entering 2-week off-season)
  if (!storedPeriodKey.startsWith("off:")) {
    await finalizeMvpSeasonForGuild(guild, client, {
      forcePeriodKey: window.periodKey,
      forceSeasonKey: window.seasonKey
    });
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

  // Refresh board shortly after startup so deploys take effect right away
  const initTimer = setTimeout(() => {
    for (const guild of client.guilds.cache.values()) {
      refreshMvpBoardForGuild(guild, client).catch((error) => {
        console.error(`[MVP] Initial board refresh failed for ${guild.id}:`, error);
      });
    }
  }, 8000);
  if (typeof initTimer.unref === "function") {
    initTimer.unref();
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
  getSeasonMvpEntry,
  getRankedMvpEntries,
  getRankedSeasonMvpEntries,
  getTotalPoints,
  isExcludedStaffMember,
  refreshMvpBoardForGuild,
  startMvpScheduler,
  trackMvpChatMessage,
  trackMvpStreakUsers,
  updateGuildMvpState
};

