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
  if (bgLoaded) {
    return cachedBg;
  }

  bgLoaded = true;
  if (fs.existsSync(BG_PATH)) {
    try {
      cachedBg = await loadImage(BG_PATH);
    } catch (error) {
      console.error("[Leaderboard Card] Failed to load assets/mvp-bg.jpg:", error);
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

function fitText(ctx, text, maxWidth, fallback = "-") {
  const str = String(text || fallback);
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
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

async function loadAvatarImage(user) {
  if (!user || typeof user.displayAvatarURL !== "function") {
    return null;
  }

  const avatarUrl = user.displayAvatarURL({
    extension: "png",
    forceStatic: true,
    size: 256
  });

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

const AVATAR_GRADIENTS = [
  ["#38bdf8", "#6366f1"],
  ["#60a5fa", "#818cf8"],
  ["#f472b6", "#a855f7"],
  ["#2dd4bf", "#0ea5e9"],
  ["#fb7185", "#f97316"],
  ["#34d399", "#059669"],
  ["#a78bfa", "#ec4899"],
  ["#38bdf8", "#2563eb"],
  ["#f59e0b", "#ef4444"],
  ["#22d3ee", "#0284c7"]
];

function extractInitials(name) {
  const cleaned = String(name || "").replace(/[^a-zA-Z0-9\s]/g, "").trim();
  if (!cleaned) return "M";
  return cleaned
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "M";
}

function drawCircularAvatar(ctx, cx, cy, radius, image, fallbackName, gradientIndex, ringColor, ringWidth = 3.5) {
  ctx.save();
  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + ringWidth * 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = ringWidth;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (image) {
    ctx.drawImage(image, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    const colors = AVATAR_GRADIENTS[gradientIndex % AVATAR_GRADIENTS.length];
    const grad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(radius * 0.78)}px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(extractInitials(fallbackName), cx, cy + 1);
  }

  ctx.restore();
}

async function createLeaderboardCard(config = {}) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const entries = (config.entries || []).slice(0, 10);
  const avatars = await Promise.all(entries.map((entry) => loadAvatarImage(entry.user).catch(() => null)));

  // 1. Sky Background (same dreamy sky & clouds as MVP card)
  const bg = await getBackgroundImage();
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

  // 2. Soft sky atmospheric tint
  const atmos = ctx.createLinearGradient(0, 0, W, H);
  atmos.addColorStop(0.0, "rgba(10, 44, 96, 0.30)");
  atmos.addColorStop(0.5, "rgba(14, 58, 122, 0.14)");
  atmos.addColorStop(1.0, "rgba(10, 32, 74, 0.34)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  // Outer crisp white frame
  drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 3. Landscape Header
  drawSparkle(ctx, 50, 56, 8, 0.85);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText(
    fitText(ctx, `Murphy. | path of our own.   •   ${config.subtitle || "Leaderboard"}`, 800),
    68,
    56
  );

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, (config.kicker || config.title || "MURPHY LEADERBOARD").toUpperCase(), 780), 46, 96);
  ctx.restore();

  // Top-right Info Pill
  const sPillW = 310;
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
  ctx.fillText(fitText(ctx, (config.title || "LEADERBOARD").toUpperCase(), sPillW - 24), sPillX + sPillW / 2, sPillY + 19);
  ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText(
    fitText(ctx, `${entries.length} Entries  •  ${config.updatedLabel || "Live"}`, sPillW - 24),
    sPillX + sPillW / 2,
    sPillY + 39
  );

  const leftX = 46;
  const leftW = 528;
  const topY = 132;

  if (!entries.length) {
    const boxX = 120;
    const boxY = 210;
    const boxW = W - 240;
    const boxH = 340;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 26);
    ctx.fillStyle = "rgba(12, 32, 68, 0.62)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 30px ${FONT_BOLD}`;
    ctx.fillText(config.emptyTitle || "Belum ada data leaderboard.", W / 2, boxY + 135);

    ctx.fillStyle = "rgba(219, 234, 254, 0.90)";
    ctx.font = `400 19px ${FONT_REGULAR}`;
    ctx.fillText(config.emptySubtitle || "Board ini akan terisi otomatis.", W / 2, boxY + 188);
  } else {
    // 4. LEFT COLUMN: #1 Hero Card + #2/#3 Podium Cards
    const heroH = 278;
    ctx.save();
    drawRoundedRect(ctx, leftX, topY, leftW, heroH, 24);
    ctx.shadowColor = "rgba(10, 28, 64, 0.30)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    const heroGrad = ctx.createLinearGradient(leftX, topY, leftX + leftW, topY + heroH);
    heroGrad.addColorStop(0, "rgba(15, 38, 82, 0.72)");
    heroGrad.addColorStop(1, "rgba(10, 24, 56, 0.82)");
    ctx.fillStyle = heroGrad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(251, 191, 36, 0.82)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    const e1 = entries[0];
    const heroAvX = leftX + 102;
    const heroAvY = topY + 126;
    drawCrown(ctx, heroAvX, heroAvY - 74, 34, "#fbbf24");
    drawCircularAvatar(ctx, heroAvX, heroAvY, 58, avatars[0], e1.name, 0, "#fbbf24", 4.5);

    drawRoundedRect(ctx, heroAvX - 38, heroAvY + 46, 76, 26, 13);
    ctx.fillStyle = "#fbbf24";
    ctx.fill();
    ctx.fillStyle = "#1c1907";
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("#1 TOP", heroAvX, heroAvY + 59);

    const hInfoX = leftX + 186;
    const hInfoW = leftW - 210;
    ctx.textAlign = "left";
    ctx.fillStyle = "#fde047";
    ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
    ctx.fillText("RANK #1 LEADER", hInfoX, topY + 52);

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 29px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, e1.name, hInfoW), hInfoX, topY + 86);

    ctx.fillStyle = "rgba(203, 224, 255, 0.82)";
    ctx.font = `400 15.5px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, e1.handle || "", hInfoW), hInfoX, topY + 116);

    const scorePillW = Math.min(280, Math.max(200, hInfoW - 10));
    drawRoundedRect(ctx, hInfoX, topY + 140, scorePillW, 48, 14);
    ctx.fillStyle = "rgba(251, 191, 36, 0.20)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = "#fde047";
    ctx.font = `bold 22px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.fillText(fitText(ctx, e1.primary, scorePillW - 24), hInfoX + scorePillW / 2, topY + 165);

    drawRoundedRect(ctx, leftX + 22, topY + heroH - 54, leftW - 44, 36, 11);
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    ctx.fill();
    ctx.fillStyle = "#e0f2fe";
    ctx.font = `600 14.5px ${FONT_SEMIBOLD}`;
    ctx.textAlign = "center";
    ctx.fillText(fitText(ctx, e1.secondary || config.title || "Top #1", leftW - 72), leftX + leftW / 2, topY + heroH - 36);

    // #2 & #3 Cards
    const subY = topY + heroH + 16;
    const subH = 250;
    const subGap = 16;
    const subW = (leftW - subGap) / 2;

    const subSlots = [
      { idx: 1, rank: 2, x: leftX, ring: "#e2e8f0", badgeBg: "#e2e8f0", badgeText: "#0f172a", accent: "#f1f5f9" },
      { idx: 2, rank: 3, x: leftX + subW + subGap, ring: "#f59e0b", badgeBg: "#f59e0b", badgeText: "#1c1205", accent: "#fdba74" }
    ];

    for (const sc of subSlots) {
      const entry = entries[sc.idx];
      ctx.save();
      drawRoundedRect(ctx, sc.x, subY, subW, subH, 22);
      ctx.fillStyle = "rgba(14, 34, 72, 0.64)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();

      const cx = sc.x + subW / 2;
      if (!entry) {
        ctx.fillStyle = "rgba(219, 234, 254, 0.55)";
        ctx.font = `600 16px ${FONT_SEMIBOLD}`;
        ctx.textAlign = "center";
        ctx.fillText(`#${sc.rank} Kosong`, cx, subY + subH / 2);
        continue;
      }

      drawCircularAvatar(ctx, cx, subY + 58, 36, avatars[sc.idx], entry.name, sc.idx, sc.ring, 3.2);

      drawRoundedRect(ctx, cx - 24, subY + 84, 48, 22, 11);
      ctx.fillStyle = sc.badgeBg;
      ctx.fill();
      ctx.fillStyle = sc.badgeText;
      ctx.font = `bold 13px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(`#${sc.rank}`, cx, subY + 95);

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 19px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, entry.name, subW - 26), cx, subY + 128);

      ctx.fillStyle = "rgba(203, 224, 255, 0.80)";
      ctx.font = `400 13.5px ${FONT_REGULAR}`;
      ctx.fillText(fitText(ctx, entry.handle || "", subW - 26), cx, subY + 150);

      drawRoundedRect(ctx, sc.x + 20, subY + 168, subW - 40, 36, 11);
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = sc.accent;
      ctx.font = `bold 18px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, entry.primary, subW - 56), cx, subY + 187);

      ctx.fillStyle = "rgba(226, 238, 255, 0.86)";
      ctx.font = `400 12.5px ${FONT_REGULAR}`;
      ctx.fillText(fitText(ctx, entry.secondary || "", subW - 26), cx, subY + 225);
    }

    // 5. RIGHT COLUMN: Ranks #4 - #10
    const rightX = leftX + leftW + 20;
    const rightW = W - 46 - rightX;
    const rowH = 68;
    const rowGap = 11.3;

    for (let i = 3; i < 10; i++) {
      const entry = entries[i];
      const rowY = topY + (i - 3) * (rowH + rowGap);

      drawRoundedRect(ctx, rightX, rowY, rightW, rowH, 16);
      ctx.fillStyle = entry ? "rgba(12, 32, 68, 0.56)" : "rgba(12, 32, 68, 0.28)";
      ctx.fill();
      ctx.strokeStyle = entry ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.14)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const rBoxX = rightX + 14;
      const rBoxY = rowY + (rowH - 38) / 2;
      drawRoundedRect(ctx, rBoxX, rBoxY, 48, 38, 11);
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fill();
      ctx.fillStyle = entry ? "#ffffff" : "rgba(255, 255, 255, 0.45)";
      ctx.font = `bold 18px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${i + 1}`, rBoxX + 24, rBoxY + 19);

      if (!entry) {
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(219, 234, 254, 0.45)";
        ctx.font = `400 15px ${FONT_REGULAR}`;
        ctx.fillText("Menunggu peserta...", rBoxX + 68, rowY + rowH / 2 + 1);
        continue;
      }

      const avX = rBoxX + 78;
      const avY = rowY + rowH / 2;
      drawCircularAvatar(ctx, avX, avY, 22, avatars[i], entry.name, i, "rgba(255, 255, 255, 0.65)", 2.2);

      const pW = 156;
      const pH = 40;
      const pX = rightX + rightW - pW - 14;
      const pY = rowY + (rowH - pH) / 2;

      const txtX = avX + 34;
      const maxNameW = Math.max(140, pX - txtX - 16);
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 19px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, entry.name, maxNameW), txtX, rowY + 24);

      const subLine = [entry.handle, entry.secondary].filter(Boolean).join("   •   ");
      ctx.fillStyle = "rgba(219, 234, 254, 0.86)";
      ctx.font = `400 13.5px ${FONT_REGULAR}`;
      ctx.fillText(fitText(ctx, subLine, maxNameW), txtX, rowY + 47);

      drawRoundedRect(ctx, pX, pY, pW, pH, 12);
      ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
      ctx.fill();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 17px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(fitText(ctx, entry.primary, pW - 18), pX + pW / 2, pY + pH / 2 + 1);
    }
  }

  // 6. Clean Footer Strip
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${config.footerLeft || "Murphy"}  •  Auto-refresh setiap 1 jam`, 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText(`${config.footerRight || "Leaderboard Board"}  •  Murphy. | path of our own.`, W - 46, footY);

  const outputName = String(config.fileName || "murphy-leaderboard.jpg").replace(/\.png$/i, ".jpg");
  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: outputName
  });
}

module.exports = {
  createLeaderboardCard
};
