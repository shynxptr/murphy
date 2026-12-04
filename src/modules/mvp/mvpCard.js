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

const FONT_REGULAR = segoeRegular ? "Segoe UI" : "sans-serif";
const FONT_SEMIBOLD = segoeSemibold ? "Segoe UI Semibold" : (segoeBold ? "Segoe UI Bold" : "sans-serif");
const FONT_BOLD = segoeBold ? "Segoe UI Bold" : "sans-serif";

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
      console.error("[MVP Card] Failed to load assets/mvp-bg.jpg:", error);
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

function drawCrown(ctx, cx, cy, size, fill) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  const w = size;
  const h = size * 0.65;
  ctx.moveTo(-w * 0.5, h * 0.45);
  ctx.lineTo(-w * 0.58, -h * 0.25);
  ctx.lineTo(-w * 0.22, h * 0.05);
  ctx.lineTo(0, -h * 0.55);
  ctx.lineTo(w * 0.22, h * 0.05);
  ctx.lineTo(w * 0.58, -h * 0.25);
  ctx.lineTo(w * 0.5, h * 0.45);
  ctx.closePath();
  ctx.shadowColor = "rgba(251, 191, 36, 0.65)";
  ctx.shadowBlur = 12;
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
  ctx.stroke();
  ctx.restore();
}

