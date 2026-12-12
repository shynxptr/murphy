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
      console.error("[VoiceDuo Card] Failed to load mvp-bg.jpg:", err);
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

function drawCrown(ctx, cx, cy, size, fill) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  const w = size;
  const h = size * 0.62;
  ctx.moveTo(-w * 0.5, h * 0.45);
  ctx.lineTo(-w * 0.58, -h * 0.25);
  ctx.lineTo(-w * 0.22, h * 0.05);
  ctx.lineTo(0, -h * 0.55);
  ctx.lineTo(w * 0.22, h * 0.05);
  ctx.lineTo(w * 0.58, -h * 0.25);
  ctx.lineTo(w * 0.5, h * 0.45);
  ctx.closePath();
  ctx.shadowColor = "rgba(251, 191, 36, 0.55)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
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

const AVATAR_GRADIENTS = [
  ["#38bdf8", "#6366f1"],
  ["#f472b6", "#a855f7"],
  ["#2dd4bf", "#0ea5e9"],
  ["#fb7185", "#f97316"],
  ["#34d399", "#059669"],
  ["#a78bfa", "#ec4899"]
];

function drawCircularAvatar(ctx, cx, cy, r, image, name, idx, ringColor, ringW = 3.5) {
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
    ctx.fillText(letter, cx, cy + 2);
  }
  ctx.restore();
}

