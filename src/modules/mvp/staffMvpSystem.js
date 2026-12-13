const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const {
  getGuildStaffMvpState,
  getStaffMvpEntry,
  listStaffMvpEntries,
  updateGuildStaffMvpState,
  updateStaffMvpEntry
} = require("../../services/staffMvpStore");
const { getGuildSettings } = require("../../services/guildConfigService");
const { computeSeasonWindow } = require("./mvpSystem");
const { createStaffMvpBoardCard } = require("./staffMvpCard");

const CHAT_COOLDOWN_MS = 20 * 1000;
const CHAT_MIN_LENGTH = 3;
const CHAT_POINTS_PER_MSG = 1;
const CHAT_DAILY_CAP = 100;

const VOICE_TICK_MINUTES = 5;
const VOICE_POINTS_PER_TICK = 1;
const VOICE_DAILY_CAP = 120;

const TICKET_ACTION_POINTS = 10;
const RATING_POINTS_PER_STAR = 3; // 5★ = +15 pts
const MOD_ACTION_POINTS = 5;
const MOD_DAILY_CAP = 50;
const KUDOS_STAFF_POINTS = 5;
const KUDOS_DAILY_CAP = 25;

const VERIF_STAFF_ROLE_ID = "1558778004425932890";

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

function getStaffTotalPoints(entry) {
  if (!entry) return 0;
  return Math.max(
    0,
    (Number(entry.chatPoints) || 0)
      + (Number(entry.voicePoints) || 0)
      + (Number(entry.ticketPoints) || 0)
      + (Number(entry.ratingPoints) || 0)
      + (Number(entry.modPoints) || 0)
      + (Number(entry.kudosPoints) || 0)
      + (Number(entry.bonusPoints) || 0)
  );
}

/**
 * Staff MVP Eligibility:
 * - Bots NEVER eligible.
 * - Server Owner & Bot Owner ALWAYS excluded ("owner kecualikan").
 * - Explicitly excluded userIds ALWAYS excluded.
 * - If guild configured `staffRoleIds`, member must have at least one of those roles.
 * - Otherwise auto-detects staff via Discord staff perms or ticket/verif support roles.
 */
function isEligibleStaffMember(member, client) {
  if (!member || !member.guild || member.user?.bot) {
    return false;
  }

  // Strictly exclude Server Owner
  if (member.id === member.guild.ownerId) {
    return false;
  }

  // Strictly exclude Bot Owner
  const botOwnerId = String(client?.config?.botOwnerId || "").trim();
  if (botOwnerId && member.id === botOwnerId) {
    return false;
  }

  const state = getGuildStaffMvpState(member.guild.id);
  if (state.excludedUserIds.includes(member.id)) {
    return false;
  }

  // If custom staff roles are explicitly configured, match those
  if (state.staffRoleIds.length > 0) {
    return state.staffRoleIds.some((roleId) => member.roles?.cache?.has(roleId));
  }

  // Default automatic staff detection
  if (member.permissions && STAFF_PERMISSIONS.some((perm) => member.permissions.has(perm))) {
    return true;
  }

  const guildSettings = getGuildSettings(member.guild.id, {});
  const supportRoleId = guildSettings?.tickets?.supportRoleId || client?.config?.tickets?.supportRoleId || "";
  if (supportRoleId && member.roles?.cache?.has(supportRoleId)) {
    return true;
  }

  const staffDutyRoleId = guildSettings?.staffDuty?.staffRoleId || "";
  if (staffDutyRoleId && member.roles?.cache?.has(staffDutyRoleId)) {
    return true;
  }

  if (member.roles?.cache?.has(VERIF_STAFF_ROLE_ID)) {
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
    dailyVoicePoints: 0,
    dailyModPoints: 0,
    dailyKudosPoints: 0
  };
}

