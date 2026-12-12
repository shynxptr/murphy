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
      console.error("[Wrapped Card] Failed to load mvp-bg.jpg:", err);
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

async function fetchAvatar(url) {
  if (!url) return null;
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

function drawCircularAvatar(ctx, cx, cy, r, image, name, colors, ringColor, ringW = 3.5) {
  ctx.save();
  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 14;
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
    ctx.fillText(letter, cx, cy + 2);
  }
  ctx.restore();
}

function drawGlassBox(ctx, x, y, w, h, accentBorder = "rgba(255, 255, 255, 0.30)") {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 22);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(14, 34, 74, 0.62)");
  g.addColorStop(1, "rgba(10, 24, 54, 0.74)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = accentBorder;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

async function createMurphyWrappedCard({
  target,
  seasonNumber = 1,
  seasonRangeLabel = "7 Des – 7 Mar",
  mvpPoints = 0,
  mvpRank = null,
  isStaff = false,
  seasonChatMessages = 0,
  seasonVoiceHours = "0.0h",
  allTimeChat = 0,
  allTimeVoice = "0m",
  voiceSoulmate = null,
  topStreakPartner = null,
  topTextChannel = "-",
  topVoiceChannel = "-",
  kudosReceived = 0,
  kudosSent = 0
}) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, targetAv, duoAv, streakAv] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(target.avatarUrl),
    voiceSoulmate ? fetchAvatar(voiceSoulmate.avatarUrl) : Promise.resolve(null),
    topStreakPartner ? fetchAvatar(topStreakPartner.avatarUrl) : Promise.resolve(null)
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
  atmos.addColorStop(1.0, "rgba(10, 32, 74, 0.36)");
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
  ctx.fillText(`Murphy. | path of our own.   •   Season ${seasonNumber} Personal Recap`, 68, 56);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("MURPHY WRAPPED", 46, 96);
  ctx.restore();

  const sPillW = 300;
  const sPillH = 54;
  const sPillX = W - 46 - sPillW;
  const sPillY = 48;
  drawRoundedRect(ctx, sPillX, sPillY, sPillW, sPillH, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 16.5px ${FONT_BOLD}`;
  ctx.fillText(`SEASON ${seasonNumber} RECAP`, sPillX + sPillW / 2, sPillY + 19);
  ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText(`Periode ${seasonRangeLabel}`, sPillX + sPillW / 2, sPillY + 39);

  // 3. LEFT COLUMN: Personal Portrait Spotlight (x=46, w=400, y=132, h=544)
  const leftX = 46;
  const leftW = 400;
  const topY = 132;
  const panelH = 544;

  drawGlassBox(ctx, leftX, topY, leftW, panelH, "rgba(251, 191, 36, 0.65)");

  const lCx = leftX + leftW / 2;
  drawCircularAvatar(ctx, lCx, topY + 114, 70, targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#fbbf24", 4.5);

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 27px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, target.displayName, leftW - 44), lCx, topY + 220);

  ctx.fillStyle = "rgba(203, 224, 255, 0.82)";
  ctx.font = `400 16px ${FONT_REGULAR}`;
  ctx.fillText(fitText(ctx, `@${target.username}`, leftW - 44), lCx, topY + 250);

  // MVP Season Score Pill
  const mvpBoxY = topY + 286;
  drawRoundedRect(ctx, leftX + 28, mvpBoxY, leftW - 56, 102, 18);
  ctx.fillStyle = "rgba(251, 191, 36, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.fillStyle = "#fde047";
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(isStaff ? "STATUS SERVER" : `GRAND MVP • SEASON ${seasonNumber}`, lCx, mvpBoxY + 24);

  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 28px ${FONT_BOLD}`;
  ctx.fillText(
    isStaff ? "STAFF MURPHY" : `${mvpPoints.toLocaleString("id-ID")} PTS`,
    lCx,
    mvpBoxY + 58
  );

  ctx.fillStyle = "rgba(254, 240, 138, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(
    isStaff ? "Dikecualikan dari klasemen MVP" : (mvpRank ? `Peringkat #${mvpRank} di Season ${seasonNumber}` : "Belum masuk klasemen Season"),
    lCx,
    mvpBoxY + 84
  );

  // Kudos summary pill
  const kudY = topY + 410;
  drawRoundedRect(ctx, leftX + 28, kudY, leftW - 56, 86, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#bae6fd";
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  ctx.fillText("APRESIASI / KUDOS", lCx, kudY + 24);

  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 22px ${FONT_BOLD}`;
  ctx.fillText(`${kudosReceived} Diterima  •  ${kudosSent} Dikirim`, lCx, kudY + 56);

  // 4. RIGHT COLUMN: 2x2 Bento Grid (x=468, w=766, y=132, h=544)
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;
  const gap = 18;
  const boxW = (rightW - gap) / 2;
  const boxH = (panelH - gap) / 2;

  // Box 1 (Top-Left): Chat & Voice Activity
  drawGlassBox(ctx, rightX, topY, boxW, boxH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#bae6fd";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText("AKTIVITAS KAMU", rightX + 24, topY + 34);

  const actMetrics = [
    { label: `Chat Season ${seasonNumber}`, val: `${seasonChatMessages.toLocaleString("id-ID")} pesan`, sub: `All-time: ${allTimeChat.toLocaleString("id-ID")} pesan` },
    { label: `Voice Season ${seasonNumber}`, val: seasonVoiceHours, sub: `All-time: ${allTimeVoice}` }
  ];
  actMetrics.forEach((m, idx) => {
    const my = topY + 62 + idx * 96;
    drawRoundedRect(ctx, rightX + 20, my, boxW - 40, 82, 14);
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fill();
    ctx.fillStyle = "rgba(219, 234, 254, 0.78)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText(m.label, rightX + 36, my + 20);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 23px ${FONT_BOLD}`;
    ctx.fillText(m.val, rightX + 36, my + 48);
    ctx.fillStyle = "rgba(186, 230, 253, 0.78)";
    ctx.font = `400 12.5px ${FONT_REGULAR}`;
    ctx.fillText(m.sub, rightX + 36, my + 70);
  });

  // Box 2 (Top-Right): Voice Soulmate #1
  const b2X = rightX + boxW + gap;
  drawGlassBox(ctx, b2X, topY, boxW, boxH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#fde047";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText("VOICE SOULMATE #1", b2X + 24, topY + 34);

  if (voiceSoulmate) {
    drawCircularAvatar(ctx, b2X + boxW / 2, topY + 114, 48, duoAv, voiceSoulmate.displayName, ["#f472b6", "#a855f7"], "#fbbf24", 3.5);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 22px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, voiceSoulmate.displayName, boxW - 40), b2X + boxW / 2, topY + 188);
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 19px ${FONT_BOLD}`;
    ctx.fillText(`${voiceSoulmate.durationLabel} bareng di VC`, b2X + boxW / 2, topY + 220);
  } else {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(219, 234, 254, 0.65)";
    ctx.font = `400 16px ${FONT_REGULAR}`;
    ctx.fillText("Belum ada partner VC", b2X + boxW / 2, topY + boxH / 2 + 10);
  }

  // Box 3 (Bottom-Left): Top Streak Partner
  const b3Y = topY + boxH + gap;
  drawGlassBox(ctx, rightX, b3Y, boxW, boxH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#fdba74";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText("TOP STREAK PARTNER", rightX + 24, b3Y + 34);

  if (topStreakPartner) {
    drawCircularAvatar(ctx, rightX + boxW / 2, b3Y + 114, 48, streakAv, topStreakPartner.displayName, ["#fb7185", "#f97316"], "#fb923c", 3.5);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 22px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, topStreakPartner.displayName, boxW - 40), rightX + boxW / 2, b3Y + 188);
    ctx.fillStyle = "#fdba74";
    ctx.font = `bold 19px ${FONT_BOLD}`;
    ctx.fillText(`${topStreakPartner.currentStreak} hari (Best ${topStreakPartner.bestStreak})`, rightX + boxW / 2, b3Y + 220);
  } else {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(219, 234, 254, 0.65)";
    ctx.font = `400 16px ${FONT_REGULAR}`;
    ctx.fillText("Belum ada streak aktif", rightX + boxW / 2, b3Y + boxH / 2 + 10);
  }

  // Box 4 (Bottom-Right): Favorite Hangout Spots
  drawGlassBox(ctx, b2X, b3Y, boxW, boxH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#bae6fd";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText("TEMPAT NONGKRONG FAVORIT", b2X + 24, b3Y + 34);

  const spots = [
    { label: "TEXT CHANNEL TERAKTIF", value: topTextChannel },
    { label: "VOICE CHANNEL TERAKTIF", value: topVoiceChannel }
  ];
  spots.forEach((sp, idx) => {
    const sy = b3Y + 66 + idx * 92;
    drawRoundedRect(ctx, b2X + 20, sy, boxW - 40, 76, 14);
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fill();
    ctx.fillStyle = "rgba(219, 234, 254, 0.78)";
    ctx.font = `600 12px ${FONT_SEMIBOLD}`;
    ctx.fillText(sp.label, b2X + 36, sy + 24);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 20px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, sp.value, boxW - 76), b2X + 36, sy + 52);
  });

  // 5. Footer
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Gunakan /wrapped atau fwrapped untuk melihat rekap perjalananmu di Murphy", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy Wrapped  •  Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-wrapped.jpg"
  });
}

module.exports = {
  createMurphyWrappedCard
};
