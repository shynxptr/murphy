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
      console.error("[StaffMVPCard] Failed to load mvp-bg.jpg:", err);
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

function drawCrown(ctx, cx, cy, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(-20, 10);
  ctx.lineTo(-24, -10);
  ctx.lineTo(-10, 0);
  ctx.lineTo(0, -16);
  ctx.lineTo(10, 0);
  ctx.lineTo(24, -10);
  ctx.lineTo(20, 10);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -16, 0, 10);
  grad.addColorStop(0, "#fef08a");
  grad.addColorStop(1, "#f59e0b");
  ctx.fillStyle = grad;
  ctx.shadowColor = "rgba(251, 191, 36, 0.65)";
  ctx.shadowBlur = 12;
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

function drawCircularAvatar(ctx, cx, cy, r, image, name, ringColor, ringW = 4) {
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
    grad.addColorStop(0, "#38bdf8");
    grad.addColorStop(1, "#6366f1");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const letter = String(name || "S").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "S";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(r * 0.8)}px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + 2);
  }
  ctx.restore();
}

function drawGlassBox(ctx, x, y, w, h, radius = 22, borderColor = "rgba(255, 255, 255, 0.30)") {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(14, 34, 74, 0.64)");
  g.addColorStop(1, "rgba(10, 24, 54, 0.78)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

async function createStaffMvpBoardCard({
  entries = [],
  seasonNumber = 1,
  monthInSeason = 1,
  rangeLabel = "7 Des – 7 Jan",
  updatedLabel = ""
}) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const top10 = entries.slice(0, 10);
  const [bg, ...avatars] = await Promise.all([
    getBackgroundImage(),
    ...top10.map((entry) => fetchAvatar(entry.avatarUrl))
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
  atmos.addColorStop(0.0, "rgba(10, 44, 96, 0.32)");
  atmos.addColorStop(0.5, "rgba(14, 58, 122, 0.16)");
  atmos.addColorStop(1.0, "rgba(10, 30, 72, 0.40)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawSparkle(ctx, 52, 54, 8, 0.88);
  drawSparkle(ctx, W - 380, 56, 6, 0.55);

  // 2. Header
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText("Murphy. | path of our own.   •   Staff Performance", 70, 54);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("BEST STAFF OF THE MONTH", 46, 94);
  ctx.restore();

  // Top-right dynamic season pill
  const pillTop = `SEASON ${seasonNumber}  •  MONTH ${monthInSeason}`;
  const pillSub = updatedLabel ? `${rangeLabel}  •  ${updatedLabel}` : rangeLabel;
  ctx.font = `bold 13.5px ${FONT_BOLD}`;
  const w1 = ctx.measureText(pillTop).width;
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  const w2 = ctx.measureText(pillSub).width;
  const sPillW = Math.max(280, Math.ceil(Math.max(w1, w2)) + 48);
  const sPillH = 56;
  const sPillX = W - 46 - sPillW;
  const sPillY = 46;

  drawGlassBox(ctx, sPillX, sPillY, sPillW, sPillH, 16, "rgba(251, 191, 36, 0.55)");
  ctx.textAlign = "center";
  ctx.fillStyle = "#fde047";
  ctx.font = `bold 13.5px ${FONT_BOLD}`;
  ctx.fillText(pillTop, sPillX + sPillW / 2, sPillY + 19);
  ctx.fillStyle = "#e0f2fe";
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(pillSub, sPillX + sPillW / 2, sPillY + 39);

  // 3. Main Content Area (y=130..676)
  const topY = 130;
  const panelH = 546;
  const leftX = 46;
  const leftW = 410;
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;

  if (!top10.length) {
    drawGlassBox(ctx, leftX, topY, W - 92, panelH, 24);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 28px ${FONT_BOLD}`;
    ctx.fillText("Belum Ada Data Kinerja Staff Bulan Ini", W / 2, topY + panelH / 2 - 18);
    ctx.fillStyle = "rgba(219, 234, 254, 0.85)";
    ctx.font = `400 18px ${FONT_REGULAR}`;
    ctx.fillText("Poin otomatis tercatat dari Tiket, Rating fthanks, Chat, Voice, Moderasi & Kudos.", W / 2, topY + panelH / 2 + 22);
  } else {
    const leader = top10[0];
    const maxPts = Math.max(1, leader.totalPoints || 1);

    // LEFT COLUMN: #1 Best Staff Hero Card
    drawGlassBox(ctx, leftX, topY, leftW, panelH, 24, "rgba(251, 191, 36, 0.78)");
    const lCx = leftX + leftW / 2;

    drawCrown(ctx, lCx, topY + 42, 1.05);
    drawCircularAvatar(ctx, lCx, topY + 136, 68, avatars[0], leader.displayName, "#fbbf24", 4.5);

    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 13px ${FONT_BOLD}`;
    ctx.fillText("#1 BEST STAFF SEMENTARA", lCx, topY + 226);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 27px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, leader.displayName, leftW - 44), lCx, topY + 258);

    ctx.fillStyle = "rgba(203, 224, 255, 0.84)";
    ctx.font = `400 15px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, `@${leader.username}`, leftW - 44), lCx, topY + 286);

    // Big Points Box
    drawRoundedRect(ctx, leftX + 30, topY + 312, leftW - 60, 64, 16);
    ctx.fillStyle = "rgba(251, 191, 36, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.62)";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.fillStyle = "#fef08a";
    ctx.font = `bold 32px ${FONT_BOLD}`;
    ctx.fillText(`${leader.totalPoints.toLocaleString("id-ID")} PTS`, lCx, topY + 345);

    // 2x2 Mini Breakdown Grid for #1
    const mGap = 12;
    const mW = (leftW - 60 - mGap) / 2;
    const mH = 60;
    const mStartY = topY + 394;

    const avgRatingText = leader.ratingsCount > 0
      ? `${(leader.ratingStarsSum / leader.ratingsCount).toFixed(1)}/5 (${leader.ratingsCount})`
      : "0 rating";
    const voiceHours = ((leader.voiceMinutes || 0) / 60).toFixed(1);

    const metrics = [
      { x: leftX + 30, y: mStartY, label: "TIKET & RATING", val: `${leader.ticketsHandled} tiket • ${avgRatingText}`, color: "#38bdf8" },
      { x: leftX + 30 + mW + mGap, y: mStartY, label: "CHAT & VOICE", val: `${leader.chatMessages} chat • ${voiceHours}j`, color: "#c084fc" },
      { x: leftX + 30, y: mStartY + mH + mGap, label: "MODERASI", val: `${leader.modActions} aksi`, color: "#fb923c" },
      { x: leftX + 30 + mW + mGap, y: mStartY + mH + mGap, label: "KUDOS & BONUS", val: `${leader.kudosCount} kudos • ${leader.bonusPoints >= 0 ? "+" : ""}${leader.bonusPoints}`, color: "#4ade80" }
    ];

    for (const m of metrics) {
      drawRoundedRect(ctx, m.x, m.y, mW, mH, 13);
      ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.fillStyle = m.color;
      ctx.font = `bold 10.5px ${FONT_BOLD}`;
      ctx.fillText(m.label, m.x + 12, m.y + 19);

      ctx.fillStyle = "#ffffff";
      ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, m.val, mW - 22), m.x + 12, m.y + 42);
    }

    // RIGHT COLUMN: Ranks #2 to #10
    drawGlassBox(ctx, rightX, topY, rightW, panelH, 24, "rgba(255, 255, 255, 0.28)");

    const rest = top10.slice(1);
    if (!rest.length) {
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(219, 234, 254, 0.80)";
      ctx.font = `600 18px ${FONT_SEMIBOLD}`;
      ctx.fillText("Menunggu staff lainnya masuk klasemen...", rightX + rightW / 2, topY + panelH / 2);
    } else {
      const padX = 20;
      const padY = 18;
      const rowGap = 8;
      const maxRows = 9;
      const rowH = Math.floor((panelH - padY * 2 - rowGap * (maxRows - 1)) / maxRows);

      rest.forEach((entry, idx) => {
        const rank = idx + 2;
        const ry = topY + padY + idx * (rowH + rowGap);
        const rx = rightX + padX;
        const rw = rightW - padX * 2;

        drawRoundedRect(ctx, rx, ry, rw, rowH, 13);
        ctx.fillStyle = rank <= 3 ? "rgba(56, 189, 248, 0.16)" : "rgba(255, 255, 255, 0.08)";
        ctx.fill();
        ctx.strokeStyle = rank === 2
          ? "rgba(226, 232, 240, 0.45)"
          : (rank === 3 ? "rgba(251, 146, 60, 0.45)" : "rgba(255, 255, 255, 0.14)");
        ctx.lineWidth = 1;
        ctx.stroke();

        // Rank badge
        const rankColor = rank === 2 ? "#e2e8f0" : (rank === 3 ? "#fdba74" : "#bae6fd");
        ctx.textAlign = "center";
        ctx.fillStyle = rankColor;
        ctx.font = `bold 16px ${FONT_BOLD}`;
        ctx.fillText(`#${rank}`, rx + 26, ry + rowH / 2);

        // Avatar
        const avR = Math.min(18, Math.floor((rowH - 10) / 2));
        drawCircularAvatar(ctx, rx + 66, ry + rowH / 2, avR, avatars[idx + 1], entry.displayName, rankColor, 2);

        // Name & breakdown sub
        const textX = rx + 98;
        const ptsPillW = 114;
        const barW = 110;
        const barX = rx + rw - ptsPillW - barW - 26;
        const nameMaxW = Math.max(120, barX - textX - 14);

        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold 15.5px ${FONT_BOLD}`;
        ctx.fillText(fitText(ctx, entry.displayName, nameMaxW), textX, ry + rowH * 0.36);

        const vh = ((entry.voiceMinutes || 0) / 60).toFixed(1);
        const subText = `Tiket ${entry.ticketsHandled} • Rate ${entry.ratingsCount} • Mod ${entry.modActions} • VC ${vh}j • Chat ${entry.chatMessages}`;
        ctx.fillStyle = "rgba(203, 224, 255, 0.80)";
        ctx.font = `400 11.5px ${FONT_REGULAR}`;
        ctx.fillText(fitText(ctx, subText, nameMaxW), textX, ry + rowH * 0.72);

        // Progress bar
        const ratio = Math.max(0.06, Math.min(1, (entry.totalPoints || 0) / maxPts));
        drawRoundedRect(ctx, barX, ry + rowH / 2 - 4, barW, 8, 4);
        ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
        ctx.fill();
        drawRoundedRect(ctx, barX, ry + rowH / 2 - 4, Math.max(8, barW * ratio), 8, 4);
        ctx.fillStyle = rank <= 3 ? "#38bdf8" : "#7dd3fc";
        ctx.fill();

        // Points pill
        const px = rx + rw - ptsPillW - 10;
        drawRoundedRect(ctx, px, ry + 7, ptsPillW, rowH - 14, 10);
        ctx.fillStyle = "rgba(14, 34, 74, 0.65)";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold 14px ${FONT_BOLD}`;
        ctx.fillText(`${entry.totalPoints.toLocaleString("id-ID")} PTS`, px + ptsPillW / 2, ry + rowH / 2);
      });
    }
  }

  // 4. Footer
  const footY = H - 38;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.fillText("Khusus Staff/Admin (Owner dikecualikan)  •  Reset bulanan tiap tanggal 7", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-best-staff.jpg"
  });
}

module.exports = {
  createStaffMvpBoardCard
};