function syncPeriodIfNeeded(guildId) {
  const window = computeSeasonWindow();
  const state = getGuildStaffMvpState(guildId);
  if (!state.periodKey) {
    updateGuildStaffMvpState(guildId, (cur) => ({
      ...cur,
      periodKey: window.periodKey,
      seasonNumber: window.seasonNumber,
      monthInSeason: window.monthInSeason
    }));
  }
  return window;
}

async function trackStaffMvpChatMessage(message, client) {
  if (!message?.guild || !message.member || message.author?.bot) {
    return false;
  }

  if (!isEligibleStaffMember(message.member, client)) {
    return false;
  }

  const content = String(message.content || "").trim();
  const prefix = String(client?.config?.prefix || "f").toLowerCase();
  if (content.length < CHAT_MIN_LENGTH || content.toLowerCase().startsWith(prefix)) {
    return false;
  }

  const window = syncPeriodIfNeeded(message.guild.id);
  const now = Date.now();
  const existing = getStaffMvpEntry(message.guild.id, message.author.id);
  if (existing && now - (existing.lastChatAt || 0) < CHAT_COOLDOWN_MS) {
    return false;
  }

  let awarded = 0;
  updateStaffMvpEntry(message.guild.id, message.author.id, (cur) => {
    const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
    if (norm.dailyChatPoints >= CHAT_DAILY_CAP) {
      return { ...norm, lastChatAt: now };
    }
    const gain = Math.min(CHAT_POINTS_PER_MSG, CHAT_DAILY_CAP - norm.dailyChatPoints);
    awarded = gain;
    return {
      ...norm,
      chatPoints: (norm.chatPoints || 0) + gain,
      chatMessages: (norm.chatMessages || 0) + 1,
      dailyChatPoints: norm.dailyChatPoints + gain,
      lastChatAt: now,
      updatedAt: new Date(now).toISOString()
    };
  });

  return awarded > 0;
}

async function trackStaffTicketAction(guild, member, client) {
  if (!guild || !member || !isEligibleStaffMember(member, client)) {
    return 0;
  }

  const window = syncPeriodIfNeeded(guild.id);
  const now = Date.now();
  updateStaffMvpEntry(guild.id, member.id, (cur) => {
    const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
    return {
      ...norm,
      ticketPoints: (norm.ticketPoints || 0) + TICKET_ACTION_POINTS,
      ticketsHandled: (norm.ticketsHandled || 0) + 1,
      updatedAt: new Date(now).toISOString()
    };
  });

  return TICKET_ACTION_POINTS;
}

/**
 * Matches a staff member from free-text `staffName` in `fthanks` feedback modal
 * and awards +3 pts per star (5★ = +15 pts).
 */
async function trackStaffTicketRatingByName(guild, staffName, rating, client) {
  if (!guild || !staffName) return null;

  const safeRating = Math.min(5, Math.max(1, Number.parseInt(String(rating || 0), 10) || 0));
  if (!safeRating) return null;

  const raw = String(staffName).trim();
  const cleanToken = raw.replace(/^<@!?(\d+)>$/, "$1").replace(/^@/, "").trim().toLowerCase();
  if (!cleanToken) return null;

  if (guild.members.cache.size < Math.min(guild.memberCount || 0, 50)) {
    await guild.members.fetch().catch(() => null);
  }

  let matched = null;
  if (/^\d{17,20}$/.test(cleanToken)) {
    matched = guild.members.cache.get(cleanToken) || await guild.members.fetch(cleanToken).catch(() => null);
  }

  if (!matched) {
    const eligibleStaff = [...guild.members.cache.values()].filter((m) => isEligibleStaffMember(m, client));
    // 1. Exact username / globalName / displayName match
    matched = eligibleStaff.find((m) => (
      m.user.username.toLowerCase() === cleanToken
      || (m.user.globalName && m.user.globalName.toLowerCase() === cleanToken)
      || (m.displayName && m.displayName.toLowerCase() === cleanToken)
    )) || null;

    // 2. Partial word match (e.g. "Kak Aruna" -> displayName contains "aruna")
    if (!matched) {
      const words = cleanToken
        .replace(/^(kak|ka|min|admin|staff|bang|bg|mas|mbak|mba|ci|ko)\s+/i, "")
        .trim();
      if (words.length >= 2) {
        matched = eligibleStaff.find((m) => (
          m.displayName.toLowerCase().includes(words)
          || m.user.username.toLowerCase().includes(words)
          || (m.user.globalName && m.user.globalName.toLowerCase().includes(words))
        )) || null;
      }
    }
  }

  if (!matched || !isEligibleStaffMember(matched, client)) {
    return null;
  }

  const pts = safeRating * RATING_POINTS_PER_STAR;
  const window = syncPeriodIfNeeded(guild.id);
  const now = Date.now();

  updateStaffMvpEntry(guild.id, matched.id, (cur) => {
    const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
    return {
      ...norm,
      ratingPoints: (norm.ratingPoints || 0) + pts,
      ratingsCount: (norm.ratingsCount || 0) + 1,
      ratingStarsSum: (norm.ratingStarsSum || 0) + safeRating,
      updatedAt: new Date(now).toISOString()
    };
  });

  return { member: matched, points: pts, rating: safeRating };
}

