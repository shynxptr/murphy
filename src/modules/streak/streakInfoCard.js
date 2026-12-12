const fs = require("node:fs");
const path = require("node:path");
const { AttachmentBuilder } = require("discord.js");
const { Canvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");

const BG_PATH = path.join(__dirname, "..", "..", "..", "assets", "mvp-bg.jpg");
const ASSETS_DIR = path.join(__dirname, "..", "..", "..", "assets", "streak-emojis");

const segoeRegular = fs.existsSync("C:\\Windows\\Fonts\\segoeui.ttf")
  ? GlobalFonts.registerFromPath("C:\\Windows\\Fonts\\segoeui.ttf", "Segoe UI")
  : false;
const segoeBold = fs.existsSync("C:\\Windows\\Fonts\\segoeuib.ttf")
  ? GlobalFonts.registerFromPath("C:\\Windows\\Fonts\\segoeuib.ttf", "Segoe UI Bold")
  : false;
const segoeSemibold = fs.existsSync("C:\\Windows\\Fonts\\seguisb.ttf")
  ? GlobalFonts.registerFromPath("C:\\Windows\\Fonts\\seguisb.ttf", "Segoe UI Semibold")
  : false;

const FONT_REGULAR = segoeRegular ? '"Segoe UI", "DejaVu Sans", sans-serif' : '"DejaVu Sans", sans-serif';
const FONT_SEMIBOLD = segoeSemibold
  ? '"Segoe UI Semibold", "Segoe UI Bold", "DejaVu Sans", sans-serif'
  : (segoeBold ? '"Segoe UI Bold", "DejaVu Sans", sans-serif' : '"DejaVu Sans", sans-serif');
const FONT_BOLD = segoeBold ? '"Segoe UI Bold", "DejaVu Sans", sans-serif' : '"DejaVu Sans", sans-serif';

let cachedBg = null;
let bgLoaded = false;

async function getBackgroundImage() {
  if (bgLoaded) return cachedBg;
  bgLoaded = true;
  if (fs.existsSync(BG_PATH)) {
    try {
      cachedBg = await loadImage(BG_PATH);
    } catch (err) {
      console.error("[StreakInfo Card] Failed to load mvp-bg.jpg:", err);
    }
  }
  return cachedBg;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx, value, maxWidth, fallback = "-") {
  const text = String(value || fallback);
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function drawSparkle(ctx, x, y, r, alpha = 0.85) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

async function loadAvatarImage(user) {
  if (!user || typeof user.displayAvatarURL !== "function") return null;
  const url = user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function loadTierFlameImage(assetFile) {
  if (!assetFile) return null;
  return loadImage(path.join(ASSETS_DIR, assetFile)).catch(() => null);
}

const AVATAR_GRADIENTS = [
  ["#38bdf8", "#6366f1"],
  ["#f472b6", "#a855f7"],
  ["#2dd4bf", "#0ea5e9"],
  ["#fb7185", "#f97316"],
  ["#34d399", "#059669"]
];

function drawCircularAvatar(ctx, cx, cy, r, image, name, idx, ringColor, ringW = 3) {
  ctx.save();
  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, r + ringW * 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = ringW;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (image) {
    ctx.drawImage(image, cx - r, cy - r, r * 2, r * 2);
  } else {
    const colors = AVATAR_GRADIENTS[idx % AVATAR_GRADIENTS.length];
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const letter = String(name || "M").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "M";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(r * 0.8)}px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + 1);
  }
  ctx.restore();
}

async function createStreakInfoCard({ targetMember, entries = [], page = 1, totalPages = 1, totalPartners = 0 }) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const topStreak = entries.length ? Math.max(...entries.map((entry) => entry.currentStreak || 0)) : 0;
  const allFlameAssets = [...new Set(entries.map((entry) => entry.tier?.assetFile).filter(Boolean))];

  const [bg, targetAvatar, ...loadedAssets] = await Promise.all([
    getBackgroundImage(),
    loadAvatarImage(targetMember?.user).catch(() => null),
    ...allFlameAssets.map((f) => loadTierFlameImage(f)),
    ...entries.map((entry) => loadAvatarImage(entry.partnerUser).catch(() => null))
  ]);

  const flameMap = new Map();
  allFlameAssets.forEach((f, idx) => flameMap.set(f, loadedAssets[idx]));

  const partnerAvatarMap = new Map();
  entries.forEach((entry, idx) => {
    if (entry.partnerUser?.id) {
      partnerAvatarMap.set(entry.partnerUser.id, loadedAssets[allFlameAssets.length + idx]);
    }
  });

  // 1. Sky Background
  if (bg) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const drawW = bg.width * scale;
    const drawH = bg.height * scale;
    ctx.drawImage(bg, (W - drawW) / 2, (H - drawH) * 0.62, drawW, drawH);
  } else {
    const fallbackBg = ctx.createLinearGradient(0, 0, W, H);
    fallbackBg.addColorStop(0, "#1d4ed8");
    fallbackBg.addColorStop(1, "#60a5fa");
    ctx.fillStyle = fallbackBg;
    ctx.fillRect(0, 0, W, H);
  }

  const atmos = ctx.createLinearGradient(0, 0, W, H);
  atmos.addColorStop(0.0, "rgba(10, 44, 96, 0.30)");
  atmos.addColorStop(0.5, "rgba(14, 58, 122, 0.14)");
  atmos.addColorStop(1.0, "rgba(10, 32, 74, 0.34)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 2. Header
  drawSparkle(ctx, 50, 56, 8, 0.85);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText("Murphy. | path of our own.   •   Bond & Streak Tracker", 68, 56);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("MURPHY STREAK INFO", 46, 96);
  ctx.restore();

  // Top-right Page Pill
  const pPillW = 240;
  const pPillH = 48;
  const pPillX = W - 46 - pPillW;
  const pPillY = 52;
  drawRoundedRect(ctx, pPillX, pPillY, pPillW, pPillH, 15);
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 16px ${FONT_BOLD}`;
  ctx.fillText(`HALAMAN ${page} / ${totalPages}`, pPillX + pPillW / 2, pPillY + pPillH / 2 + 1);

  // 3. LEFT COLUMN: Member Profile Card (x=46, w=380, y=132, h=544)
  const leftX = 46;
  const leftW = 380;
  const topY = 132;
  const leftH = 544;

  ctx.save();
  drawRoundedRect(ctx, leftX, topY, leftW, leftH, 24);
  const profGrad = ctx.createLinearGradient(leftX, topY, leftX, topY + leftH);
  profGrad.addColorStop(0, "rgba(15, 38, 82, 0.68)");
  profGrad.addColorStop(1, "rgba(10, 24, 56, 0.78)");
  ctx.fillStyle = profGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  const pCx = leftX + leftW / 2;
  const displayName = targetMember?.displayName || targetMember?.user?.username || "Member";
  const username = targetMember?.user?.username || "user";
  drawCircularAvatar(ctx, pCx, topY + 110, 66, targetAvatar, displayName, 0, "#38bdf8", 4);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 26px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, displayName, leftW - 44), pCx, topY + 214);

  ctx.fillStyle = "rgba(203, 224, 255, 0.82)";
  ctx.font = `400 16px ${FONT_REGULAR}`;
  ctx.fillText(fitText(ctx, `@${username}`, leftW - 44), pCx, topY + 244);

  // 2 Stat Cards stacked inside profile panel
  const stats = [
    { label: "TOTAL PARTNER AKTIF", value: `${totalPartners} Partner`, accent: "#38bdf8" },
    { label: "TOP STREAK SAAT INI", value: `${topStreak} Hari`, accent: "#fde047" }
  ];

  stats.forEach((st, idx) => {
    const sy = topY + 286 + idx * 102;
    drawRoundedRect(ctx, leftX + 26, sy, leftW - 52, 84, 16);
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(219, 234, 254, 0.78)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText(st.label, pCx, sy + 27);

    ctx.fillStyle = st.accent;
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(st.value, pCx, sy + 57);
  });

  ctx.fillStyle = "rgba(219, 234, 254, 0.72)";
  ctx.font = `400 13px ${FONT_REGULAR}`;
  ctx.fillText("Ketik fstreak @partner tiap hari", pCx, topY + leftH - 26);

  // 4. RIGHT COLUMN: Partner List (up to 7 rows)
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;

  if (!entries.length) {
    drawRoundedRect(ctx, rightX, topY, rightW, leftH, 24);
    ctx.fillStyle = "rgba(12, 32, 68, 0.56)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 26px ${FONT_BOLD}`;
    ctx.fillText("Belum Ada Partner Streak", rightX + rightW / 2, topY + leftH / 2 - 18);
    ctx.fillStyle = "rgba(219, 234, 254, 0.85)";
    ctx.font = `400 16px ${FONT_REGULAR}`;
    ctx.fillText("Mention temanmu dengan fstreak @user untuk memulai!", rightX + rightW / 2, topY + leftH / 2 + 22);
  } else {
    const visible = entries.slice(0, 7);
    const rowH = 68;
    const rowGap = 11.3;

    visible.forEach((entry, idx) => {
      const rowY = topY + idx * (rowH + rowGap);
      const isTop = entry.rank <= 3;

      drawRoundedRect(ctx, rightX, rowY, rightW, rowH, 16);
      ctx.fillStyle = isTop ? "rgba(15, 38, 82, 0.66)" : "rgba(12, 32, 68, 0.54)";
      ctx.fill();
      ctx.strokeStyle = entry.rank === 1
        ? "rgba(251, 191, 36, 0.72)"
        : "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = entry.rank === 1 ? 1.6 : 1.1;
      ctx.stroke();

      // Rank badge
      const rBoxX = rightX + 14;
      const rBoxY = rowY + (rowH - 38) / 2;
      drawRoundedRect(ctx, rBoxX, rBoxY, 48, 38, 11);
      ctx.fillStyle = entry.rank === 1 ? "rgba(251, 191, 36, 0.25)" : "rgba(255, 255, 255, 0.16)";
      ctx.fill();
      ctx.fillStyle = entry.rank === 1 ? "#fde047" : "#ffffff";
      ctx.font = `bold 18px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${entry.rank}`, rBoxX + 24, rBoxY + 19);

      // Partner avatar
      const avX = rBoxX + 78;
      const avY = rowY + rowH / 2;
      const pName = entry.partnerName || entry.partnerUser?.username || "Partner";
      drawCircularAvatar(ctx, avX, avY, 22, partnerAvatarMap.get(entry.partnerUser?.id), pName, idx, "rgba(255, 255, 255, 0.65)", 2.2);

      // Status pill far right
      const stW = 132;
      const stH = 34;
      const stX = rightX + rightW - stW - 14;
      const stY = rowY + (rowH - stH) / 2;
      drawRoundedRect(ctx, stX, stY, stW, stH, 11);
      ctx.fillStyle = entry.completedToday ? "rgba(34, 197, 94, 0.24)" : "rgba(239, 68, 68, 0.22)";
      ctx.fill();
      ctx.strokeStyle = entry.completedToday ? "rgba(134, 239, 172, 0.48)" : "rgba(252, 165, 165, 0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = entry.completedToday ? "#bbf7d0" : "#fecaca";
      ctx.font = `bold 13.5px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(entry.completedToday ? "Nyala Hari Ini" : "Belum Nyala", stX + stW / 2, stY + stH / 2 + 1);

      // Flame + Streak count pill left of status
      const flW = 118;
      const flX = stX - flW - 12;
      drawRoundedRect(ctx, flX, stY, flW, stH, 11);
      ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
      ctx.fill();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.42)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const flame = flameMap.get(entry.tier?.assetFile);
      if (flame) {
        ctx.drawImage(flame, flX + 10, stY + 5, 24, 24);
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 16.5px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(`${entry.currentStreak || 0}d`, flX + flW / 2 + (flame ? 12 : 0), stY + stH / 2 + 1);

      // Name & Best streak
      const txtX = avX + 34;
      const maxNameW = Math.max(140, flX - txtX - 16);
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 19px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, pName, maxNameW), txtX, rowY + 24);

      ctx.fillStyle = "rgba(219, 234, 254, 0.85)";
      ctx.font = `400 13.5px ${FONT_REGULAR}`;
      ctx.fillText(
        fitText(ctx, `@${entry.partnerHandle || entry.partnerUser?.username || "-"}   •   Best ${entry.bestStreak || 0} hari`, maxNameW),
        txtX,
        rowY + 47
      );
    });
  }

  // Footer
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`Total ${totalPartners} partner aktif  •  Gunakan finfostreak [@user] [halaman]`, 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy Bond Tracker  •  Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-infostreak.jpg"
  });
}

module.exports = {
  createStreakInfoCard
};
