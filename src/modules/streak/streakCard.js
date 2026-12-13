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
      console.error("[StreakCard] Failed to load mvp-bg.jpg:", err);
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

function fitText(ctx, text, maxWidth) {
  const str = String(text || "-");
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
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

function drawAvatarCircle(ctx, avatar, cx, cy, r, fallbackName, colors) {
  ctx.save();
  ctx.shadowColor = "rgba(186, 230, 253, 0.75)";
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (avatar) {
    ctx.drawImage(avatar, cx - r, cy - r, r * 2, r * 2);
  } else {
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const letter = String(fallbackName || "M").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "M";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(r * 0.8)}px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + 2);
  }
  ctx.restore();
}

async function createStreakNotificationCard({ leftUser, rightUser, streakCount, tier }) {
  const W = 920;
  const H = 380;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, leftAvatar, rightAvatar, flameImage] = await Promise.all([
    getBackgroundImage(),
    loadAvatarImage(leftUser).catch(() => null),
    loadAvatarImage(rightUser).catch(() => null),
    loadTierFlameImage(tier?.assetFile)
  ]);

  // 1. Sky Background
  if (bg) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const drawW = bg.width * scale;
    const drawH = bg.height * scale;
    ctx.drawImage(bg, (W - drawW) / 2, (H - drawH) * 0.65, drawW, drawH);
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#1d4ed8");
    grad.addColorStop(1, "#60a5fa");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  const atmos = ctx.createLinearGradient(0, 0, W, H);
  atmos.addColorStop(0, "rgba(10, 40, 88, 0.28)");
  atmos.addColorStop(0.5, "rgba(14, 56, 118, 0.14)");
  atmos.addColorStop(1, "rgba(10, 28, 66, 0.36)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  drawSparkle(ctx, 88, 56, 8, 0.8);
  drawSparkle(ctx, W - 88, 62, 9, 0.85);
  drawSparkle(ctx, W - 140, H - 56, 6, 0.65);

  // Frosted Sapphire Glass Card
  ctx.save();
  drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 28);
  const cardGrad = ctx.createLinearGradient(28, 28, W - 28, H - 28);
  cardGrad.addColorStop(0, "rgba(14, 34, 74, 0.56)");
  cardGrad.addColorStop(1, "rgba(10, 24, 54, 0.68)");
  ctx.fillStyle = cardGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Top Pill Badge (lebar otomatis mengikuti panjang teks supaya tidak keluar bingkai di Linux/Windows)
  const pillText = "Murphy. | path of our own.  •  DAILY STREAK";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  const pillW = Math.min(W - 120, Math.max(360, Math.ceil(ctx.measureText(pillText).width) + 56));
  const pillX = (W - pillW) / 2;
  drawRoundedRect(ctx, pillX, 46, pillW, 32, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.38)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.fillText(pillText, W / 2, 62);

  // Connecting luminous bridge behind avatars & flame
  const bridgeGrad = ctx.createLinearGradient(190, 185, W - 190, 185);
  bridgeGrad.addColorStop(0, "rgba(186, 230, 253, 0.10)");
  bridgeGrad.addColorStop(0.5, "rgba(251, 191, 36, 0.65)");
  bridgeGrad.addColorStop(1, "rgba(186, 230, 253, 0.10)");
  ctx.strokeStyle = bridgeGrad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(230, 182);
  ctx.lineTo(W - 230, 182);
  ctx.stroke();

  // Avatars
  const leftName = leftUser.globalName || leftUser.username || "User";
  const rightName = rightUser.globalName || rightUser.username || "User";
  drawAvatarCircle(ctx, leftAvatar, 175, 182, 62, leftName, ["#38bdf8", "#6366f1"]);
  drawAvatarCircle(ctx, rightAvatar, W - 175, 182, 62, rightName, ["#f472b6", "#a855f7"]);

  // Names below avatars
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 21px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, leftName, 210), 175, 274);
  ctx.fillText(fitText(ctx, rightName, 210), W - 175, 274);

  ctx.fillStyle = "rgba(203, 224, 255, 0.80)";
  ctx.font = `400 14px ${FONT_REGULAR}`;
  ctx.fillText(fitText(ctx, `@${leftUser.username || ""}`, 200), 175, 298);
  ctx.fillText(fitText(ctx, `@${rightUser.username || ""}`, 200), W - 175, 298);

  // Center Flame + Streak Counter
  if (flameImage) {
    ctx.save();
    ctx.shadowColor = "rgba(251, 191, 36, 0.50)";
    ctx.shadowBlur = 24;
    ctx.drawImage(flameImage, W / 2 - 58, 96, 116, 116);
    ctx.restore();
  }

  // Score Pill (lebar otomatis mengikuti panjang angka hari)
  const countText = `${streakCount} HARI`;
  ctx.font = `bold 32px ${FONT_BOLD}`;
  const countPillW = Math.min(340, Math.max(210, Math.ceil(ctx.measureText(countText).width) + 60));
  const countPillX = (W - countPillW) / 2;
  drawRoundedRect(ctx, countPillX, 226, countPillW, 56, 16);
  ctx.fillStyle = "rgba(251, 191, 36, 0.20)";
  ctx.fill();
  ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#fde047";
  ctx.fillText(countText, W / 2, 255);

  // Tier subtitle
  const tierLabel = tier?.label || tier?.name || (tier?.key ? tier.key.toUpperCase() : "STREAK");
  ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(`Tier: ${tierLabel}  •  Terus jaga apinya!`, W / 2, 310);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: `streak-${tier?.key || "fire"}.jpg`
  });
}

module.exports = {
  createStreakNotificationCard
};