async function trackStaffModerationAction(guild, moderatorUserId, client) {
  if (!guild || !moderatorUserId) return 0;

  const member = guild.members.cache.get(moderatorUserId)
    || await guild.members.fetch(moderatorUserId).catch(() => null);

  if (!member || !isEligibleStaffMember(member, client)) {
    return 0;
  }

  const window = syncPeriodIfNeeded(guild.id);
  const now = Date.now();
  let awarded = 0;

  updateStaffMvpEntry(guild.id, member.id, (cur) => {
    const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
    if (norm.dailyModPoints >= MOD_DAILY_CAP) {
      return {
        ...norm,
        modActions: (norm.modActions || 0) + 1,
        updatedAt: new Date(now).toISOString()
      };
    }
    const gain = Math.min(MOD_ACTION_POINTS, MOD_DAILY_CAP - norm.dailyModPoints);
    awarded = gain;
    return {
      ...norm,
      modPoints: (norm.modPoints || 0) + gain,
      modActions: (norm.modActions || 0) + 1,
      dailyModPoints: norm.dailyModPoints + gain,
      updatedAt: new Date(now).toISOString()
    };
  });

  return awarded;
}

function trackStaffKudosReceived(guild, targetMember, client) {
  if (!guild || !targetMember || !isEligibleStaffMember(targetMember, client)) {
    return 0;
  }

  const window = syncPeriodIfNeeded(guild.id);
  const now = Date.now();
  let awarded = 0;

  updateStaffMvpEntry(guild.id, targetMember.id, (cur) => {
    const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
    if (norm.dailyKudosPoints >= KUDOS_DAILY_CAP) {
      return {
        ...norm,
        kudosCount: (norm.kudosCount || 0) + 1,
        updatedAt: new Date(now).toISOString()
      };
    }
    const gain = Math.min(KUDOS_STAFF_POINTS, KUDOS_DAILY_CAP - norm.dailyKudosPoints);
    awarded = gain;
    return {
      ...norm,
      kudosPoints: (norm.kudosPoints || 0) + gain,
      kudosCount: (norm.kudosCount || 0) + 1,
      dailyKudosPoints: norm.dailyKudosPoints + gain,
      updatedAt: new Date(now).toISOString()
    };
  });

  return awarded;
}

function addStaffMvpBonusPoints(guildId, userId, points, reason = "", actorId = "") {
  syncPeriodIfNeeded(guildId);
  const now = new Date().toISOString();
  return updateStaffMvpEntry(guildId, userId, (cur) => {
    const logs = Array.isArray(cur.bonusLogs) ? cur.bonusLogs.slice(0, 19) : [];
    logs.unshift({
      points,
      reason: String(reason || "Evaluasi Admin/Owner").slice(0, 120),
      actorId,
      at: now
    });
    return {
      ...cur,
      bonusPoints: (cur.bonusPoints || 0) + points,
      bonusLogs: logs,
      updatedAt: now
    };
  }, true);
}