function drawSparkle(ctx, x, y, r, alpha = 0.7) {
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

async function fetchAvatarImage(url) {
  if (!url) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await loadImage(buf);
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

function drawCircularAvatar(ctx, cx, cy, radius, image, fallbackName, gradientIndex, ringColor, ringWidth = 3) {
  ctx.save();
  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 14;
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

    const initials = String(fallbackName || "M")
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "M";

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(radius * 0.78)}px "${FONT_BOLD}"`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, cx, cy + 1);
  }

  ctx.restore();
}

function formatVoiceHours(voiceMinutes) {
  const hours = (Number(voiceMinutes) || 0) / 60;
  return `${hours.toFixed(1)}h`;
}

async function createMvpLeaderboardCard({
  entries = [],
  seasonNumber = 1,
  monthInSeason = 1,
  seasonRangeLabel = "7 Des – 7 Jan",
  subtitle = "Best Member of The Month",
  footerLeft = "Reset bulanan tiap periode  •  Gunakan /mvp untuk cek detail poinmu",
  footerRight = "",
  isPreSeason = false,
  isOffSeason = false,
  nextSeasonStartLabel = "",
  isSeasonMode = false
} = {}) {
  const W = 900;
  const listCount = Math.max(0, Math.min(7, entries.length - 3));
  const H = entries.length <= 3 ? 620 : 590 + listCount * 86 + 68;

  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  // 1. Sky Background
  const bg = await getBackgroundImage();
  if (bg) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const drawW = bg.width * scale;
    const drawH = bg.height * scale;
    ctx.drawImage(bg, (W - drawW) / 2, (H - drawH) / 2, drawW, drawH);
  } else {
    const fallbackBg = ctx.createLinearGradient(0, 0, 0, H);
    fallbackBg.addColorStop(0, "#1d4ed8");
    fallbackBg.addColorStop(1, "#60a5fa");
    ctx.fillStyle = fallbackBg;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Atmospheric overlay
  const atmos = ctx.createLinearGradient(0, 0, 0, H);
  atmos.addColorStop(0.0, "rgba(12, 42, 92, 0.34)");
  atmos.addColorStop(0.35, "rgba(14, 52, 110, 0.16)");
  atmos.addColorStop(0.72, "rgba(12, 34, 74, 0.24)");
  atmos.addColorStop(1.0, "rgba(10, 26, 58, 0.48)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  drawSparkle(ctx, 110, 95, 9, 0.75);
  drawSparkle(ctx, 795, 118, 11, 0.8);
  drawSparkle(ctx, 745, 72, 6, 0.55);
  drawSparkle(ctx, 155, 155, 5, 0.5);

  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 30);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 3. Header
  const pillW = 310;
  const pillH = 34;
  const pillX = (W - pillW) / 2;
  const pillY = 48;
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 17);
  ctx.fillStyle = "rgba(255, 255, 255, 0.20)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = `600 14px "${FONT_SEMIBOLD}"`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Murphy. | path of our own.", W / 2, pillY + pillH / 2 + 1);

  ctx.save();
  ctx.shadowColor = "rgba(8, 25, 58, 0.45)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 44px "${FONT_BOLD}"`;
  ctx.fillText("MURPHY VALUABLE PERSON", W / 2, 118);
  ctx.restore();

  ctx.fillStyle = "rgba(241, 248, 255, 0.94)";
  ctx.font = `600 18px "${FONT_SEMIBOLD}"`;
  ctx.fillText(subtitle, W / 2, 154);

  // Load avatars concurrently
  const top10 = entries.slice(0, 10);
  const avatarImages = await Promise.all(top10.map((entry) => fetchAvatarImage(entry.avatarUrl)));

  // Empty state / Pre-season state
  if (!top10.length) {
    const boxX = 80;
    const boxY = 230;
    const boxW = W - 160;
    const boxH = 240;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 24);
    ctx.fillStyle = "rgba(12, 32, 68, 0.56)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.30)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 24px "${FONT_BOLD}"`;
    ctx.textAlign = "center";
    ctx.fillText(
      isPreSeason
        ? "Season 1 Dimulai 7 Desember!"
        : isOffSeason
          ? `Off-Season (Jeda 2 Minggu) • Season ${seasonNumber} Segera Mulai!`
          : "Belum Ada Data MVP Bulan Ini",
      W / 2,
      boxY + 95
    );

    ctx.fillStyle = "rgba(219, 234, 254, 0.86)";
    ctx.font = `400 16px "${FONT_REGULAR}"`;
    ctx.fillText(
      isPreSeason
        ? "Kumpulkan poin dari Chat, Voice aktif, dan Streak harian."
        : isOffSeason
          ? `Season ${seasonNumber} resmi dibuka pada ${nextSeasonStartLabel || "segera"} (00:00 WIB).`
          : "Mulai aktif chat, voice, dan streak untuk masuk klasemen MVP!",
      W / 2,
      boxY + 135
    );
  } else {
    // 4. Top 3 Podium
    const podiumSlots = [
      { idx: 1, x: 52, y: 222, w: 244, h: 246, avatarR: 38, ring: "#e2e8f0", badgeBg: "rgba(226, 232, 240, 0.95)", badgeText: "#0f172a", accent: "#e2e8f0", isWinner: false },
      { idx: 0, x: 314, y: 192, w: 272, h: 276, avatarR: 46, ring: "#fbbf24", badgeBg: "#fbbf24", badgeText: "#1e1b0a", accent: "#fde047", isWinner: true },
      { idx: 2, x: 604, y: 234, w: 244, h: 234, avatarR: 36, ring: "#f59e0b", badgeBg: "rgba(245, 158, 11, 0.95)", badgeText: "#1e1306", accent: "#fdba74", isWinner: false }
    ];

    for (const slot of podiumSlots) {
      const entry = top10[slot.idx];
      const { x, y, w, h, avatarR, ring, badgeBg, badgeText, accent, isWinner } = slot;

      ctx.save();
      drawRoundedRect(ctx, x, y, w, h, 24);
      ctx.shadowColor = isWinner ? "rgba(251, 191, 36, 0.28)" : "rgba(10, 25, 60, 0.28)";
      ctx.shadowBlur = isWinner ? 28 : 18;
      ctx.shadowOffsetY = 8;
      const cardGrad = ctx.createLinearGradient(x, y, x, y + h);
      if (isWinner) {
        cardGrad.addColorStop(0, "rgba(18, 40, 84, 0.66)");
        cardGrad.addColorStop(1, "rgba(10, 24, 54, 0.78)");
      } else {
        cardGrad.addColorStop(0, "rgba(14, 34, 72, 0.56)");
        cardGrad.addColorStop(1, "rgba(10, 24, 52, 0.70)");
      }
      ctx.fillStyle = cardGrad;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.strokeStyle = isWinner ? "rgba(251, 191, 36, 0.72)" : "rgba(255, 255, 255, 0.34)";
      ctx.lineWidth = isWinner ? 2 : 1.2;
      ctx.stroke();
      ctx.restore();

      const cx = x + w / 2;
      if (!entry) {
        ctx.fillStyle = "rgba(219, 234, 254, 0.55)";
        ctx.font = `600 15px "${FONT_SEMIBOLD}"`;
        ctx.textAlign = "center";
        ctx.fillText(`#${slot.idx + 1} Kosong`, cx, y + h / 2);
        continue;
      }

      const avatarY = y + (isWinner ? 78 : 66);
      if (isWinner) {
        drawCrown(ctx, cx, y + 18, 30, "#fbbf24");
      }

      drawCircularAvatar(ctx, cx, avatarY, avatarR, avatarImages[slot.idx], entry.displayName, slot.idx, ring, isWinner ? 4 : 3);

      const rPillW = isWinner ? 54 : 44;
      const rPillH = 22;
      drawRoundedRect(ctx, cx - rPillW / 2, avatarY + avatarR - 11, rPillW, rPillH, 11);
      ctx.fillStyle = badgeBg;
      ctx.fill();
      ctx.fillStyle = badgeText;
      ctx.font = `bold 12px "${FONT_BOLD}"`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${slot.idx + 1}`, cx, avatarY + avatarR);

      const nameY = avatarY + avatarR + 28;
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isWinner ? 20 : 18}px "${FONT_BOLD}"`;
      ctx.fillText(fitText(ctx, entry.displayName, w - 28), cx, nameY);

      ctx.fillStyle = "rgba(203, 224, 255, 0.78)";
      ctx.font = `400 13px "${FONT_REGULAR}"`;
      ctx.fillText(fitText(ctx, entry.username ? `@${entry.username}` : "", w - 28), cx, nameY + 21);

      const scoreW = w - 44;
      const scoreH = 34;
      const scoreY = y + h - 68;
      drawRoundedRect(ctx, cx - scoreW / 2, scoreY, scoreW, scoreH, 12);
      ctx.fillStyle = isWinner ? "rgba(251, 191, 36, 0.22)" : "rgba(255, 255, 255, 0.12)";
      ctx.fill();
      ctx.strokeStyle = isWinner ? "rgba(251, 191, 36, 0.55)" : "rgba(255, 255, 255, 0.20)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.font = `bold 17px "${FONT_BOLD}"`;
      ctx.fillText(`${entry.totalPoints.toLocaleString("id-ID")} PTS`, cx, scoreY + scoreH / 2 + 1);

      ctx.fillStyle = "rgba(226, 238, 255, 0.82)";
      ctx.font = `400 11.5px "${FONT_REGULAR}"`;
      ctx.fillText(
        `Chat ${entry.chatMessages} • VC ${formatVoiceHours(entry.voiceMinutes)} • Strk ${entry.streakDays}d`,
        cx,
        y + h - 19
      );
    }

    // 5. Ranks #4 - #10
    const listX = 52;
    const listY = 492;
    const listW = W - 104;
    const rowH = 74;
    const rowGap = 12;
    const maxPoints = Math.max(1, top10[0].totalPoints);

    for (let i = 3; i < top10.length; i++) {
      const entry = top10[i];
      const rowY = listY + (i - 3) * (rowH + rowGap);

      ctx.save();
      drawRoundedRect(ctx, listX, rowY, listW, rowH, 18);
      ctx.fillStyle = "rgba(12, 32, 68, 0.50)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();

      const rankBoxX = listX + 16;
      const rankBoxY = rowY + (rowH - 36) / 2;
      drawRoundedRect(ctx, rankBoxX, rankBoxY, 44, 36, 11);
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.fill();
      ctx.fillStyle = "#e0f2fe";
      ctx.font = `bold 16px "${FONT_BOLD}"`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`#${i + 1}`, rankBoxX + 22, rankBoxY + 19);

      const avX = rankBoxX + 74;
      const avY = rowY + rowH / 2;
      drawCircularAvatar(ctx, avX, avY, 22, avatarImages[i], entry.displayName, i, "rgba(255, 255, 255, 0.55)", 2);

      const textX = avX + 36;
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 17px "${FONT_BOLD}"`;
      ctx.fillText(fitText(ctx, entry.displayName, 260), textX, rowY + 26);

      ctx.fillStyle = "rgba(219, 234, 254, 0.78)";
      ctx.font = `400 12.5px "${FONT_REGULAR}"`;
      ctx.fillText(
        `Chat ${entry.chatMessages}   •   Voice ${formatVoiceHours(entry.voiceMinutes)}   •   Streak ${entry.streakDays} hari`,
        textX,
        rowY + 49
      );

      const barW = 140;
      const barH = 7;
      const barX = listX + listW - 295;
      const barY = rowY + rowH / 2 - barH / 2;
      drawRoundedRect(ctx, barX, barY, barW, barH, 4);
      ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
      ctx.fill();

      const fillW = Math.max(12, Math.round((entry.totalPoints / maxPoints) * barW));
      drawRoundedRect(ctx, barX, barY, fillW, barH, 4);
      const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      barGrad.addColorStop(0, "#38bdf8");
      barGrad.addColorStop(1, "#a5f3fc");
      ctx.fillStyle = barGrad;
      ctx.fill();

      const ptsW = 122;
      const ptsH = 38;
      const ptsX = listX + listW - ptsW - 16;
      const ptsY = rowY + (rowH - ptsH) / 2;
      drawRoundedRect(ctx, ptsX, ptsY, ptsW, ptsH, 12);
      ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
      ctx.fill();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.40)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 15.5px "${FONT_BOLD}"`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${entry.totalPoints.toLocaleString("id-ID")} PTS`, ptsX + ptsW / 2, ptsY + ptsH / 2 + 1);
    }
  }

  // 6. Footer Bar
  const footX = 52;
  const footW = W - 104;
  const footY = H - 88;
  const footH = 44;
  drawRoundedRect(ctx, footX, footY, footW, footH, 14);
  ctx.fillStyle = "rgba(10, 26, 56, 0.54)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.stroke();

  drawSparkle(ctx, footX + 24, footY + footH / 2, 6, 0.9);
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `500 13px "${FONT_SEMIBOLD}"`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(footerLeft, footX + 40, footY + footH / 2 + 1);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(186, 230, 253, 0.92)";
  const rightLabel = footerRight || (
    isSeasonMode
      ? `Grand MVP • Season ${seasonNumber} (${seasonRangeLabel})`
      : `S${seasonNumber} • Month ${monthInSeason} (${seasonRangeLabel})`
  );
  ctx.fillText(rightLabel, footX + footW - 18, footY + footH / 2 + 1);

  const buffer = await canvas.encode("jpeg", 90);
  return new AttachmentBuilder(buffer, {
    name: "murphy-mvp-leaderboard.jpg"
  });
}

module.exports = {
  createMvpLeaderboardCard,
  warmupMvpCardBackground: getBackgroundImage
};

