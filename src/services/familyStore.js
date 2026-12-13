const fs = require("node:fs");
const path = require("node:path");

const dataDirectory = path.join(__dirname, "..", "..", "data");
const dataFile = path.join(dataDirectory, "family.json");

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
    cachedStore = { guilds: parsed.guilds || {} };
    return cachedStore;
  } catch (error) {
    console.error("[FamilyStore] Failed to read family.json:", error);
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
    console.error("[FamilyStore] Failed to write family.json:", error);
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
      console.error("[FamilyStore] Async write failed:", error);
    });
  }, 1000);

  if (typeof flushTimer.unref === "function") {
    flushTimer.unref();
  }
}

process.once("exit", () => flushStoreSync());

function makePairKey(userA, userB) {
  return [String(userA), String(userB)].sort().join(":");
}

function getGuildFamilyState(guildId) {
  const store = readStore();
  const raw = store.guilds[guildId] || {};
  return {
    marriages: Array.isArray(raw.marriages) ? raw.marriages : [],
    besties: Array.isArray(raw.besties) ? raw.besties : [],
    adoptions: Array.isArray(raw.adoptions) ? raw.adoptions : []
  };
}

function updateGuildFamilyState(guildId, updater, immediate = false) {
  const store = readStore();
  const current = getGuildFamilyState(guildId);
  const next = updater(current);
  store.guilds[guildId] = {
    marriages: Array.isArray(next.marriages) ? next.marriages : [],
    besties: Array.isArray(next.besties) ? next.besties : [],
    adoptions: Array.isArray(next.adoptions) ? next.adoptions : []
  };
  if (immediate) {
    flushStoreSync();
  } else {
    scheduleWriteStore();
  }
  return store.guilds[guildId];
}

// --- Marriages (Unlimited partners!) ---
function findMarriage(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  return getGuildFamilyState(guildId).marriages.find((m) => m.id === key) || null;
}

function listMarriagesForUser(guildId, userId) {
  return getGuildFamilyState(guildId).marriages
    .filter((m) => Array.isArray(m.userIds) && m.userIds.includes(userId))
    .sort((a, b) => new Date(a.marriedAt).getTime() - new Date(b.marriedAt).getTime());
}

function createMarriage(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  const existing = findMarriage(guildId, userA, userB);
  if (existing) return existing;

  const entry = {
    id: key,
    userIds: [String(userA), String(userB)].sort(),
    marriedAt: new Date().toISOString(),
    bio: ""
  };

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    marriages: [...cur.marriages, entry]
  }), true);

  return entry;
}

function removeMarriage(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  const existing = findMarriage(guildId, userA, userB);
  if (!existing) return null;

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    marriages: cur.marriages.filter((m) => m.id !== key)
  }), true);

  return existing;
}

function updateMarriageBio(guildId, userA, userB, bio) {
  const key = makePairKey(userA, userB);
  let updated = null;

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    marriages: cur.marriages.map((m) => {
      if (m.id !== key) return m;
      updated = { ...m, bio: String(bio || "").trim().slice(0, 140) };
      return updated;
    })
  }), true);

  return updated;
}

// --- Besties (Unlimited!) ---
function findBestie(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  return getGuildFamilyState(guildId).besties.find((b) => b.id === key) || null;
}

function listBestiesForUser(guildId, userId) {
  return getGuildFamilyState(guildId).besties
    .filter((b) => Array.isArray(b.userIds) && b.userIds.includes(userId))
    .sort((a, b) => new Date(a.sinceAt).getTime() - new Date(b.sinceAt).getTime());
}

function createBestie(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  const existing = findBestie(guildId, userA, userB);
  if (existing) return existing;

  const entry = {
    id: key,
    userIds: [String(userA), String(userB)].sort(),
    sinceAt: new Date().toISOString()
  };

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    besties: [...cur.besties, entry]
  }), true);

  return entry;
}

function removeBestie(guildId, userA, userB) {
  const key = makePairKey(userA, userB);
  const existing = findBestie(guildId, userA, userB);
  if (!existing) return null;

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    besties: cur.besties.filter((b) => b.id !== key)
  }), true);

  return existing;
}

// --- Adoptions (Parent -> Child, anti-cycle!) ---
function listParentsForUser(guildId, childId) {
  return getGuildFamilyState(guildId).adoptions
    .filter((a) => a.childId === childId)
    .sort((a, b) => new Date(a.adoptedAt).getTime() - new Date(b.adoptedAt).getTime());
}

function listChildrenForUser(guildId, parentId) {
  return getGuildFamilyState(guildId).adoptions
    .filter((a) => a.parentId === parentId)
    .sort((a, b) => new Date(a.adoptedAt).getTime() - new Date(b.adoptedAt).getTime());
}

function listSiblingsForUser(guildId, userId) {
  const state = getGuildFamilyState(guildId);
  const parentIds = new Set(state.adoptions.filter((a) => a.childId === userId).map((a) => a.parentId));
  if (!parentIds.size) return [];

  const siblingIds = new Set();
  for (const edge of state.adoptions) {
    if (parentIds.has(edge.parentId) && edge.childId !== userId) {
      siblingIds.add(edge.childId);
    }
  }
  return [...siblingIds];
}

function isAncestor(guildId, potentialAncestorId, userId) {
  if (potentialAncestorId === userId) return true;
  const state = getGuildFamilyState(guildId);
  const visited = new Set([userId]);
  const queue = [userId];

  while (queue.length) {
    const cur = queue.shift();
    for (const edge of state.adoptions) {
      if (edge.childId === cur) {
        if (edge.parentId === potentialAncestorId) {
          return true;
        }
        if (!visited.has(edge.parentId)) {
          visited.add(edge.parentId);
          queue.push(edge.parentId);
        }
      }
    }
  }
  return false;
}

function findAdoption(guildId, parentId, childId) {
  return getGuildFamilyState(guildId).adoptions.find(
    (a) => a.parentId === parentId && a.childId === childId
  ) || null;
}

function createAdoption(guildId, parentId, childId) {
  const existing = findAdoption(guildId, parentId, childId);
  if (existing) return existing;

  const entry = {
    id: `${parentId}->${childId}`,
    parentId: String(parentId),
    childId: String(childId),
    adoptedAt: new Date().toISOString()
  };

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    adoptions: [...cur.adoptions, entry]
  }), true);

  return entry;
}

function removeAdoption(guildId, parentId, childId) {
  const existing = findAdoption(guildId, parentId, childId);
  if (!existing) return null;

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    adoptions: cur.adoptions.filter((a) => !(a.parentId === parentId && a.childId === childId))
  }), true);

  return existing;
}

function removeAllParentsForChild(guildId, childId) {
  const existing = listParentsForUser(guildId, childId);
  if (!existing.length) return [];

  updateGuildFamilyState(guildId, (cur) => ({
    ...cur,
    adoptions: cur.adoptions.filter((a) => a.childId !== childId)
  }), true);

  return existing;
}

module.exports = {
  createAdoption,
  createBestie,
  createMarriage,
  findAdoption,
  findBestie,
  findMarriage,
  getGuildFamilyState,
  isAncestor,
  listBestiesForUser,
  listChildrenForUser,
  listMarriagesForUser,
  listParentsForUser,
  listSiblingsForUser,
  makePairKey,
  removeAdoption,
  removeAllParentsForChild,
  removeBestie,
  removeMarriage,
  updateMarriageBio
};
