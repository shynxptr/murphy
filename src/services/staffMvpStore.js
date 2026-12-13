const fs = require("node:fs");
const path = require("node:path");

const dataDirectory = path.join(__dirname, "..", "..", "data");
const dataFile = path.join(dataDirectory, "staff-mvp.json");

let cachedStore = null;
let flushTimer = null;

function ensureStore() {
  if (!fs.existsSync(dataDirectory)) {
    fs.mkdirSync(dataDirectory, { recursive: true });
  }

  if (!fs.existsSync(dataFile)) {
    fs.writeFileSync(dataFile, `${JSON.stringify({ guilds: {} }, null, 2)}\n`, "utf8");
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
    console.error("[StaffMVPStore] Failed to read staff-mvp.json:", error);
    cachedStore = { guilds: {} };
    return cachedStore;
  }
}

function flushStoreSync() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!cachedStore) return;
  try {
    ensureStore();
    fs.writeFileSync(dataFile, `${JSON.stringify(cachedStore, null, 2)}\n`, "utf8");
  } catch (error) {
    console.error("[StaffMVPStore] Failed to write staff-mvp.json:", error);
  }
}

function scheduleWriteStore() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!cachedStore) return;
    ensureStore();
    const payload = `${JSON.stringify(cachedStore, null, 2)}\n`;
    fs.promises.writeFile(dataFile, payload, "utf8").catch((error) => {
      console.error("[StaffMVPStore] Async write failed:", error);
    });
  }, 1500);

  if (typeof flushTimer.unref === "function") {
    flushTimer.unref();
  }
}

process.once("exit", () => flushStoreSync());

function defaultGuildState() {
  return {
    boardChannelId: "",
    boardMessageId: "",
    announceChannelId: "",
    bestStaffRoleId: "",
    staffRoleIds: [],
    excludedUserIds: [],
    currentBestStaffUserId: "",
    periodKey: "",
    seasonNumber: 1,
    monthInSeason: 1,
    entries: {},
    hallOfFame: []
  };
}

function defaultStaffEntry(userId) {
  return {
    userId,
    chatPoints: 0,
    chatMessages: 0,
    voicePoints: 0,
    voiceMinutes: 0,
    ticketPoints: 0,
    ticketsHandled: 0,
    ratingPoints: 0,
    ratingsCount: 0,
    ratingStarsSum: 0,
    modPoints: 0,
    modActions: 0,
    kudosPoints: 0,
    kudosCount: 0,
    bonusPoints: 0,
    bonusLogs: [],
    dailyDate: "",
    dailyChatPoints: 0,
    dailyVoicePoints: 0,
    dailyModPoints: 0,
    dailyKudosPoints: 0,
    lastChatAt: 0,
    updatedAt: ""
  };
}

function getGuildStaffMvpState(guildId) {
  const store = readStore();
  const raw = store.guilds[guildId] || {};
  return {
    ...defaultGuildState(),
    ...raw,
    staffRoleIds: Array.isArray(raw.staffRoleIds) ? raw.staffRoleIds : [],
    excludedUserIds: Array.isArray(raw.excludedUserIds) ? raw.excludedUserIds : [],
    entries: raw.entries || {},
    hallOfFame: Array.isArray(raw.hallOfFame) ? raw.hallOfFame : []
  };
}

function updateGuildStaffMvpState(guildId, updater, immediate = false) {
  const store = readStore();
  const current = getGuildStaffMvpState(guildId);
  const next = updater(current);
  store.guilds[guildId] = {
    ...defaultGuildState(),
    ...next
  };
  if (immediate) {
    flushStoreSync();
  } else {
    scheduleWriteStore();
  }
  return store.guilds[guildId];
}

function getStaffMvpEntry(guildId, userId) {
  const state = getGuildStaffMvpState(guildId);
  return state.entries[userId] || null;
}

function updateStaffMvpEntry(guildId, userId, updater, immediate = false) {
  let result = null;
  updateGuildStaffMvpState(guildId, (state) => {
    const current = {
      ...defaultStaffEntry(userId),
      ...(state.entries[userId] || {})
    };
    result = updater(current);
    return {
      ...state,
      entries: {
        ...state.entries,
        [userId]: result
      }
    };
  }, immediate);
  return result;
}

function listStaffMvpEntries(guildId) {
  const state = getGuildStaffMvpState(guildId);
  return Object.values(state.entries || {});
}

module.exports = {
  defaultStaffEntry,
  flushStoreSync,
  getGuildStaffMvpState,
  getStaffMvpEntry,
  listStaffMvpEntries,
  updateGuildStaffMvpState,
  updateStaffMvpEntry
};
