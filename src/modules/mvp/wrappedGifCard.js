const fs = require("node:fs");
const path = require("node:path");
const { AttachmentBuilder } = require("discord.js");
const { Canvas, GlobalFonts, loadImage } = require("@napi-rs/canvas");
const { GIFEncoder, quantize, applyPalette } = require("gifenc");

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
      console.error("[Wrapped GIF] Failed to load mvp-bg.jpg:", err);
    }
  }
  return cachedBg;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp01(t);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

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

function drawSparkle(ctx, x, y, r, alpha) {
  if (r <= 0.3 || alpha <= 0.02) return;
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

function drawCircularAvatar(ctx, cx, cy, r, image, fallbackName, colors, ringColor, ringW = 3.5) {
  if (r <= 1.5) return;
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

function drawSkyBackdrop(ctx, bg, W, H, globalT) {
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
  atmos.addColorStop(0.0, "rgba(10, 40, 92, 0.34)");
  atmos.addColorStop(0.5, "rgba(14, 56, 120, 0.18)");
  atmos.addColorStop(1.0, "rgba(10, 28, 68, 0.42)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  const stars = [
    { x: 32, y: 34, base: 6, phase: 0.0 },
    { x: W - 216, y: 44, base: 7, phase: 1.4 },
    { x: 26, y: H - 56, base: 5, phase: 2.5 },
    { x: W - 28, y: H - 54, base: 6, phase: 4.1 }
  ];
  for (const s of stars) {
    const pulse = 0.45 + 0.55 * Math.sin(globalT * Math.PI * 6 + s.phase);
    drawSparkle(ctx, s.x, s.y, s.base * (0.65 + 0.35 * pulse), 0.35 + 0.6 * pulse);
  }

  drawRoundedRect(ctx, 14, 14, W - 28, H - 28, 22);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawGlassPanel(ctx, x, y, w, h, r = 18, borderColor = "rgba(255, 255, 255, 0.32)") {
  drawRoundedRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(14, 34, 74, 0.64)");
  g.addColorStop(1, "rgba(10, 24, 54, 0.78)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

async function createMurphyCheckpointGif({
  target,
  periodBadge = "DESEMBER 2026",
  mvpPoints = 0,
  mvpRank = null,
  isStaff = false,
  chatCount = 0,
  voiceHoursNum = 0,
  voiceSoulmate = null,
  topStreakPartner = null,
  topTextChannel = "Belum ada",
  topVoiceChannel = "Belum ada",
  kudosReceived = 0
}) {
  const W = 760;
  const H = 440;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, targetAv, duoAv] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(target.avatarUrl),
    voiceSoulmate ? fetchAvatar(voiceSoulmate.avatarUrl) : Promise.resolve(null)
  ]);

  const gif = GIFEncoder();

  function pushFrame(delayMs) {
    const imgData = ctx.getImageData(0, 0, W, H);
    const palette = quantize(imgData.data, 128, { format: "rgb565" });
    const index = applyPalette(imgData.data, palette, "rgb565");
    gif.writeFrame(index, W, H, { palette, delay: delayMs });
  }

  let frameNum = 0;
  const totalFrames = 46;
  const nextGlobalT = () => (frameNum++) / totalFrames;

  // SCENE 1: INTRO REVEAL (10 frames)
  for (let i = 0; i < 10; i++) {
    const p = i / 9;
    const gt = nextGlobalT();
    drawSkyBackdrop(ctx, bg, W, H, gt);

    const p1 = easeOutCubic(p * 2.2);
    ctx.save();
    ctx.globalAlpha = p1;
    const pillW = 240;
    const pillY = 44 - (1 - p1) * 16;
    drawRoundedRect(ctx, (W - pillW) / 2, pillY, pillW, 30, 15);
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.", W / 2, pillY + 15);
    ctx.restore();

    const p2 = easeOutCubic((p - 0.1) * 2.2);
    ctx.save();
    ctx.globalAlpha = p2;
    ctx.shadowColor = "rgba(8, 28, 66, 0.45)";
    ctx.shadowBlur = 14;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 38px ${FONT_BOLD}`;
    ctx.fillText("DECEMBER CHECKPOINT", W / 2, 114 + (1 - p2) * 14);
    ctx.restore();

    const p3 = easeOutCubic((p - 0.22) * 2.4);
    ctx.save();
    ctx.globalAlpha = p3;
    const yW = 258;
    drawRoundedRect(ctx, (W - yW) / 2, 144, yW, 28, 14);
    ctx.fillStyle = "rgba(14, 34, 74, 0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.80)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 12.5px ${FONT_BOLD}`;
    ctx.fillText(`${periodBadge}  •  YEAR-END WRAPPED`, W / 2, 158);
    ctx.restore();

    const p4 = easeOutBack((p - 0.3) * 2.1);
    if (p > 0.3) {
      drawCircularAvatar(ctx, W / 2, 260, Math.max(2, 54 * p4), targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#fbbf24", 4);
    }

    const p5 = easeOutCubic((p - 0.48) * 2.4);
    ctx.save();
    ctx.globalAlpha = p5;
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, target.displayName, 440), W / 2, 344);
    ctx.fillStyle = "rgba(224, 242, 254, 0.88)";
    ctx.font = `400 14.5px ${FONT_REGULAR}`;
    ctx.fillText(`@${target.username}  •  Rekap perjalananmu di Desember 2026`, W / 2, 372);
    ctx.restore();

    pushFrame(i === 9 ? 750 : 95);
  }

  // SCENE 2: ACTIVITY COUNT-UP (12 frames)
  for (let i = 0; i < 12; i++) {
    const p = i / 11;
    const e = easeOutCubic(p);
    const gt = nextGlobalT();
    drawSkyBackdrop(ctx, bg, W, H, gt);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText(`CHECKPOINT 01 / 03  •  ${periodBadge}`, W / 2, 48);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 30px ${FONT_BOLD}`;
    ctx.fillText("AKTIVITAS KAMU DI MURPHY", W / 2, 84);

    const cY = 124;
    const cW = 324;
    const cH = 248;
    const slideL = (1 - easeOutCubic(p * 2.4)) * 28;
    drawGlassPanel(ctx, 44 - slideL, cY, cW, cH, 22, "rgba(56, 189, 248, 0.65)");

    ctx.textAlign = "left";
    ctx.fillStyle = "#bae6fd";
    ctx.font = `bold 13px ${FONT_BOLD}`;
    ctx.fillText("TOTAL CHAT DESEMBER", 68 - slideL, cY + 34);

    const curChat = Math.round(chatCount * e);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 44px ${FONT_BOLD}`;
    ctx.fillText(curChat.toLocaleString("id-ID"), 68 - slideL, cY + 92);

    ctx.fillStyle = "rgba(224, 242, 254, 0.85)";
    ctx.font = `600 15px ${FONT_SEMIBOLD}`;
    ctx.fillText("pesan terkirim di server", 68 - slideL, cY + 128);

    drawRoundedRect(ctx, 68 - slideL, cY + 156, cW - 48, 12, 6);
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fill();
    drawRoundedRect(ctx, 68 - slideL, cY + 156, Math.max(12, (cW - 48) * 0.88 * e), 12, 6);
    const bar1 = ctx.createLinearGradient(68, 0, 340, 0);
    bar1.addColorStop(0, "#38bdf8");
    bar1.addColorStop(1, "#a5f3fc");
    ctx.fillStyle = bar1;
    ctx.fill();

    ctx.fillStyle = "#e0f2fe";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(fitText(ctx, `Channel Favorit: ${topTextChannel}`, cW - 48), 68 - slideL, cY + 206);

    const rX = W - 44 - cW + slideL;
    drawGlassPanel(ctx, rX, cY, cW, cH, 22, "rgba(192, 132, 252, 0.65)");

    ctx.textAlign = "left";
    ctx.fillStyle = "#e9d5ff";
    ctx.font = `bold 13px ${FONT_BOLD}`;
    ctx.fillText("TOTAL VOICE DESEMBER", rX + 24, cY + 34);

    const curVoice = (voiceHoursNum * e).toFixed(1);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 44px ${FONT_BOLD}`;
    ctx.fillText(`${curVoice} jam`, rX + 24, cY + 92);

    ctx.fillStyle = "rgba(224, 242, 254, 0.85)";
    ctx.font = `600 15px ${FONT_SEMIBOLD}`;
    ctx.fillText("nongkrong aktif di voice room", rX + 24, cY + 128);

    drawRoundedRect(ctx, rX + 24, cY + 156, cW - 48, 12, 6);
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fill();
    drawRoundedRect(ctx, rX + 24, cY + 156, Math.max(12, (cW - 48) * 0.78 * e), 12, 6);
    const bar2 = ctx.createLinearGradient(rX + 24, 0, rX + cW - 24, 0);
    bar2.addColorStop(0, "#a855f7");
    bar2.addColorStop(1, "#f472b6");
    ctx.fillStyle = bar2;
    ctx.fill();

    ctx.fillStyle = "#f3e8ff";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(fitText(ctx, `Voice Favorit: ${topVoiceChannel}`, cW - 48), rX + 24, cY + 206);

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(240, 249, 255, 0.82)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  December Checkpoint", W / 2, H - 36);

    pushFrame(i === 11 ? 850 : 90);
  }

  // SCENE 3: VOICE SOULMATE & STREAK (12 frames)
  for (let i = 0; i < 12; i++) {
    const p = i / 11;
    const e = easeOutCubic(p);
    const gt = nextGlobalT();
    drawSkyBackdrop(ctx, bg, W, H, gt);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText("CHECKPOINT 02 / 03  •  YOUR CLOSEST PERSON", W / 2, 48);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 30px ${FONT_BOLD}`;
    ctx.fillText("VOICE SOULMATE & STREAK", W / 2, 84);

    drawGlassPanel(ctx, 56, 118, W - 112, 270, 24, "rgba(251, 191, 36, 0.70)");

    const offset = (1 - e) * 76;
    const avY = 204;
    const leftCx = W / 2 - 118 - offset;
    const rightCx = W / 2 + 118 + offset;

    const lineHalf = 100 * easeOutCubic((p - 0.15) * 1.6);
    if (lineHalf > 2) {
      const bridge = ctx.createLinearGradient(W / 2 - lineHalf, avY, W / 2 + lineHalf, avY);
      bridge.addColorStop(0, "rgba(56, 189, 248, 0.4)");
      bridge.addColorStop(0.5, "rgba(251, 191, 36, 1.0)");
      bridge.addColorStop(1, "rgba(244, 114, 182, 0.4)");
      ctx.strokeStyle = bridge;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(W / 2 - lineHalf, avY);
      ctx.lineTo(W / 2 + lineHalf, avY);
      ctx.stroke();
    }

    const duoName = voiceSoulmate?.displayName || "Belum ada duo";
    const duoDuration = voiceSoulmate?.durationLabel || "0m";

    drawCircularAvatar(ctx, leftCx, avY, 48, targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#38bdf8", 3.5);
    drawCircularAvatar(ctx, rightCx, avY, 48, duoAv, duoName, ["#f472b6", "#a855f7"], "#fbbf24", 3.5);

    const textAlpha = easeOutCubic((p - 0.24) * 2.2);
    ctx.save();
    ctx.globalAlpha = textAlpha;
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 23px ${FONT_BOLD}`;
    ctx.fillText(
      voiceSoulmate
        ? fitText(ctx, `${target.displayName}  &  ${duoName}`, 580)
        : "Belum ada partner VC bulan ini",
      W / 2,
      286
    );

    const dW = 248;
    drawRoundedRect(ctx, (W - dW) / 2, 308, dW, 34, 12);
    ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 17px ${FONT_BOLD}`;
    ctx.fillText(voiceSoulmate ? `${duoDuration} BARENG DI VC` : "YUK NONGKRONG DI VC!", W / 2, 326);

    ctx.fillStyle = "#fdba74";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(
      topStreakPartner
        ? fitText(ctx, `Top Streak Partner: ${topStreakPartner.displayName}  •  ${topStreakPartner.currentStreak} Hari (Best ${topStreakPartner.bestStreak})`, 580)
        : "Belum ada streak aktif — coba fstreak @partner!",
      W / 2,
      364
    );
    ctx.restore();

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(240, 249, 255, 0.82)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  December Checkpoint", W / 2, H - 30);

    pushFrame(i === 11 ? 900 : 90);
  }

  // SCENE 4: FINAL SHAREABLE SUMMARY CARD (12 frames + long hold!)
  for (let i = 0; i < 12; i++) {
    const p = i / 11;
    const e = easeOutCubic(p * 1.8);
    const gt = nextGlobalT();
    drawSkyBackdrop(ctx, bg, W, H, gt);

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  Year-End Server Checkpoint", 36, 42);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(`MURPHY WRAPPED — ${periodBadge}`, 36, 70);

    drawRoundedRect(ctx, W - 186, 36, 150, 36, 12);
    ctx.fillStyle = "rgba(14, 34, 74, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText(periodBadge, W - 111, 55);

    ctx.save();
    ctx.globalAlpha = e;

    const lX = 36;
    const lY = 98;
    const lW = 248;
    const lH = 294;
    drawGlassPanel(ctx, lX, lY, lW, lH, 20, "rgba(251, 191, 36, 0.78)");

    drawCircularAvatar(ctx, lX + lW / 2, lY + 74, 46, targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#fbbf24", 3.5);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 21px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, target.displayName, lW - 28), lX + lW / 2, lY + 144);
    ctx.fillStyle = "rgba(203, 224, 255, 0.84)";
    ctx.font = `400 13px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, `@${target.username}`, lW - 28), lX + lW / 2, lY + 166);

    drawRoundedRect(ctx, lX + 20, lY + 188, lW - 40, 82, 14);
    ctx.fillStyle = "rgba(251, 191, 36, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.58)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 11.5px ${FONT_BOLD}`;
    ctx.fillText(isStaff ? "STATUS SERVER" : (mvpRank ? `MVP RANK #${mvpRank}` : "MVP STANDINGS"), lX + lW / 2, lY + 209);
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 21px ${FONT_BOLD}`;
    ctx.fillText(isStaff ? "STAFF MURPHY" : `${mvpPoints.toLocaleString("id-ID")} PTS`, lX + lW / 2, lY + 236);
    ctx.fillStyle = "rgba(254, 240, 138, 0.88)";
    ctx.font = `400 11.5px ${FONT_REGULAR}`;
    ctx.fillText(periodBadge, lX + lW / 2, lY + 258);

    const rX = lX + lW + 16;
    const rW = W - 36 - rX;
    const bGap = 14;
    const bW = (rW - bGap) / 2;
    const bH = (lH - bGap) / 2;

    const tiles = [
      { x: rX, y: lY, label: "MESSAGES SENT", val: chatCount.toLocaleString("id-ID"), sub: `Top: ${topTextChannel}`, color: "#38bdf8" },
      { x: rX + bW + bGap, y: lY, label: "VOICE TIME", val: `${voiceHoursNum.toFixed(1)} jam`, sub: `Top: ${topVoiceChannel}`, color: "#c084fc" },
      { x: rX, y: lY + bH + bGap, label: "VOICE SOULMATE", val: voiceSoulmate ? voiceSoulmate.displayName : "-", sub: voiceSoulmate ? `${voiceSoulmate.durationLabel} bareng di VC` : "Belum ada duo", color: "#fde047" },
      { x: rX + bW + bGap, y: lY + bH + bGap, label: "STREAK & KUDOS", val: topStreakPartner ? `${topStreakPartner.currentStreak} Hari` : "0 Hari", sub: `${kudosReceived} Kudos Diterima`, color: "#fdba74" }
    ];

    for (const t of tiles) {
      drawGlassPanel(ctx, t.x, t.y, bW, bH, 18);
      ctx.textAlign = "left";
      ctx.fillStyle = t.color;
      ctx.font = `bold 11.5px ${FONT_BOLD}`;
      ctx.fillText(t.label, t.x + 18, t.y + 28);

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 25px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, t.val, bW - 36), t.x + 18, t.y + 72);

      ctx.fillStyle = "rgba(219, 234, 254, 0.86)";
      ctx.font = `600 13px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, t.sub, bW - 36), t.x + 18, t.y + 108);
    }

    const sweep = (p - 0.3) * 1.7;
    if (sweep > 0 && sweep < 1) {
      ctx.save();
      drawRoundedRect(ctx, lX, lY, lW, lH, 20);
      ctx.clip();
      const sx = lX - 80 + sweep * (lW + 160);
      const shGrad = ctx.createLinearGradient(sx - 40, lY, sx + 40, lY + lH);
      shGrad.addColorStop(0, "rgba(255,255,255,0)");
      shGrad.addColorStop(0.5, "rgba(255,255,255,0.24)");
      shGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = shGrad;
      ctx.fillRect(lX, lY, lW, lH);
      ctx.restore();
    }

    ctx.restore();

    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(240, 249, 255, 0.88)";
    ctx.font = `600 12px ${FONT_SEMIBOLD}`;
    ctx.fillText("Ketik /wrapped atau fcheckpoint untuk bikin December Checkpoint kamu!", 36, H - 26);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.fillText("Murphy. | path of our own.", W - 36, H - 26);

    pushFrame(i === 11 ? 2600 : 95);
  }

  gif.finish();
  return new AttachmentBuilder(Buffer.from(gif.bytes()), {
    name: "murphy-december-checkpoint.gif"
  });
}

module.exports = {
  createMurphyCheckpointGif
};
