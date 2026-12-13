const fs = require("node:fs");
const path = require("node:path");

function readJsonWithBackup(filePath, fallbackFactory) {
  const backupPath = `${filePath}.bak`;

  const tryRead = (p) => {
    if (!fs.existsSync(p)) return null;
    const raw = fs.readFileSync(p, "utf8");
    if (!raw || !raw.trim()) return null;
    return JSON.parse(raw);
  };

  try {
    const data = tryRead(filePath);
    if (data !== null) {
      return data;
    }
  } catch (err) {
    console.error(`[AtomicJSON] Failed to parse ${path.basename(filePath)}, trying .bak:`, err.message);
  }

  try {
    const recovered = tryRead(backupPath);
    if (recovered !== null) {
      console.warn(`[AtomicJSON] Recovered ${path.basename(filePath)} from .bak!`);
      writeJsonAtomicSync(filePath, recovered);
      return recovered;
    }
  } catch (bakErr) {
    console.error(`[AtomicJSON] Backup recovery failed for ${path.basename(filePath)}:`, bakErr.message);
  }

  return fallbackFactory();
}

function writeJsonAtomicSync(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  const backupPath = `${filePath}.bak`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;

  fs.writeFileSync(tmpPath, payload, "utf8");
  if (fs.existsSync(filePath)) {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 20) {
        fs.copyFileSync(filePath, backupPath);
      }
    } catch {
      // Ignore backup copy failure
    }
  }
  fs.renameSync(tmpPath, filePath);
}

async function writeJsonAtomicAsync(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  const backupPath = `${filePath}.bak`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;

  await fs.promises.writeFile(tmpPath, payload, "utf8");
  if (fs.existsSync(filePath)) {
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size > 20) {
        await fs.promises.copyFile(filePath, backupPath);
      }
    } catch {
      // Ignore backup copy failure
    }
  }
  await fs.promises.rename(tmpPath, filePath);
}

module.exports = {
  readJsonWithBackup,
  writeJsonAtomicAsync,
  writeJsonAtomicSync
};
