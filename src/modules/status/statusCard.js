const fs = require("node:fs");
const path = require("node:path");
const { AttachmentBuilder } = require("discord.js");
const { Canvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");

const BG_PATH = path.join(__dirname, "..", "..", "..", "assets", "mvp-bg.jpg");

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
      console.error("[StatusCard] Failed to load mvp-bg.jpg:", err);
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

async function loadAvatarImage(member) {
  if (!member?.user || typeof member.user.displayAvatarURL !== "function") return null;
  const avatarUrl = member.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(avatarUrl, { signal: controller.signal });
    if (!res.ok) return null;
    return await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function formatDuration(totalMs) {
  const ms = Math.max(0, totalMs || 0);
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

function drawCircularAvatar(ctx, cx, cy, r, image, fallbackName) {
  ctx.save();
  ctx.shadowColor = "rgba(56, 189, 248, 0.70)";
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (image) {
    ctx.drawImage(image, cx - r, cy - r, r * 2, r * 2);
  } else {
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, "#38bdf8");
    grad.addColorStop(1, "#6366f1");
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

function drawStatSection(ctx, x, y, w, h, title, rankLabel, chips, listTitle, listItems, emptyLabel) {
  drawRoundedRect(ctx, x, y, w, h, 22);
  ctx.fillStyle = "rgba(12, 32, 68, 0.58)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.30)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Section header
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 21px ${FONT_BOLD}`;
  ctx.fillText(title, x + 22, y + 30);

  if (rankLabel) {
    const rW = 148;
    const rX = x + w - rW - 20;
    drawRoundedRect(ctx, rX, y + 16, rW, 28, 10);
    ctx.fillStyle = "rgba(56, 189, 248, 0.24)";
    ctx.fill();
    ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#e0f2fe";
    ctx.font = `bold 13px ${FONT_BOLD}`;
    ctx.fillText(rankLabel, rX + rW / 2, y + 30);
  }

  // 4 Stat Chips
  const chipGap = 12;
  const chipW = (w - 44 - chipGap * 3) / 4;
  const chipH = 62;
  const chipY = y + 54;

  chips.forEach((chip, idx) => {
    const cx = x + 22 + idx * (chipW + chipGap);
    drawRoundedRect(ctx, cx, chipY, chipW, chipH, 13);
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.20)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(219, 234, 254, 0.78)";
    ctx.font = `600 12px ${FONT_SEMIBOLD}`;
    ctx.fillText(chip.label, cx + chipW / 2, chipY + 20);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 19px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, chip.value, chipW - 14), cx + chipW / 2, chipY + 44);
  });

  // Top channels sub-list
  const listY = chipY + chipH + 22;
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(186, 230, 253, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(listTitle, x + 22, listY);

  if (!listItems.length) {
    ctx.fillStyle = "rgba(219, 234, 254, 0.55)";
    ctx.font = `400 14px ${FONT_REGULAR}`;
    ctx.fillText(emptyLabel, x + 22, listY + 30);
    return;
  }

  listItems.slice(0, 3).forEach((item, idx) => {
    const ry = listY + 28 + idx * 30;
    ctx.fillStyle = idx === 0 ? "#fde047" : "#e0f2fe";
    ctx.font = `bold 14.5px ${FONT_BOLD}`;
    ctx.textAlign = "left";
    ctx.fillText(`${idx + 1}.`, x + 22, ry);

    ctx.fillStyle = "#ffffff";
    ctx.font = `400 15px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, `#${item.name}`, w - 210), x + 46, ry);

    ctx.fillStyle = "#bae6fd";
    ctx.font = `bold 15px ${FONT_BOLD}`;
    ctx.textAlign = "right";
    ctx.fillText(item.value, x + w - 22, ry);
  });
}

