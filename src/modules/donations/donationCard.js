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
      console.error("[Donation Card] Failed to load mvp-bg.jpg:", err);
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

function wrapTextLines(ctx, value, maxWidth, maxLines = 3) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines - 1) {
          const rest = [word, ...words.slice(words.indexOf(word) + 1)].join(" ");
          lines.push(fitText(ctx, rest, maxWidth));
          return lines;
        }
      }
      current = ctx.measureText(word).width > maxWidth ? fitText(ctx, word, maxWidth) : word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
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
  ctx.shadowColor = "rgba(251, 191, 36, 0.7)";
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

function drawCircularAvatar(ctx, cx, cy, r, image, name, ringColor, ringW = 4.5) {
  ctx.save();
  ctx.shadowColor = ringColor;
  ctx.shadowBlur = 18;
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
    const letter = String(name || "M").replace(/[^a-zA-Z0-9]/g, "").charAt(0).toUpperCase() || "M";
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${Math.round(r * 0.82)}px ${FONT_BOLD}`;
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

function formatRupiah(amount) {
  return `Rp ${new Intl.NumberFormat("id-ID").format(Math.max(0, Math.round(Number(amount) || 0)))}`;
}

const SOURCE_LABELS = {
  saweria: "SAWERIA",
  trakteer: "TRAKTEER",
  bagibagi: "BAGIBAGI",
  sociabuzz: "SOCIABUZZ",
  webhook: "WEBHOOK DONATE",
  manual: "DIRECT DONATION",
  test: "PREVIEW MODE"
};

async function createDonationCard({
  donorName = "Donatur Murphy",
  donorHandle = "",
  avatarUrl = "",
  amount = 0,
  totalAmount = 0,
  rank = null,
  isNewLeader = false,
  gapToFirst = 0,
  isLinkedMember = false,
  note = "",
  dateLabel = "",
  source = "manual"
}) {
  const W = 1280;
  const H = 680;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, avatarImg] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(avatarUrl)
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
  atmos.addColorStop(1.0, "rgba(10, 30, 72, 0.38)");
  ctx.fillStyle = atmos;
  ctx.fillRect(0, 0, W, H);

  drawRoundedRect(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.strokeStyle = isNewLeader ? "rgba(251, 191, 36, 0.55)" : "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Ambient sparkles
  drawSparkle(ctx, 52, 54, 8, 0.9);
  drawSparkle(ctx, W - 64, 152, 6, 0.55);
  drawSparkle(ctx, 412, 600, 5, 0.5);

  // 2. Header
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText("Murphy. | path of our own.   •   Donation Feed", 70, 54);

  ctx.save();
  ctx.shadowColor = isNewLeader ? "rgba(245, 158, 11, 0.45)" : "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = isNewLeader ? "#fef08a" : "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText(isNewLeader ? "NEW #1 TOP DONATUR!" : "TERIMA KASIH DONATUR!", 46, 94);
  ctx.restore();

  // Top-right subtle source & date badge
  const sourceKey = String(source || "manual").toLowerCase();
  const sourceLabel = SOURCE_LABELS[sourceKey] || sourceKey.toUpperCase();
  const badgeText = dateLabel ? `${sourceLabel}  •  ${dateLabel}` : sourceLabel;
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  const badgeW = Math.max(190, ctx.measureText(badgeText).width + 38);
  const badgeX = W - 46 - badgeW;
  const badgeY = 52;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, 38, 19);
  ctx.fillStyle = "rgba(14, 34, 74, 0.56)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#e0f2fe";
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + 19);

  // 3. LEFT COLUMN: Donor Spotlight (x=46, y=132, w=390, h=480)
  const leftX = 46;
  const topY = 132;
  const leftW = 390;
  const panelH = 480;

  drawGlassBox(
    ctx,
    leftX,
    topY,
    leftW,
    panelH,
    24,
    isNewLeader ? "rgba(251, 191, 36, 0.78)" : "rgba(56, 189, 248, 0.55)"
  );

  const lCx = leftX + leftW / 2;

  if (rank === 1) {
    drawCrown(ctx, lCx, topY + 46, 1.05);
  }

  const avatarY = rank === 1 ? topY + 148 : topY + 132;
  drawCircularAvatar(
    ctx,
    lCx,
    avatarY,
    76,
    avatarImg,
    donorName,
    rank === 1 ? "#fbbf24" : "#38bdf8",
    5
  );

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 28px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, donorName, leftW - 44), lCx, avatarY + 114);

  if (donorHandle) {
    ctx.fillStyle = "rgba(203, 224, 255, 0.84)";
    ctx.font = `400 16px ${FONT_REGULAR}`;
    ctx.fillText(fitText(ctx, donorHandle, leftW - 44), lCx, avatarY + 144);
  }

  // Rank Badge Box inside Left Panel
  const rankBoxY = topY + panelH - 122;
  drawRoundedRect(ctx, leftX + 26, rankBoxY, leftW - 52, 92, 18);
  ctx.fillStyle = rank === 1 ? "rgba(251, 191, 36, 0.20)" : "rgba(56, 189, 248, 0.16)";
  ctx.fill();
  ctx.strokeStyle = rank === 1 ? "rgba(251, 191, 36, 0.65)" : "rgba(56, 189, 248, 0.50)";
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.fillStyle = rank === 1 ? "#fde047" : "#bae6fd";
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  ctx.fillText("STATUS LEADERBOARD", lCx, rankBoxY + 24);

  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 24px ${FONT_BOLD}`;
  const rankTitle = isLinkedMember && rank
    ? `TOP #${rank} DONATUR`
    : "SUPPORTER MURPHY";
  ctx.fillText(rankTitle, lCx, rankBoxY + 56);

  ctx.fillStyle = "rgba(224, 242, 254, 0.86)";
  ctx.font = `400 13px ${FONT_REGULAR}`;
  const rankSub = isLinkedMember && rank
    ? (rank === 1 ? "Memimpin Klasemen Top Donatur" : `Selisih ${formatRupiah(gapToFirst)} ke #1`)
    : "Terima kasih atas dukungannya";
  ctx.fillText(fitText(ctx, rankSub, leftW - 76), lCx, rankBoxY + 79);

  // 4. RIGHT COLUMN: Donation Details & Message (x=458, y=132, w=776, h=480)
  const rightX = leftX + leftW + 22;
  const rightW = W - 46 - rightX;

  // Top Right Box: Nominal Donasi + Total Akumulasi
  const amtBoxH = 228;
  drawGlassBox(ctx, rightX, topY, rightW, amtBoxH, 24, "rgba(251, 191, 36, 0.62)");

  // Subtle gold glow pill top-left inside box
  ctx.textAlign = "left";
  ctx.fillStyle = "#fde047";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.fillText("NOMINAL DONASI DITERIMA", rightX + 30, topY + 38);

  ctx.save();
  ctx.shadowColor = "rgba(251, 191, 36, 0.35)";
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 58px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, formatRupiah(amount), rightW - 60), rightX + 30, topY + 102);
  ctx.restore();

  // Divider line
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rightX + 30, topY + 148);
  ctx.lineTo(rightX + rightW - 30, topY + 148);
  ctx.stroke();

  // Two mini metric pills at bottom of top box
  ctx.fillStyle = "rgba(186, 230, 253, 0.85)";
  ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
  ctx.fillText(isLinkedMember ? "TOTAL AKUMULASI DI LEADERBOARD" : "KONTRIBUSI SERVER", rightX + 30, topY + 174);

  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 22px ${FONT_BOLD}`;
  ctx.fillText(
    isLinkedMember ? formatRupiah(totalAmount) : "Mendukung perkembangan Murphy",
    rightX + 30,
    topY + 201
  );

  // Right-aligned rank tag in top box if linked
  if (isLinkedMember && rank) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#fde047";
    ctx.font = `bold 18px ${FONT_BOLD}`;
    ctx.fillText(`Peringkat #${rank}`, rightX + rightW - 30, topY + 196);
  }

  // Bottom Right Box: Pesan / Catatan Donatur
  const msgY = topY + amtBoxH + 20;
  const msgH = panelH - amtBoxH - 20;
  drawGlassBox(ctx, rightX, msgY, rightW, msgH, 24, "rgba(255, 255, 255, 0.30)");

  ctx.textAlign = "left";
  ctx.fillStyle = "#bae6fd";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.fillText("PESAN / CATATAN DONATUR", rightX + 30, msgY + 36);

  // Quote inner frosted box
  drawRoundedRect(ctx, rightX + 26, msgY + 58, rightW - 52, msgH - 84, 16);
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Accent vertical quote bar
  drawRoundedRect(ctx, rightX + 42, msgY + 76, 4, msgH - 120, 2);
  ctx.fillStyle = "#38bdf8";
  ctx.fill();

  const messageText = String(note || "").trim()
    || "Terima kasih banyak atas dukungannya! Kontribusi kamu bikin Murphy terus berkembang.";

  ctx.fillStyle = "#f0f9ff";
  ctx.font = `600 22px ${FONT_SEMIBOLD}`;
  const lines = wrapTextLines(ctx, `"${messageText}"`, rightW - 110, 3);
  const lineH = 34;
  const startY = msgY + 58 + (msgH - 84) / 2 - ((lines.length - 1) * lineH) / 2;

  lines.forEach((line, idx) => {
    ctx.fillText(line, rightX + 62, startY + idx * lineH);
  });

  // 5. Footer
  const footY = H - 38;
  ctx.fillStyle = "rgba(240, 249, 255, 0.90)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.fillText("Klik tombol di bawah untuk cek klasemen Leaderboard Top Donatur", 46, footY);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-donation-announce.jpg"
  });
}

module.exports = {
  createDonationCard,
  formatRupiah
};