function tickStaffMvpVoiceForGuild(guild, client) {
  const window = syncPeriodIfNeeded(guild.id);
  const afkChannelId = guild.afkChannelId || "";
  const activeVoiceStates = [...guild.voiceStates.cache.values()].filter((vs) => (
    vs.channelId
    && vs.channelId !== afkChannelId
    && !vs.selfDeaf
    && !vs.serverDeaf
    && vs.member
    && !vs.member.user?.bot
  ));

  const nowIso = new Date().toISOString();
  for (const vs of activeVoiceStates) {
    if (!isEligibleStaffMember(vs.member, client)) {
      continue;
    }

    updateStaffMvpEntry(guild.id, vs.member.id, (cur) => {
      const norm = resetDailyCountersIfNeeded(cur, window.wibDateKey);
      if (norm.dailyVoicePoints >= VOICE_DAILY_CAP) {
        return norm;
      }
      const gain = Math.min(VOICE_POINTS_PER_TICK, VOICE_DAILY_CAP - norm.dailyVoicePoints);
      return {
        ...norm,
        voicePoints: (norm.voicePoints || 0) + gain,
        voiceMinutes: (norm.voiceMinutes || 0) + VOICE_TICK_MINUTES,
        dailyVoicePoints: norm.dailyVoicePoints + gain,
        updatedAt: nowIso
      };
    });
  }
}

async function getRankedStaffEntries(guild, client, limit = 10) {
  const entries = listStaffMvpEntries(guild.id);
  const results = [];

  for (const entry of entries) {
    const totalPoints = getStaffTotalPoints(entry);
    if (totalPoints <= 0) continue;

    const member = guild.members.cache.get(entry.userId)
      || await guild.members.fetch(entry.userId).catch(() => null);
    if (!member || !isEligibleStaffMember(member, client)) {
      continue;
    }

    results.push({
      ...entry,
      totalPoints,
      displayName: member.displayName || member.user.globalName || member.user.username,
      username: member.user.username,
      avatarUrl: member.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }),
      member
    });
  }

  results.sort((a, b) => (
    (b.totalPoints - a.totalPoints)
    || (b.ticketsHandled - a.ticketsHandled)
    || (b.ratingPoints - a.ratingPoints)
    || (b.voiceMinutes - a.voiceMinutes)
    || (b.chatMessages - a.chatMessages)
  ));

  return limit > 0 ? results.slice(0, limit) : results;
}

function getUpdatedLabel() {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date());
}

async function buildStaffMvpBoardPayload(guild, client) {
  const state = getGuildStaffMvpState(guild.id);
  const window = computeSeasonWindow();
  const ranked = await getRankedStaffEntries(guild, client, 10);

  const card = await createStaffMvpBoardCard({
    entries: ranked,
    seasonNumber: state.seasonNumber || window.seasonNumber || 1,
    monthInSeason: state.monthInSeason || window.monthInSeason || 1,
    rangeLabel: window.monthRangeLabel,
    updatedLabel: `${getUpdatedLabel()} WIB`
  });

  const top3Lines = ranked.slice(0, 3).map((item, idx) => {
    const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : "🥉";
    return `${medal} <@${item.userId}> — **${item.totalPoints.toLocaleString("id-ID")} pts**`;
  });

  const imageEmbed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setImage(`attachment://${card.name}`);

  const listEmbed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setTitle(`Best Staff of The Month — Season ${state.seasonNumber || window.seasonNumber} • Month ${state.monthInSeason || window.monthInSeason}`)
    .setDescription(
      top3Lines.length
        ? `**Top 3 Staff Sementara (${window.monthRangeLabel}):**\n${top3Lines.join("\n")}`
        : `Belum ada poin kinerja staff tercatat untuk periode **${window.monthRangeLabel}**.`
    )
    .setFooter({ text: "Murphy. | path of our own. • Khusus Staff/Admin (Owner dikecualikan)" })
    .setTimestamp();

  return {
    embeds: [imageEmbed, listEmbed],
    files: [card],
    ranked
  };
}

