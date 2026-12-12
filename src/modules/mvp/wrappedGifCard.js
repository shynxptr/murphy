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
  ctx.shadowBlur = 10;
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

function drawGlassPanel(ctx, x, y, w, h, r = 18, borderColor = "rgba(255, 255, 255, 0.32)") {
  drawRoundedRect(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(14, 34, 74, 0.68)");
  g.addColorStop(1, "rgba(10, 24, 54, 0.80)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

/**
 * Generates a lightweight (~600-900 KB), ultra-fast animated December Checkpoint GIF
 * scaled cleanly at 560x324 (native full-width Discord embed size) so VPS uploads finish in ~1-2s!
 */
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
  // Draw in virtual 760x440 coordinate space scaled cleanly to 540x312 output
  const VW = 760;
  const VH = 440;
  const OUT_W = 540;
  const OUT_H = 312;
  const scaleX = OUT_W / VW;
  const scaleY = OUT_H / VH;

  const canvas = new Canvas(OUT_W, OUT_H);
  const ctx = canvas.getContext("2d");

  const [bg, targetAv, duoAv] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(target.avatarUrl),
    voiceSoulmate ? fetchAvatar(voiceSoulmate.avatarUrl) : Promise.resolve(null)
  ]);

  // Pre-render the static sky backdrop once into an offscreen canvas
  const bgCanvas = new Canvas(OUT_W, OUT_H);
  const bgCtx = bgCanvas.getContext("2d");
  if (bg) {
    const sc = Math.max(OUT_W / bg.width, OUT_H / bg.height);
    const dw = bg.width * sc;
    const dh = bg.height * sc;
    bgCtx.drawImage(bg, (OUT_W - dw) / 2, (OUT_H - dh) * 0.62, dw, dh);
  } else {
    const grad = bgCtx.createLinearGradient(0, 0, OUT_W, OUT_H);
    grad.addColorStop(0, "#1d4ed8");
    grad.addColorStop(1, "#60a5fa");
    bgCtx.fillStyle = grad;
    bgCtx.fillRect(0, 0, OUT_W, OUT_H);
  }
  const atmos = bgCtx.createLinearGradient(0, 0, OUT_W, OUT_H);
  atmos.addColorStop(0.0, "rgba(10, 40, 92, 0.34)");
  atmos.addColorStop(0.5, "rgba(14, 56, 120, 0.18)");
  atmos.addColorStop(1.0, "rgba(10, 28, 68, 0.42)");
  bgCtx.fillStyle = atmos;
  bgCtx.fillRect(0, 0, OUT_W, OUT_H);

  bgCtx.save();
  bgCtx.scale(scaleX, scaleY);
  drawRoundedRect(bgCtx, 14, 14, VW - 28, VH - 28, 22);
  bgCtx.strokeStyle = "rgba(255, 255, 255, 0.36)";
  bgCtx.lineWidth = 1.5;
  bgCtx.stroke();
  bgCtx.restore();

  const gif = GIFEncoder();

  function beginFrame(globalT) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);
    ctx.scale(scaleX, scaleY);

    const stars = [
      { x: 32, y: 34, base: 6, phase: 0.0 },
      { x: VW - 216, y: 44, base: 7, phase: 1.4 },
      { x: 26, y: VH - 56, base: 5, phase: 2.5 },
      { x: VW - 28, y: VH - 54, base: 6, phase: 4.1 }
    ];
    for (const s of stars) {
      const pulse = 0.45 + 0.55 * Math.sin(globalT * Math.PI * 4 + s.phase);
      drawSparkle(ctx, s.x, s.y, s.base * (0.65 + 0.35 * pulse), 0.35 + 0.6 * pulse);
    }
  }

  function pushFrame(delayMs) {
    const imgData = ctx.getImageData(0, 0, OUT_W, OUT_H);
    const palette = quantize(imgData.data, 64, { format: "rgb565" });
    const index = applyPalette(imgData.data, palette, "rgb565");
    gif.writeFrame(index, OUT_W, OUT_H, { palette, delay: delayMs });
  }

  let frameNum = 0;
  const totalFrames = 26;
  const nextT = () => (frameNum++) / totalFrames;

  // SCENE 1: INTRO REVEAL (6 frames)
  for (let i = 0; i < 6; i++) {
    const p = i / 5;
    beginFrame(nextT());

    const p1 = easeOutCubic(p * 2.0);
    ctx.save();
    ctx.globalAlpha = p1;
    const pillW = 240;
    const pillY = 44 - (1 - p1) * 14;
    drawRoundedRect(ctx, (VW - pillW) / 2, pillY, pillW, 30, 15);
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.", VW / 2, pillY + 15);
    ctx.restore();

    const p2 = easeOutCubic((p - 0.08) * 2.0);
    ctx.save();
    ctx.globalAlpha = p2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 38px ${FONT_BOLD}`;
    ctx.fillText("DECEMBER CHECKPOINT", VW / 2, 114 + (1 - p2) * 12);
    ctx.restore();

    const p3 = easeOutCubic((p - 0.18) * 2.2);
    ctx.save();
    ctx.globalAlpha = p3;
    const yW = 258;
    drawRoundedRect(ctx, (VW - yW) / 2, 144, yW, 28, 14);
    ctx.fillStyle = "rgba(14, 34, 74, 0.76)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 12.5px ${FONT_BOLD}`;
    ctx.fillText(`${periodBadge}  •  YEAR-END WRAPPED`, VW / 2, 158);
    ctx.restore();

    const p4 = easeOutBack((p - 0.22) * 1.9);
    if (p > 0.22) {
      drawCircularAvatar(ctx, VW / 2, 260, Math.max(2, 54 * p4), targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#fbbf24", 4);
    }

    const p5 = easeOutCubic((p - 0.42) * 2.2);
    ctx.save();
    ctx.globalAlpha = p5;
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, target.displayName, 440), VW / 2, 344);
    ctx.fillStyle = "rgba(224, 242, 254, 0.88)";
    ctx.font = `400 14.5px ${FONT_REGULAR}`;
    ctx.fillText(`@${target.username}  •  Rekap perjalananmu di Desember 2026`, VW / 2, 372);
    ctx.restore();

    pushFrame(i === 5 ? 900 : 120);
  }

  // SCENE 2: ACTIVITY COUNT-UP (7 frames)
  for (let i = 0; i < 7; i++) {
    const p = i / 6;
    const e = easeOutCubic(p);
    beginFrame(nextT());

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText(`CHECKPOINT 01 / 03  •  ${periodBadge}`, VW / 2, 48);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 30px ${FONT_BOLD}`;
    ctx.fillText("AKTIVITAS KAMU DI MURPHY", VW / 2, 84);

    const cY = 124;
    const cW = 324;
    const cH = 248;
    const slideL = (1 - easeOutCubic(p * 2.2)) * 22;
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
    ctx.fillStyle = "#38bdf8";
    ctx.fill();

    ctx.fillStyle = "#e0f2fe";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(fitText(ctx, `Channel Favorit: ${topTextChannel}`, cW - 48), 68 - slideL, cY + 206);

    const rX = VW - 44 - cW + slideL;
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
    ctx.fillStyle = "#c084fc";
    ctx.fill();

    ctx.fillStyle = "#f3e8ff";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(fitText(ctx, `Voice Favorit: ${topVoiceChannel}`, cW - 48), rX + 24, cY + 206);

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(240, 249, 255, 0.82)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  December Checkpoint", VW / 2, VH - 36);

    pushFrame(i === 6 ? 1050 : 120);
  }

  // SCENE 3: VOICE SOULMATE & STREAK (6 frames)
  for (let i = 0; i < 6; i++) {
    const p = i / 5;
    const e = easeOutCubic(p);
    beginFrame(nextT());

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.font = `600 13px ${FONT_SEMIBOLD}`;
    ctx.fillText("CHECKPOINT 02 / 03  •  YOUR CLOSEST PERSON", VW / 2, 48);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 30px ${FONT_BOLD}`;
    ctx.fillText("VOICE SOULMATE & STREAK", VW / 2, 84);

    drawGlassPanel(ctx, 56, 118, VW - 112, 270, 24, "rgba(251, 191, 36, 0.70)");

    const offset = (1 - e) * 68;
    const avY = 204;
    const leftCx = VW / 2 - 118 - offset;
    const rightCx = VW / 2 + 118 + offset;

    const lineHalf = 100 * easeOutCubic((p - 0.1) * 1.5);
    if (lineHalf > 2) {
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(VW / 2 - lineHalf, avY);
      ctx.lineTo(VW / 2 + lineHalf, avY);
      ctx.stroke();
    }

    const duoName = voiceSoulmate?.displayName || "Belum ada duo";
    const duoDuration = voiceSoulmate?.durationLabel || "0m";

    drawCircularAvatar(ctx, leftCx, avY, 48, targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#38bdf8", 3.5);
    drawCircularAvatar(ctx, rightCx, avY, 48, duoAv, duoName, ["#f472b6", "#a855f7"], "#fbbf24", 3.5);

    const textAlpha = easeOutCubic((p - 0.2) * 2.0);
    ctx.save();
    ctx.globalAlpha = textAlpha;
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 23px ${FONT_BOLD}`;
    ctx.fillText(
      voiceSoulmate
        ? fitText(ctx, `${target.displayName}  &  ${duoName}`, 580)
        : "Belum ada partner VC bulan ini",
      VW / 2,
      286
    );

    const dW = 248;
    drawRoundedRect(ctx, (VW - dW) / 2, 308, dW, 34, 12);
    ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 17px ${FONT_BOLD}`;
    ctx.fillText(voiceSoulmate ? `${duoDuration} BARENG DI VC` : "YUK NONGKRONG DI VC!", VW / 2, 326);

    ctx.fillStyle = "#fdba74";
    ctx.font = `600 14px ${FONT_SEMIBOLD}`;
    ctx.fillText(
      topStreakPartner
        ? fitText(ctx, `Top Streak Partner: ${topStreakPartner.displayName}  •  ${topStreakPartner.currentStreak} Hari (Best ${topStreakPartner.bestStreak})`, 580)
        : "Belum ada streak aktif — coba fstreak @partner!",
      VW / 2,
      364
    );
    ctx.restore();

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(240, 249, 255, 0.82)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  December Checkpoint", VW / 2, VH - 30);

    pushFrame(i === 5 ? 1100 : 120);
  }

  // SCENE 4: FINAL SUMMARY CARD (7 frames + long hold!)
  for (let i = 0; i < 7; i++) {
    const p = i / 6;
    const e = easeOutCubic(p * 1.8);
    beginFrame(nextT());

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
    ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("Murphy. | path of our own.  •  Year-End Server Checkpoint", 36, 42);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(`MURPHY WRAPPED — ${periodBadge}`, 36, 70);

    drawRoundedRect(ctx, VW - 186, 36, 150, 36, 12);
    ctx.fillStyle = "rgba(14, 34, 74, 0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText(periodBadge, VW - 111, 55);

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
    const rW = VW - 36 - rX;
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

    const sweep = (p - 0.25) * 1.6;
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
    ctx.fillText("Ketik /wrapped atau fcheckpoint untuk bikin December Checkpoint kamu!", 36, VH - 26);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(224, 242, 254, 0.90)";
    ctx.fillText("Murphy. | path of our own.", VW - 36, VH - 26);

    pushFrame(i === 6 ? 2800 : 120);
  }

  gif.finish();
  return new AttachmentBuilder(Buffer.from(gif.bytes()), {
    name: "murphy-december-checkpoint.gif"
  });
}

module.exports = {
  createMurphyCheckpointGif
};