function formatDurationId(totalMs) {
  const safeMs = Math.max(0, Number(totalMs) || 0);
  const totalMinutes = Math.floor(safeMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}j ${minutes}m`;
}

async function createVoiceDuoCard({ target, partners = [], totalVoiceMs = 0 }) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const top5 = partners.slice(0, 5);
  const [bg, targetAv, ...partnerAvs] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(target.avatarUrl),
    ...top5.map((p) => fetchAvatar(p.avatarUrl))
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
  ctx.fillText("Murphy. | path of our own.   •   Voice Soulmate & Duo Tracker", 68, 56);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("MURPHY VOICE DUO", 46, 96);
  ctx.restore();

  // Right Pill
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
  ctx.font = `bold 16px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, target.displayName, sPillW - 24), sPillX + sPillW / 2, sPillY + 19);
  ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText(`Total VC: ${formatDurationId(totalVoiceMs)}  •  ${partners.length} Partner`, sPillX + sPillW / 2, sPillY + 39);

  const leftX = 46;
  const leftW = 460;
  const topY = 132;
  const panelH = 544;

  // 3. LEFT COLUMN: #1 Voice Soulmate Spotlight
  ctx.save();
  drawRoundedRect(ctx, leftX, topY, leftW, panelH, 24);
  const leftGrad = ctx.createLinearGradient(leftX, topY, leftX, topY + panelH);
  leftGrad.addColorStop(0, "rgba(15, 38, 82, 0.72)");
  leftGrad.addColorStop(1, "rgba(10, 24, 56, 0.82)");
  ctx.fillStyle = leftGrad;
  ctx.fill();
  ctx.strokeStyle = top5.length ? "rgba(251, 191, 36, 0.80)" : "rgba(255, 255, 255, 0.32)";
  ctx.lineWidth = top5.length ? 2 : 1.4;
  ctx.stroke();
  ctx.restore();

  const lCx = leftX + leftW / 2;

  if (!top5.length) {
    drawCircularAvatar(ctx, lCx, topY + 165, 68, targetAv, target.displayName, 0, "#38bdf8", 4);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 24px ${FONT_BOLD}`;
    ctx.fillText("Belum Ada Duo VC", lCx, topY + 286);
    ctx.fillStyle = "rgba(219, 234, 254, 0.84)";
    ctx.font = `400 15.5px ${FONT_REGULAR}`;
    ctx.fillText("Yuk nongkrong bareng teman di voice channel", lCx, topY + 322);
    ctx.fillText("untuk mulai mencatat Voice Soulmate-mu!", lCx, topY + 346);
  } else {
    const best = top5[0];
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText("VOICE SOULMATE #1", lCx, topY + 40);

    drawCrown(ctx, lCx, topY + 72, 34, "#fbbf24");

    // Luminous bridge between avatars
    const avY = topY + 166;
    const bridge = ctx.createLinearGradient(lCx - 96, avY, lCx + 96, avY);
    bridge.addColorStop(0, "rgba(56, 189, 248, 0.5)");
    bridge.addColorStop(0.5, "rgba(251, 191, 36, 0.9)");
    bridge.addColorStop(1, "rgba(244, 114, 182, 0.5)");
    ctx.strokeStyle = bridge;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(lCx - 80, avY);
    ctx.lineTo(lCx + 80, avY);
    ctx.stroke();

    drawCircularAvatar(ctx, lCx - 82, avY, 56, targetAv, target.displayName, 0, "#38bdf8", 4);
    drawCircularAvatar(ctx, lCx + 82, avY, 56, partnerAvs[0], best.displayName, 1, "#fbbf24", 4);

    // Pair names
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 25px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, `${target.displayName} & ${best.displayName}`, leftW - 44), lCx, topY + 264);

    ctx.fillStyle = "rgba(203, 224, 255, 0.82)";
    ctx.font = `400 15px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, `@${best.username}`, leftW - 44), lCx, topY + 292);

    // Big Gold Duration Pill
    const dPillW = 280;
    const dPillX = lCx - dPillW / 2;
    const dPillY = topY + 324;
    drawRoundedRect(ctx, dPillX, dPillY, dPillW, 56, 16);
    ctx.fillStyle = "rgba(251, 191, 36, 0.20)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.68)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#fde047";
    ctx.font = `bold 26px ${FONT_BOLD}`;
    ctx.fillText(`${formatDurationId(best.totalMs)} BARENG`, lCx, dPillY + 29);

    // Live / Compatibility note
    const sharePct = totalVoiceMs > 0 ? Math.min(100, Math.round((best.totalMs / totalVoiceMs) * 100)) : 0;
    drawRoundedRect(ctx, leftX + 34, topY + 408, leftW - 68, 52, 14);
    ctx.fillStyle = best.isLive ? "rgba(34, 197, 94, 0.22)" : "rgba(255, 255, 255, 0.10)";
    ctx.fill();
    ctx.strokeStyle = best.isLive ? "rgba(134, 239, 172, 0.48)" : "rgba(255, 255, 255, 0.20)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = best.isLive ? "#bbf7d0" : "#e0f2fe";
    ctx.font = `600 15px ${FONT_SEMIBOLD}`;
    ctx.fillText(
      best.isLive
        ? "Sedang satu voice channel sekarang!"
        : `${sharePct}% dari total waktu voice kamu`,
      lCx,
      topY + 435
    );

    ctx.fillStyle = "rgba(219, 234, 254, 0.72)";
    ctx.font = `400 13px ${FONT_REGULAR}`;
    ctx.fillText("Terhitung otomatis saat nongkrong bareng di VC", lCx, topY + panelH - 32);
  }

  // 4. RIGHT COLUMN: Top 5 Partners List
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;
  const rowH = 98;
  const rowGap = 13.5;
  const maxMs = Math.max(1, top5[0]?.totalMs || 1);

  for (let i = 0; i < 5; i++) {
    const partner = top5[i];
    const rowY = topY + i * (rowH + rowGap);

    drawRoundedRect(ctx, rightX, rowY, rightW, rowH, 18);
    ctx.fillStyle = partner ? (i === 0 ? "rgba(15, 38, 82, 0.68)" : "rgba(12, 32, 68, 0.56)") : "rgba(12, 32, 68, 0.28)";
    ctx.fill();
    ctx.strokeStyle = i === 0 && partner
      ? "rgba(251, 191, 36, 0.65)"
      : (partner ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.14)");
    ctx.lineWidth = i === 0 && partner ? 1.5 : 1.1;
    ctx.stroke();

    const rBoxX = rightX + 18;
    const rBoxY = rowY + (rowH - 44) / 2;
    drawRoundedRect(ctx, rBoxX, rBoxY, 52, 44, 12);
    ctx.fillStyle = i === 0 && partner ? "rgba(251, 191, 36, 0.24)" : "rgba(255, 255, 255, 0.16)";
    ctx.fill();
    ctx.fillStyle = i === 0 && partner ? "#fde047" : (partner ? "#ffffff" : "rgba(255, 255, 255, 0.40)");
    ctx.font = `bold 20px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`#${i + 1}`, rBoxX + 26, rBoxY + 23);

    if (!partner) {
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(219, 234, 254, 0.45)";
      ctx.font = `400 16px ${FONT_REGULAR}`;
      ctx.fillText("Belum ada partner di peringkat ini...", rBoxX + 74, rowY + rowH / 2 + 1);
      continue;
    }

    const avX = rBoxX + 94;
    const avY = rowY + rowH / 2;
    drawCircularAvatar(ctx, avX, avY, 28, partnerAvs[i], partner.displayName, i + 1, i === 0 ? "#fbbf24" : "rgba(255, 255, 255, 0.70)", 2.5);

    const pW = 148;
    const pH = 44;
    const pX = rightX + rightW - pW - 18;
    const pY = rowY + (rowH - pH) / 2;

    const txtX = avX + 44;
    const maxNameW = Math.max(150, pX - txtX - 20);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 21px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, partner.displayName, maxNameW), txtX, rowY + 30);

    ctx.fillStyle = partner.isLive ? "#bbf7d0" : "rgba(219, 234, 254, 0.80)";
    ctx.font = `400 14px ${FONT_REGULAR}`;
    ctx.fillText(
      fitText(ctx, partner.isLive ? `@${partner.username}   •   Sedang VC bareng` : `@${partner.username}`, maxNameW),
      txtX,
      rowY + 54
    );

    // Subtle sky progress bar under username
    const barW = Math.min(260, maxNameW);
    const barH = 6;
    const barY = rowY + 72;
    drawRoundedRect(ctx, txtX, barY, barW, barH, 3);
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fill();

    const fillW = Math.max(12, Math.round((partner.totalMs / maxMs) * barW));
    drawRoundedRect(ctx, txtX, barY, fillW, barH, 3);
    const barGrad = ctx.createLinearGradient(txtX, 0, txtX + barW, 0);
    barGrad.addColorStop(0, i === 0 ? "#fbbf24" : "#38bdf8");
    barGrad.addColorStop(1, i === 0 ? "#fde047" : "#a5f3fc");
    ctx.fillStyle = barGrad;
    ctx.fill();

    // Duration Pill
    drawRoundedRect(ctx, pX, pY, pW, pH, 13);
    ctx.fillStyle = i === 0 ? "rgba(251, 191, 36, 0.22)" : "rgba(56, 189, 248, 0.24)";
    ctx.fill();
    ctx.strokeStyle = i === 0 ? "rgba(251, 191, 36, 0.55)" : "rgba(186, 230, 253, 0.45)";
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.fillStyle = i === 0 ? "#fde047" : "#ffffff";
    ctx.font = `bold 18.5px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.fillText(formatDurationId(partner.totalMs), pX + pW / 2, pY + pH / 2 + 1);
  }

  // Footer
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Gunakan fduo [@member] atau /duo untuk cek teman nongkrong VC", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Voice Duo Tracker  •  Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-voice-duo.jpg"
  });
}

module.exports = {
  createVoiceDuoCard,
  formatDurationId
};