async function refreshStaffMvpBoardForGuild(guild, client) {
  const state = getGuildStaffMvpState(guild.id);
  if (!state.boardChannelId) {
    return false;
  }

  const channel = guild.channels.cache.get(state.boardChannelId)
    || await guild.channels.fetch(state.boardChannelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    return false;
  }

  const { embeds, files } = await buildStaffMvpBoardPayload(guild, client);
  let boardMessage = state.boardMessageId
    ? await channel.messages.fetch(state.boardMessageId).catch(() => null)
    : null;

  if (boardMessage) {
    await boardMessage.edit({ embeds, files, attachments: [] }).catch(() => null);
  } else {
    boardMessage = await channel.send({ embeds, files }).catch(() => null);
  }

  if (!boardMessage) {
    return false;
  }

  updateGuildStaffMvpState(guild.id, (cur) => ({
    ...cur,
    boardMessageId: boardMessage.id
  }), true);

  return true;
}

async function finalizeStaffMvpPeriodForGuild(guild, client) {
  const state = getGuildStaffMvpState(guild.id);
  const window = computeSeasonWindow();
  const ranked = await getRankedStaffEntries(guild, client, 10);
  const winner = ranked[0] || null;
  const closedSeason = state.seasonNumber || window.seasonNumber || 1;
  const closedMonth = state.monthInSeason || window.monthInSeason || 1;

  // Swap @Best Staff reward role if configured
  if (state.bestStaffRoleId) {
    const role = guild.roles.cache.get(state.bestStaffRoleId)
      || await guild.roles.fetch(state.bestStaffRoleId).catch(() => null);
    if (role) {
      if (state.currentBestStaffUserId && state.currentBestStaffUserId !== winner?.userId) {
        const prev = guild.members.cache.get(state.currentBestStaffUserId)
          || await guild.members.fetch(state.currentBestStaffUserId).catch(() => null);
        if (prev && prev.roles.cache.has(role.id)) {
          await prev.roles.remove(role, "Periode Best Staff berakhir").catch(() => null);
        }
      }
      if (winner?.member && !winner.member.roles.cache.has(role.id)) {
        await winner.member.roles.add(role, `Pemenang Best Staff S${closedSeason} Month ${closedMonth}`).catch(() => null);
      }
    }
  }

  const announceChannelId = state.announceChannelId || state.boardChannelId;
  if (announceChannelId && winner) {
    const ch = guild.channels.cache.get(announceChannelId)
      || await guild.channels.fetch(announceChannelId).catch(() => null);
    if (ch && ch.type === ChannelType.GuildText) {
      const avgStars = winner.ratingsCount > 0
        ? `${(winner.ratingStarsSum / winner.ratingsCount).toFixed(1)}★ (${winner.ratingsCount} feedback)`
        : "0 feedback";

      const announceEmbed = new EmbedBuilder()
        .setColor("#fbbf24")
        .setAuthor({ name: "Murphy. | path of our own." })
        .setTitle(`👑 BEST STAFF OF THE MONTH — S${closedSeason} Month ${closedMonth}`)
        .setDescription([
          `Selamat kepada <@${winner.userId}> yang terpilih sebagai **Best Staff of The Month**!`,
          "",
          `🏆 **Total Skor:** **${winner.totalPoints.toLocaleString("id-ID")} PTS**`,
          `🎫 **Tiket:** ${winner.ticketsHandled} ditangani • **Rating:** ${avgStars}`,
          `🛡️ **Moderasi:** ${winner.modActions} aksi • **Kudos:** ${winner.kudosCount}`,
          `💬 **Aktivitas:** ${winner.chatMessages} chat • ${((winner.voiceMinutes || 0) / 60).toFixed(1)} jam VC`,
          "",
          "Terima kasih atas dedikasi dan kerja kerasnya menjaga Murphy! ✨"
        ].join("\n"))
        .setThumbnail(winner.avatarUrl)
        .setFooter({ text: "Murphy. | path of our own. • Staff Performance" })
        .setTimestamp();

      await ch.send({ content: `🎉 <@${winner.userId}>`, embeds: [announceEmbed] }).catch(() => null);
    }
  }

  updateGuildStaffMvpState(guild.id, (cur) => {
    const nextHof = Array.isArray(cur.hallOfFame) ? [...cur.hallOfFame] : [];
    if (winner) {
      nextHof.unshift({
        seasonNumber: closedSeason,
        monthInSeason: closedMonth,
        winnerUserId: winner.userId,
        totalPoints: winner.totalPoints,
        ticketsHandled: winner.ticketsHandled,
        closedAt: new Date().toISOString()
      });
    }
    return {
      ...cur,
      currentBestStaffUserId: winner ? winner.userId : cur.currentBestStaffUserId,
      periodKey: window.periodKey,
      seasonNumber: window.seasonNumber,
      monthInSeason: window.monthInSeason,
      entries: {},
      hallOfFame: nextHof.slice(0, 36)
    };
  }, true);

  await refreshStaffMvpBoardForGuild(guild, client).catch(() => null);

  return {
    winner,
    closedSeason,
    closedMonth
  };
}