async function createStatusCard(snapshot) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, avatar] = await Promise.all([
    getBackgroundImage(),
    loadAvatarImage(snapshot.member).catch(() => null)
  ]);

  // 1. Sky Background
  if (bg) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const drawW = bg.width * scale;
    const drawH = bg.height * scale;
    ctx.drawImage(bg, (W - drawW) / 2, (H - drawH) * 0.62, drawW, drawH);
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#1d4ed8");
    grad.addColorStop(1, "#60a5fa");
    ctx.fillStyle = grad;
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
  ctx.fillText("Murphy. | path of our own.   •   Member Activity Overview", 68, 56);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("MURPHY MEMBER STATUS", 46, 96);
  ctx.restore();

  // 3. LEFT COLUMN: Profile Card
  const leftX = 46;
  const leftW = 396;
  const topY = 132;
  const leftH = 544;

  ctx.save();
  drawRoundedRect(ctx, leftX, topY, leftW, leftH, 24);
  const profGrad = ctx.createLinearGradient(leftX, topY, leftX, topY + leftH);
  profGrad.addColorStop(0, "rgba(15, 38, 82, 0.68)");
  profGrad.addColorStop(1, "rgba(10, 24, 56, 0.80)");
  ctx.fillStyle = profGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  const pCx = leftX + leftW / 2;
  drawCircularAvatar(ctx, pCx, topY + 112, 68, avatar, snapshot.userInfo.nickname);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 27px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, snapshot.userInfo.nickname, leftW - 44), pCx, topY + 216);

  ctx.fillStyle = "rgba(203, 224, 255, 0.82)";
  ctx.font = `400 16px ${FONT_REGULAR}`;
  ctx.fillText(fitText(ctx, `@${snapshot.userInfo.username}`, leftW - 44), pCx, topY + 246);

  // Meta rows inside profile panel
  const metaItems = [
    { label: "User ID", value: snapshot.userInfo.userId },
    { label: "Akun Dibuat", value: snapshot.userInfo.createdAtLabel },
    { label: "Bergabung Server", value: snapshot.userInfo.joinedAtLabel }
  ];

  metaItems.forEach((item, idx) => {
    const my = topY + 286 + idx * 66;
    drawRoundedRect(ctx, leftX + 24, my, leftW - 48, 54, 14);
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(219, 234, 254, 0.75)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText(item.label, leftX + 40, my + 18);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 15px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, item.value, leftW - 80), leftX + 40, my + 38);
  });

  // 4. RIGHT COLUMN: Messages (Top) & Voice (Bottom)
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;
  const secH = 264;

  drawStatSection(
    ctx,
    rightX,
    topY,
    rightW,
    secH,
    "Messages Activity",
    snapshot.messages.rank ? `Chat Rank #${snapshot.messages.rank}` : "",
    [
      { label: "TOTAL", value: snapshot.messages.total.toLocaleString("id-ID") },
      { label: "24 JAM", value: snapshot.messages.hours24.toLocaleString("id-ID") },
      { label: "7 HARI", value: snapshot.messages.days7.toLocaleString("id-ID") },
      { label: "30 HARI", value: snapshot.messages.days30.toLocaleString("id-ID") }
    ],
    "MOST ACTIVE TEXT CHANNELS",
    (snapshot.topTextChannels || []).map((c) => ({
      name: c.name,
      value: `${c.messages.toLocaleString("id-ID")} pesan`
    })),
    "Belum ada data channel teks."
  );

  drawStatSection(
    ctx,
    rightX,
    topY + secH + 16,
    rightW,
    secH,
    "Voice Activity",
    snapshot.voice.rank ? `Voice Rank #${snapshot.voice.rank}` : "",
    [
      { label: "TOTAL", value: formatDuration(snapshot.voice.totalMs) },
      { label: "24 JAM", value: formatDuration(snapshot.voice.hours24) },
      { label: "7 HARI", value: formatDuration(snapshot.voice.days7) },
      { label: "30 HARI", value: formatDuration(snapshot.voice.days30) }
    ],
    "MOST ACTIVE VOICE CHANNELS",
    (snapshot.topVoiceChannels || []).map((c) => ({
      name: c.name,
      value: formatDuration(c.totalMs)
    })),
    "Belum ada data channel voice."
  );

  // 5. Footer
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Gunakan fstatus [@member] atau /status untuk cek statistik member", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Server Status Card  •  Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-status-card.jpg"
  });
}

module.exports = {
  createStatusCard
};
