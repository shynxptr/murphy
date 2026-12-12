const fs = require("node:fs");
const path = require("node:path");

const dataDirectory = path.join(__dirname, "..", "..", "data");
const dataFile = path.join(dataDirectory, "kudos.json");

let cachedStore = null;
let flushTimer = null;
let isDirty = false;

function createEmptyStore() {
  return { guilds: {} };
}

function createDefaultGuildKudos(guildId) {
  return {
    guildId,
    wallChannelId: "",
    mvpPointsPerKudos: 5,
    received: {},
    sentLog: [],
    dailyReceiverMvpPoints: {}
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
  if (cachedStore) return cachedStore;
  ensureStore();
  try {
    const raw = fs.readFileSync(dataFile, "utf8");
    const parsed = JSON.parse(raw || "{}");
    cachedStore = { guilds: parsed.guilds || {} };
    return cachedStore;
  } catch (error) {
    console.error("Failed to read kudos store:", error);
    cachedStore = createEmptyStore();
    return cachedStore;
  }
}

function flushStoreSync() {
  if (!isDirty || !cachedStore) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  isDirty = false;
  try {
    ensureStore();
    fs.writeFileSync(dataFile, `${JSON.stringify(cachedStore, null, 2)}\n`, "utf8");
  } catch (error) {
    console.error("Failed to flush kudos store:", error);
  }
}

function scheduleWrite() {
  isDirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!isDirty || !cachedStore) return;
    isDirty = false;
    const payload = `${JSON.stringify(cachedStore, null, 2)}\n`;
    fs.promises.writeFile(dataFile, payload, "utf8").catch((error) => {
      console.error("Failed to write kudos store:", error);
      isDirty = true;
    });
  }, 2000);
}

process.once("beforeExit", flushStoreSync);
process.on("exit", flushStoreSync);

function getGuildKudosState(guildId) {
  const store = readStore();
  if (!store.guilds[guildId]) {
    store.guilds[guildId] = createDefaultGuildKudos(guildId);
  } else {
    store.guilds[guildId] = {
      ...createDefaultGuildKudos(guildId),
      ...store.guilds[guildId],
      received: store.guilds[guildId].received || {},
      sentLog: Array.isArray(store.guilds[guildId].sentLog) ? store.guilds[guildId].sentLog : [],
      dailyReceiverMvpPoints: store.guilds[guildId].dailyReceiverMvpPoints || {}
    };
  }
  return store.guilds[guildId];
}

function updateGuildKudosState(guildId, updater) {
  const current = getGuildKudosState(guildId);
  const next = updater(current) || current;
  const store = readStore();
  store.guilds[guildId] = next;
  scheduleWrite();
  return next;
}

function getKudosUserSummary(guildId, userId) {
  const state = getGuildKudosState(guildId);
  const receivedEntry = state.received[userId] || { userId, count: 0, recent: [] };
  const sentCount = state.sentLog.filter((item) => item.fromUserId === userId).length;
  return {
    userId,
    receivedCount: receivedEntry.count || 0,
    sentCount,
    recent: Array.isArray(receivedEntry.recent) ? receivedEntry.recent : []
  };
}

function listTopKudosReceivers(guildId, limit = 10) {
  const state = getGuildKudosState(guildId);
  return Object.values(state.received || {})
    .filter((entry) => (entry.count || 0) > 0)
    .sort((a, b) => (b.count || 0) - (a.count || 0))
    .slice(0, limit);
}

module.exports = {
  getGuildKudosState,
  getKudosUserSummary,
  listTopKudosReceivers,
  updateGuildKudosState
};