function startStaffMvpScheduler(client) {
  if (client.staffMvpSchedulerStarted) {
    return;
  }
  client.staffMvpSchedulerStarted = true;

  // Voice tick every 5 minutes
  const voiceTimer = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      try {
        tickStaffMvpVoiceForGuild(guild, client);
      } catch (error) {
        console.error(`[StaffMVP] Voice tick error (${guild.id}):`, error);
      }
    }
  }, VOICE_TICK_MINUTES * 60 * 1000);
  if (typeof voiceTimer.unref === "function") voiceTimer.unref();

  // Board refresh & period rollover check every 60 minutes
  const runBoardAndRollover = async () => {
    const window = computeSeasonWindow();
    for (const guild of client.guilds.cache.values()) {
      try {
        const state = getGuildStaffMvpState(guild.id);
        if (state.periodKey && state.periodKey !== window.periodKey && !window.isPreSeason && !window.isOffSeason) {
          await finalizeStaffMvpPeriodForGuild(guild, client);
        } else if (state.boardChannelId) {
          await refreshStaffMvpBoardForGuild(guild, client);
        }
      } catch (error) {
        console.error(`[StaffMVP] Refresh/rollover error (${guild.id}):`, error);
      }
    }
  };

  const startupTimer = setTimeout(() => {
    runBoardAndRollover().catch(() => null);
  }, 12_000);
  if (typeof startupTimer.unref === "function") startupTimer.unref();

  const hourlyTimer = setInterval(() => {
    runBoardAndRollover().catch(() => null);
  }, 60 * 60 * 1000);
  if (typeof hourlyTimer.unref === "function") hourlyTimer.unref();
}

module.exports = {
  CHAT_DAILY_CAP,
  KUDOS_DAILY_CAP,
  KUDOS_STAFF_POINTS,
  MOD_ACTION_POINTS,
  MOD_DAILY_CAP,
  RATING_POINTS_PER_STAR,
  TICKET_ACTION_POINTS,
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
  startStaffMvpScheduler,
  trackStaffKudosReceived,
  trackStaffModerationAction,
  trackStaffMvpChatMessage,
  trackStaffTicketAction,
  trackStaffTicketRatingByName,
  updateGuildStaffMvpState
};
