const fs = require("node:fs");
const path = require("node:path");
const { writeJsonAtomicSync } = require("../src/utils/atomicJson");

const dataDir = path.join(__dirname, "..", "data");
const lbPath = path.join(dataDir, "leaderboards.json");
const mvpPath = path.join(dataDir, "mvp.json");
const staffMvpPath = path.join(dataDir, "staff-mvp.json");

function safeReadJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8") || "{}");
  } catch (err) {
    console.error(`Gagal baca ${path.basename(filePath)}:`, err.message);
    return null;
  }
}

const lb = safeReadJson(lbPath);
if (!lb) {
  console.error("data/leaderboards.json tidak ditemukan atau corrupt.");
  process.exit(1);
}

// Backup dulu sebelum restore
const backupPath = path.join(dataDir, `leaderboards.before-restore-${Date.now()}.json`);
fs.copyFileSync(lbPath, backupPath);
console.log("Backup dibuat:", path.basename(backupPath));

lb.chat = lb.chat || {};
lb.voiceTotals = lb.voiceTotals || {};

let voiceRestored = 0;
let chatRestored = 0;

function mergeEntries(guildId, entriesObj) {
  if (!entriesObj || typeof entriesObj !== "object") return;
  const nowIso = new Date().toISOString();

  for (const [userId, entry] of Object.entries(entriesObj)) {
    const key = `${guildId}:${userId}`;
    const mvpVoiceMs = Math.max(0, Math.round((Number(entry?.voiceMinutes) || 0) * 60000));
    const mvpChat = Math.max(0, Math.round(Number(entry?.chatMessages) || 0));

    if (mvpVoiceMs > 0) {
      const prevMs = Number(lb.voiceTotals[key]?.totalMs || 0);
      if (mvpVoiceMs > prevMs) {
        lb.voiceTotals[key] = {
          guildId,
          userId,
          totalMs: mvpVoiceMs,
          updatedAt: nowIso
        };
        voiceRestored += 1;
      }
    }

    if (mvpChat > 0) {
      const prevChat = Number(lb.chat[key]?.totalMessages || 0);
      if (mvpChat > prevChat) {
        lb.chat[key] = {
          guildId,
          userId,
          totalMessages: mvpChat,
          updatedAt: nowIso
        };
        chatRestored += 1;
      }
    }
  }
}

const mvp = safeReadJson(mvpPath);
if (mvp?.guilds) {
  for (const [guildId, guildState] of Object.entries(mvp.guilds)) {
    mergeEntries(guildId, guildState.entries);
    mergeEntries(guildId, guildState.seasonEntries);
  }
}

const staffMvp = safeReadJson(staffMvpPath);
if (staffMvp?.guilds) {
  for (const [guildId, guildState] of Object.entries(staffMvp.guilds)) {
    mergeEntries(guildId, guildState.entries);
  }
}

writeJsonAtomicSync(lbPath, lb);

const top5 = Object.values(lb.voiceTotals)
  .sort((a, b) => (b.totalMs || 0) - (a.totalMs || 0))
  .slice(0, 5)
  .map((e) => ({ user: e.userId, jam: (e.totalMs / 3600000).toFixed(1) }));

console.log(`Restore selesai! Voice dipulihkan: ${voiceRestored} user, Chat dipulihkan: ${chatRestored} user.`);
console.log("Top 5 Voice sekarang:", top5);
