const fs = require("node:fs");
const path = require("node:path");

const dataDirectory = path.join(__dirname, "..", "..", "data");
const dataFile = path.join(dataDirectory, "mvp.json");

let cachedStore = null;
let flushTimer = null;
let isDirty = false;

function createEmptyStore() {
  return {
    guilds: {}
  };
}

function createDefaultGuildMvp(guildId) {
  return {
    guildId,
    seasonNumber: 1,
    monthInSeason: 1,
    periodKey: "2026-12-07",
    seasonKey: "2026-12-07",
    seasonStartedAt: "2026-12-07T00:00:00+07:00",
    boardChannelId: "",
    boardMessageId: "",
    announceChannelId: "",
    mvpRoleId: "",
    grandMvpRoleId: "",
    currentMvpUserId: "",
    currentGrandMvpUserId: "",
    excludedRoleIds: [],
    excludedUserIds: [],
    entries: {},
    seasonEntries: {},
    hallOfFame: [],
    seasonHallOfFame: []
  };
}

function ensureStore() {
  if (!fs.existsSync(dataDirectory)) {
    fs.mkdirSync(dataDirectory, { recursive: true });
  }

  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, `${JSON.stringify(createEmptyStore(), null, 2)}\n`, "utf8");
  }
}

function readStore() {
  if (cachedStore) {
    return cachedStore;
  }

  ensureStore();

  try {
    const raw = fs.readFileSync(dataFile, "utf8");
    const parsed = JSON.parse(raw || "{}");
    cachedStore = {
      guilds: parsed.guilds || {}
    };
    return cachedStore;
  } catch (error) {
    console.error("Failed to read MVP store:", error);
    cachedStore = createEmptyStore();
    return cachedStore;
  }
}

function flushStoreSync() {
  if (!isDirty || !cachedStore) {
    return;
  }

  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  isDirty = false;
  try {
    ensureStore();
    fs.writeFileSync(dataFile, `${JSON.stringify(cachedStore, null, 2)}\n`, "utf8");
  } catch (error) {
    console.error("Failed to flush MVP store:", error);
  }
}

function scheduleWrite() {
  isDirty = true;
  if (flushTimer) {
    return;
  }

  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!isDirty || !cachedStore) {
      return;
    }

    isDirty = false;
    const payload = `${JSON.stringify(cachedStore, null, 2)}\n`;
    fs.promises.writeFile(dataFile, payload, "utf8").catch((error) => {
      console.error("Failed to write MVP store:", error);
      isDirty = true;
    });
  }, 2000);
}

process.once("beforeExit", flushStoreSync);
process.on("exit", flushStoreSync);

function getGuildMvpState(guildId) {
  const store = readStore();
  if (!store.guilds[guildId]) {
    store.guilds[guildId] = createDefaultGuildMvp(guildId);
  } else {
    store.guilds[guildId] = {
      ...createDefaultGuildMvp(guildId),
      ...store.guilds[guildId],
      excludedRoleIds: Array.isArray(store.guilds[guildId].excludedRoleIds)
        ? store.guilds[guildId].excludedRoleIds
        : [],
      excludedUserIds: Array.isArray(store.guilds[guildId].excludedUserIds)
        ? store.guilds[guildId].excludedUserIds
        : [],
      entries: store.guilds[guildId].entries || {},
      seasonEntries: store.guilds[guildId].seasonEntries || {},
      hallOfFame: Array.isArray(store.guilds[guildId].hallOfFame)
        ? store.guilds[guildId].hallOfFame
        : [],
      seasonHallOfFame: Array.isArray(store.guilds[guildId].seasonHallOfFame)
        ? store.guilds[guildId].seasonHallOfFame
        : []
    };
  }

  return store.guilds[guildId];
}

function updateGuildMvpState(guildId, updater) {
  const current = getGuildMvpState(guildId);
  const next = updater(current) || current;
  const store = readStore();
  store.guilds[guildId] = next;
  scheduleWrite();
  return next;
}

function getMvpEntry(guildId, userId) {
  const state = getGuildMvpState(guildId);
  return state.entries[userId] || null;
}

function updateMvpEntry(guildId, userId, updater) {
  const state = getGuildMvpState(guildId);
  const current = state.entries[userId] || {
    userId,
    chatPoints: 0,
    chatMessages: 0,
    voicePoints: 0,
    voiceMinutes: 0,
    streakPoints: 0,
    streakDays: 0,
    bonusPoints: 0,
    dailyDate: "",
    dailyChatPoints: 0,
    dailyVoicePoints: 0,
    lastChatAt: 0,
    lastStreakDate: "",
    bonusHistory: [],
    updatedAt: new Date().toISOString()
  };

  const next = updater(current) || current;
  state.entries[userId] = {
    ...current,
    ...next,
    userId,
    updatedAt: new Date().toISOString()
  };
  scheduleWrite();
  return state.entries[userId];
}

function listMvpEntries(guildId) {
  const state = getGuildMvpState(guildId);
  return Object.values(state.entries || {});
}

function getSeasonMvpEntry(guildId, userId) {
  const state = getGuildMvpState(guildId);
  return state.seasonEntries[userId] || null;
}

function updateSeasonMvpEntry(guildId, userId, updater) {
  const state = getGuildMvpState(guildId);
  const current = state.seasonEntries[userId] || {
    userId,
    chatPoints: 0,
    chatMessages: 0,
    voicePoints: 0,
    voiceMinutes: 0,
    streakPoints: 0,
    streakDays: 0,
    bonusPoints: 0,
    updatedAt: new Date().toISOString()
  };

  const next = updater(current) || current;
  state.seasonEntries[userId] = {
    ...current,
    ...next,
    userId,
    updatedAt: new Date().toISOString()
  };
  scheduleWrite();
  return state.seasonEntries[userId];
}

function listSeasonMvpEntries(guildId) {
  const state = getGuildMvpState(guildId);
  return Object.values(state.seasonEntries || {});
}

module.exports = {
  createDefaultGuildMvp,
  flushStoreSync,
  getGuildMvpState,
  getMvpEntry,
  getSeasonMvpEntry,
  listMvpEntries,
  listSeasonMvpEntries,
  updateGuildMvpState,
  updateMvpEntry,
  updateSeasonMvpEntry
};

