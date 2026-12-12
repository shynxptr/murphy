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
      console.error("[TopStreak Card] Failed to load mvp-bg.jpg:", err);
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

function formatUpdatedAt(timezone) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: timezone || "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date());
}

const AVATAR_GRADIENTS = [
  ["#38bdf8", "#6366f1"],
  ["#f472b6", "#a855f7"],
  ["#2dd4bf", "#0ea5e9"],
  ["#fb7185", "#f97316"],
  ["#34d399", "#059669"],
  ["#a78bfa", "#ec4899"]
];

function drawCircularAvatar(ctx, cx, cy, r, image, name, idx, ringColor, ringW = 3) {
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
    const colors = AVATAR_GRADIENTS[idx % AVATAR_GRADIENTS.length];
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(1, colors[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const letter = String(name || "M").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "M";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(r * 0.82)}px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + 1);
  }
  ctx.restore();
}

async function createStreakTopBoardCard({ guild, entries = [], timezone = "Asia/Jakarta", totalPairs = 0 }) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const top10 = entries.slice(0, 10);
  const flameAssets = [...new Set(top10.map((e) => e.tier?.assetFile).filter(Boolean))];
  const avatarUsers = top10.flatMap((e) => [e.leftUser, e.rightUser]);

  const [bg, ...loadedAssets] = await Promise.all([
    getBackgroundImage(),
    ...flameAssets.map((f) => loadTierFlameImage(f)),
    ...avatarUsers.map((u) => loadAvatarImage(u).catch(() => null))
  ]);

  const flameMap = new Map();
  flameAssets.forEach((f, idx) => flameMap.set(f, loadedAssets[idx]));

  const avatarMap = new Map();
  avatarUsers.forEach((u, idx) => {
    if (u?.id) avatarMap.set(u.id, loadedAssets[flameAssets.length + idx]);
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
  ctx.fillText("Murphy. | path of our own.   •   Top Pasangan Streak Server", 68, 56);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText("MURPHY TOP STREAK", 46, 96);
  ctx.restore();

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
  ctx.fillText(`TOTAL PAIR ${totalPairs}`, sPillX + sPillW / 2, sPillY + 19);
  ctx.fillStyle = "rgba(240, 249, 255, 0.92)";
  ctx.font = `600 13px ${FONT_SEMIBOLD}`;
  ctx.fillText(`Updated ${formatUpdatedAt(timezone)} WIB`, sPillX + sPillW / 2, sPillY + 39);

  const leftX = 46;
  const leftW = 528;
  const topY = 132;

  if (!top10.length) {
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
    ctx.fillText("Belum Ada Pasangan Streak Aktif", W / 2, boxY + 135);
    ctx.fillStyle = "rgba(219, 234, 254, 0.90)";
    ctx.font = `400 19px ${FONT_REGULAR}`;
    ctx.fillText("Mulai streak bareng partner pakai fstreak @user untuk masuk board ini!", W / 2, boxY + 188);
  } else {
    // #1 Hero Pair Card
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

    const e1 = top10[0];
    const flame1 = flameMap.get(e1.tier?.assetFile);
    const avY1 = topY + 92;
    drawCrown(ctx, leftX + leftW / 2, topY + 24, 32, "#fbbf24");
    drawCircularAvatar(ctx, leftX + leftW / 2 - 44, avY1, 42, avatarMap.get(e1.leftUser?.id), e1.leftName, 0, "#fbbf24", 3.8);
    drawCircularAvatar(ctx, leftX + leftW / 2 + 44, avY1, 42, avatarMap.get(e1.rightUser?.id), e1.rightName, 1, "#fbbf24", 3.8);

    // #1 pill between avatars
    drawRoundedRect(ctx, leftX + leftW / 2 - 36, avY1 + 28, 72, 24, 12);
    ctx.fillStyle = "#fbbf24";
    ctx.fill();
    ctx.fillStyle = "#1c1907";
    ctx.font = `bold 13px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("#1 PAIR", leftX + leftW / 2, avY1 + 40);

    // Pair names
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 23px ${FONT_BOLD}`;
    ctx.fillText(fitText(ctx, `${e1.leftName} & ${e1.rightName}`, leftW - 44), leftX + leftW / 2, topY + 162);

    // Big gold streak pill
    const pill1W = 240;
    const pill1X = leftX + (leftW - pill1W) / 2;
    const pill1Y = topY + 182;
    drawRoundedRect(ctx, pill1X, pill1Y, pill1W, 42, 13);
    ctx.fillStyle = "rgba(251, 191, 36, 0.20)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    if (flame1) {
      ctx.drawImage(flame1, pill1X + 24, pill1Y + 7, 28, 28);
    }
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 21px ${FONT_BOLD}`;
    ctx.textAlign = "center";
    ctx.fillText(`${e1.currentStreak || 0} HARI`, pill1X + pill1W / 2 + (flame1 ? 14 : 0), pill1Y + 22);

    // Bottom status bar inside hero
    const statusLabel1 = e1.completedToday ? "Nyala Hari Ini" : "Belum Nyala";
    ctx.fillStyle = e1.completedToday ? "#bbf7d0" : "#fecaca";
    ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
    ctx.fillText(`Best ${e1.bestStreak || 0} hari   •   ${statusLabel1}`, leftX + leftW / 2, topY + heroH - 24);

    // #2 & #3 Pair Cards
    const subY = topY + heroH + 16;
    const subH = 250;
    const subGap = 16;
    const subW = (leftW - subGap) / 2;

    const subSlots = [
      { idx: 1, rank: 2, x: leftX, ring: "#e2e8f0", badgeBg: "#e2e8f0", badgeText: "#0f172a", accent: "#f1f5f9" },
      { idx: 2, rank: 3, x: leftX + subW + subGap, ring: "#f59e0b", badgeBg: "#f59e0b", badgeText: "#1c1205", accent: "#fdba74" }
    ];

    for (const sc of subSlots) {
      const entry = top10[sc.idx];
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

      drawCircularAvatar(ctx, cx - 26, subY + 58, 28, avatarMap.get(entry.leftUser?.id), entry.leftName, sc.idx * 2, sc.ring, 2.8);
      drawCircularAvatar(ctx, cx + 26, subY + 58, 28, avatarMap.get(entry.rightUser?.id), entry.rightName, sc.idx * 2 + 1, sc.ring, 2.8);

      drawRoundedRect(ctx, cx - 24, subY + 80, 48, 22, 11);
      ctx.fillStyle = sc.badgeBg;
      ctx.fill();
      ctx.fillStyle = sc.badgeText;
      ctx.font = `bold 13px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(`#${sc.rank}`, cx, subY + 91);

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 17px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, `${entry.leftName} & ${entry.rightName}`, subW - 24), cx, subY + 126);

      const flame = flameMap.get(entry.tier?.assetFile);
      drawRoundedRect(ctx, sc.x + 24, subY + 152, subW - 48, 38, 11);
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (flame) {
        ctx.drawImage(flame, sc.x + 40, subY + 159, 24, 24);
      }
      ctx.fillStyle = sc.accent;
      ctx.font = `bold 18px ${FONT_BOLD}`;
      ctx.fillText(`${entry.currentStreak || 0} Hari`, cx + (flame ? 12 : 0), subY + 172);

      ctx.fillStyle = entry.completedToday ? "#bbf7d0" : "#fecaca";
      ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(
        `Best ${entry.bestStreak || 0}  •  ${entry.completedToday ? "Nyala" : "Belum"}`,
        cx,
        subY + 216
      );
    }

    // RIGHT COLUMN: #4 - #10 Pairs
    const rightX = leftX + leftW + 20;
    const rightW = W - 46 - rightX;
    const rowH = 68;
    const rowGap = 11.3;

    for (let i = 3; i < 10; i++) {
      const entry = top10[i];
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
        ctx.fillText("Menunggu pasangan...", rBoxX + 68, rowY + rowH / 2 + 1);
        continue;
      }

      const avY = rowY + rowH / 2;
      drawCircularAvatar(ctx, rBoxX + 74, avY, 19, avatarMap.get(entry.leftUser?.id), entry.leftName, i, "rgba(255, 255, 255, 0.65)", 2);
      drawCircularAvatar(ctx, rBoxX + 102, avY, 19, avatarMap.get(entry.rightUser?.id), entry.rightName, i + 3, "rgba(255, 255, 255, 0.65)", 2);

      const pW = 136;
      const pH = 40;
      const pX = rightX + rightW - pW - 14;
      const pY = rowY + (rowH - pH) / 2;

      const txtX = rBoxX + 134;
      const maxNameW = Math.max(120, pX - txtX - 14);
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 18px ${FONT_BOLD}`;
      ctx.fillText(fitText(ctx, `${entry.leftName} & ${entry.rightName}`, maxNameW), txtX, rowY + 24);

      ctx.fillStyle = entry.completedToday ? "#bbf7d0" : "#fecaca";
      ctx.font = `400 13px ${FONT_REGULAR}`;
      ctx.fillText(
        `Best ${entry.bestStreak || 0} hari   •   ${entry.completedToday ? "Nyala Hari Ini" : "Belum Nyala"}`,
        txtX,
        rowY + 47
      );

      drawRoundedRect(ctx, pX, pY, pW, pH, 12);
      ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
      ctx.fill();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const flame = flameMap.get(entry.tier?.assetFile);
      if (flame) {
        ctx.drawImage(flame, pX + 12, pY + 8, 24, 24);
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold 17.5px ${FONT_BOLD}`;
      ctx.textAlign = "center";
      ctx.fillText(`${entry.currentStreak || 0} Hari`, pX + pW / 2 + (flame ? 12 : 0), pY + pH / 2 + 1);
    }
  }

  // Footer
  const footY = H - 46;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Gunakan fstreak @partner untuk jaga streak harianmu", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Top Streak Board  •  Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-top-streak.jpg"
  });
}

module.exports = {
  createStreakTopBoardCard
};
