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
      console.error("[FamilyCard] Failed to load mvp-bg.jpg:", err);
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

function wrapTextLines(ctx, value, maxWidth, maxLines = 2) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const lines = [];
  let current = "";

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines - 1) {
          const rest = words.slice(i).join(" ");
          lines.push(fitText(ctx, rest, maxWidth));
          return lines;
        }
      }
      current = ctx.measureText(word).width > maxWidth ? fitText(ctx, word, maxWidth) : word;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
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

function drawHeart(ctx, cx, cy, size, fillStart = "#fb7185", fillEnd = "#f43f5e") {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  const s = size;
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 0.9, -s * 0.35, -s * 0.95, -s * 1.05, -s * 0.42, -s * 1.05);
  ctx.bezierCurveTo(-s * 0.12, -s * 1.05, 0, -s * 0.72, 0, -s * 0.56);
  ctx.bezierCurveTo(0, -s * 0.72, s * 0.12, -s * 1.05, s * 0.42, -s * 1.05);
  ctx.bezierCurveTo(s * 0.95, -s * 1.05, s * 0.9, -s * 0.35, 0, s * 0.35);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -s, 0, s * 0.4);
  grad.addColorStop(0, fillStart);
  grad.addColorStop(1, fillEnd);
  ctx.shadowColor = "rgba(244, 63, 94, 0.65)";
  ctx.shadowBlur = 16;
  ctx.fillStyle = grad;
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

function drawCircularAvatar(ctx, cx, cy, r, image, name, colors, ringColor, ringW = 4) {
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

function drawSkyBackdrop(ctx, bg, W, H) {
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
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/**
 * Couple / Bestie Sky Glassmorphism Card (1280x740)
 */
async function createCoupleCard({
  leftUser,
  rightUser,
  isBestie = false,
  daysTogether = 1,
  sinceLabel = "",
  voiceDurationLabel = "0m",
  streakCurrent = 0,
  streakBest = 0,
  bio = ""
}) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const [bg, leftAv, rightAv] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(leftUser.avatarUrl),
    fetchAvatar(rightUser.avatarUrl)
  ]);

  drawSkyBackdrop(ctx, bg, W, H);
  drawSparkle(ctx, 52, 54, 8, 0.88);
  drawSparkle(ctx, W - 70, 148, 6, 0.55);

  // Header
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText(
    isBestie
      ? "Murphy. | path of our own.   •   Bestie Bond"
      : "Murphy. | path of our own.   •   Relationship Card",
    70,
    54
  );

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 38px ${FONT_BOLD}`;
  ctx.fillText(isBestie ? "MURPHY BESTIE" : "MURPHY COUPLE", 46, 94);
  ctx.restore();

  // Top-right dynamic date badge
  const badgeText = sinceLabel
    ? `${isBestie ? "BESTIE SEJAK" : "RESMI SEJAK"}  •  ${sinceLabel}`
    : (isBestie ? "BESTIE BOND" : "OFFICIAL COUPLE");
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  const badgeW = Math.max(220, Math.ceil(ctx.measureText(badgeText).width) + 44);
  const badgeX = W - 46 - badgeW;
  drawGlassBox(
    ctx,
    badgeX,
    50,
    badgeW,
    40,
    20,
    isBestie ? "rgba(56, 189, 248, 0.65)" : "rgba(244, 114, 182, 0.70)"
  );
  ctx.textAlign = "center";
  ctx.fillStyle = isBestie ? "#bae6fd" : "#fbcfe8";
  ctx.fillText(badgeText, badgeX + badgeW / 2, 70);

  // Main Couple Hero Glass Panel
  const heroX = 46;
  const heroY = 132;
  const heroW = W - 92;
  const heroH = 340;
  drawGlassBox(
    ctx,
    heroX,
    heroY,
    heroW,
    heroH,
    26,
    isBestie ? "rgba(56, 189, 248, 0.65)" : "rgba(244, 114, 182, 0.72)"
  );

  const leftCx = W / 2 - 285;
  const rightCx = W / 2 + 285;
  const avY = heroY + 132;

  // Glowing bridge line
  const bridgeGrad = ctx.createLinearGradient(leftCx, avY, rightCx, avY);
  bridgeGrad.addColorStop(0, "rgba(56, 189, 248, 0.25)");
  bridgeGrad.addColorStop(0.5, isBestie ? "rgba(251, 191, 36, 0.90)" : "rgba(244, 114, 182, 0.95)");
  bridgeGrad.addColorStop(1, "rgba(192, 132, 252, 0.25)");
  ctx.strokeStyle = bridgeGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(leftCx + 84, avY);
  ctx.lineTo(rightCx - 84, avY);
  ctx.stroke();

  // Center emblem (Heart for Couple, Sparkle for Bestie)
  if (isBestie) {
    drawSparkle(ctx, W / 2, avY, 34, 0.95);
  } else {
    drawHeart(ctx, W / 2, avY + 14, 34, "#f472b6", "#e11d48");
  }

  // Avatars
  drawCircularAvatar(
    ctx,
    leftCx,
    avY,
    78,
    leftAv,
    leftUser.displayName,
    ["#38bdf8", "#6366f1"],
    isBestie ? "#38bdf8" : "#f472b6",
    5
  );
  drawCircularAvatar(
    ctx,
    rightCx,
    avY,
    78,
    rightAv,
    rightUser.displayName,
    ["#f472b6", "#a855f7"],
    isBestie ? "#fbbf24" : "#fb7185",
    5
  );

  // Names under avatars
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 27px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, leftUser.displayName, 310), leftCx, avY + 114);
  ctx.fillText(fitText(ctx, rightUser.displayName, 310), rightCx, avY + 114);

  ctx.fillStyle = "rgba(203, 224, 255, 0.84)";
  ctx.font = `400 15.5px ${FONT_REGULAR}`;
  ctx.fillText(fitText(ctx, `@${leftUser.username}`, 290), leftCx, avY + 144);
  ctx.fillText(fitText(ctx, `@${rightUser.username}`, 290), rightCx, avY + 144);

  // Center Days Pill
  const daysText = `${daysTogether.toLocaleString("id-ID")} HARI BERSAMA`;
  ctx.font = `bold 24px ${FONT_BOLD}`;
  const dPillW = Math.max(250, Math.ceil(ctx.measureText(daysText).width) + 64);
  const dPillX = (W - dPillW) / 2;
  const dPillY = heroY + 232;
  drawRoundedRect(ctx, dPillX, dPillY, dPillW, 56, 18);
  ctx.fillStyle = isBestie ? "rgba(56, 189, 248, 0.22)" : "rgba(244, 114, 182, 0.22)";
  ctx.fill();
  ctx.strokeStyle = isBestie ? "rgba(56, 189, 248, 0.70)" : "rgba(244, 114, 182, 0.75)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = isBestie ? "#bae6fd" : "#fbcfe8";
  ctx.fillText(daysText, W / 2, dPillY + 29);

  // Bottom 3-Column Metrics Row (y=492, h=180)
  const bY = 492;
  const bH = 180;
  const gap = 18;
  const colW = (W - 92 - gap * 2) / 3;

  // Box 1: Voice Duo
  drawGlassBox(ctx, 46, bY, colW, bH, 22, "rgba(56, 189, 248, 0.45)");
  ctx.textAlign = "left";
  ctx.fillStyle = "#bae6fd";
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText("VOICE DUO BARENG", 46 + 24, bY + 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 36px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, voiceDurationLabel, colW - 48), 46 + 24, bY + 94);
  ctx.fillStyle = "rgba(219, 234, 254, 0.80)";
  ctx.font = `400 14.5px ${FONT_REGULAR}`;
  ctx.fillText("Total waktu nongkrong di VC", 46 + 24, bY + 138);

  // Box 2: Streak
  const b2X = 46 + colW + gap;
  drawGlassBox(ctx, b2X, bY, colW, bH, 22, "rgba(251, 191, 36, 0.50)");
  ctx.fillStyle = "#fde047";
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText("DAILY STREAK BERDUA", b2X + 24, bY + 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 36px ${FONT_BOLD}`;
  ctx.fillText(`${streakCurrent} Hari`, b2X + 24, bY + 94);
  ctx.fillStyle = "rgba(254, 240, 138, 0.85)";
  ctx.font = `400 14.5px ${FONT_REGULAR}`;
  ctx.fillText(streakBest > 0 ? `Rekor terbaik: ${streakBest} hari` : "Yuk mulai streak pakai fstreak!", b2X + 24, bY + 138);

  // Box 3: Bio / Quote
  const b3X = b2X + colW + gap;
  drawGlassBox(ctx, b3X, bY, colW, bH, 22, "rgba(244, 114, 182, 0.45)");
  ctx.fillStyle = "#fbcfe8";
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText(isBestie ? "CATATAN BESTIE" : "COUPLE QUOTE", b3X + 24, bY + 34);

  const quoteText = String(bio || "").trim()
    || (isBestie ? "Partner nongkrong & cerita paling asik di Murphy!" : "Set bio kalian pakai fcouplebio <teks>!");
  ctx.fillStyle = "#f0f9ff";
  ctx.font = `600 17.5px ${FONT_SEMIBOLD}`;
  const lines = wrapTextLines(ctx, `"${quoteText}"`, colW - 48, 3);
  lines.forEach((line, idx) => {
    ctx.fillText(line, b3X + 24, bY + 76 + idx * 28);
  });

  // Footer
  const footY = H - 36;
  ctx.fillStyle = "rgba(240, 249, 255, 0.88)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.fillText("Gunakan fmarry, fbestie, fadopt, ffamily untuk membangun pohon keluargamu", 46, footY);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: isBestie ? "murphy-bestie.jpg" : "murphy-couple.jpg"
  });
}

/**
 * Visual 3-Tier Family Tree Sky Glassmorphism Card (1280x740)
 */
async function createFamilyTreeCard({
  target,
  parents = [],
  partners = [],
  besties = [],
  siblings = [],
  children = []
}) {
  const W = 1280;
  const H = 740;
  const canvas = new Canvas(W, H);
  const ctx = canvas.getContext("2d");

  const visibleParents = parents.slice(0, 4);
  const visiblePartners = partners.slice(0, 3);
  const visibleChildren = children.slice(0, 6);

  const [bg, targetAv, ...otherAvatars] = await Promise.all([
    getBackgroundImage(),
    fetchAvatar(target.avatarUrl),
    ...visibleParents.map((p) => fetchAvatar(p.avatarUrl)),
    ...visiblePartners.map((p) => fetchAvatar(p.avatarUrl)),
    ...visibleChildren.map((c) => fetchAvatar(c.avatarUrl))
  ]);

  const parentAvs = otherAvatars.slice(0, visibleParents.length);
  const partnerAvs = otherAvatars.slice(visibleParents.length, visibleParents.length + visiblePartners.length);
  const childAvs = otherAvatars.slice(visibleParents.length + visiblePartners.length);

  drawSkyBackdrop(ctx, bg, W, H);
  drawSparkle(ctx, 52, 54, 8, 0.88);

  // Header
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(240, 249, 255, 0.94)";
  ctx.font = `600 15px ${FONT_SEMIBOLD}`;
  ctx.fillText("Murphy. | path of our own.   •   Family Tree", 70, 54);

  ctx.save();
  ctx.shadowColor = "rgba(8, 28, 66, 0.40)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 36px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, `KELUARGA ${String(target.displayName || "").toUpperCase()}`, 700), 46, 94);
  ctx.restore();

  // Top-right dynamic summary pill
  const sumText = `${partners.length} Pasangan  •  ${children.length} Anak  •  ${besties.length} Bestie`;
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  const sPillW = Math.max(250, Math.ceil(ctx.measureText(sumText).width) + 46);
  const sPillX = W - 46 - sPillW;
  drawGlassBox(ctx, sPillX, 50, sPillW, 40, 20, "rgba(56, 189, 248, 0.65)");
  ctx.textAlign = "center";
  ctx.fillStyle = "#e0f2fe";
  ctx.fillText(sumText, sPillX + sPillW / 2, 70);

  // Main Tree Container (left tree area x=46..900, right sidebar x=920..1234)
  const treeX = 46;
  const treeY = 128;
  const treeW = 856;
  const treeH = 548;
  drawGlassBox(ctx, treeX, treeY, treeW, treeH, 24, "rgba(255, 255, 255, 0.30)");

  const sideX = treeX + treeW + 18;
  const sideW = W - 46 - sideX;

  // Center coordinates for the 3 Tiers inside tree box
  const tier1Y = treeY + 96;  // Parents
  const tier2Y = treeY + 276; // Self + Partners
  const tier3Y = treeY + 454; // Children
  const centerX = treeX + treeW / 2;

  // Tier Labels (subtle top-left tags inside tree panel)
  ctx.textAlign = "left";
  ctx.font = `bold 11.5px ${FONT_BOLD}`;
  ctx.fillStyle = "rgba(186, 230, 253, 0.85)";
  ctx.fillText("ORANG TUA", treeX + 22, treeY + 28);
  ctx.fillStyle = "rgba(251, 207, 232, 0.90)";
  ctx.fillText("KAMU & PASANGAN", treeX + 22, treeY + 196);
  ctx.fillStyle = "rgba(254, 240, 138, 0.90)";
  ctx.fillText("ANAK-ANAK", treeX + 22, treeY + 374);

  // Subtle horizontal tier dividers
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(treeX + 22, treeY + 174);
  ctx.lineTo(treeX + treeW - 22, treeY + 174);
  ctx.moveTo(treeX + 22, treeY + 354);
  ctx.lineTo(treeX + treeW - 22, treeY + 354);
  ctx.stroke();

  // Compute Self X (shifted left if partners exist so self + partners stay centered!)
  const hasPartners = visiblePartners.length > 0;
  const partnerStep = 132;
  const totalMidSpan = hasPartners ? 170 + (visiblePartners.length - 1) * partnerStep : 0;
  const selfX = hasPartners ? centerX - totalMidSpan / 2 : centerX;

  // --- Draw Tree Connectors FIRST (behind avatars) ---
  // 1. Parents -> Self connector (mulai di bawah nama orang tua agar garis tidak menimpa teks)
  if (visibleParents.length > 0) {
    const pSpacing = Math.min(180, (treeW - 180) / Math.max(1, visibleParents.length));
    const pStartX = centerX - ((visibleParents.length - 1) * pSpacing) / 2;
    const pLineStartY = tier1Y + 62;
    const midY = (pLineStartY + (tier2Y - 52)) / 2;

    ctx.strokeStyle = "rgba(125, 211, 252, 0.65)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    visibleParents.forEach((_, idx) => {
      const px = pStartX + idx * pSpacing;
      ctx.moveTo(px, pLineStartY);
      ctx.lineTo(px, midY);
    });
    if (visibleParents.length > 1) {
      ctx.moveTo(pStartX, midY);
      ctx.lineTo(pStartX + (visibleParents.length - 1) * pSpacing, midY);
    }
    ctx.moveTo(centerX, midY);
    ctx.lineTo(selfX, midY);
    ctx.lineTo(selfX, tier2Y - 50);
    ctx.stroke();
  }

  // 2. Self -> Partners connector
  if (hasPartners) {
    const firstPartnerX = selfX + 170;
    const lastPartnerX = firstPartnerX + (visiblePartners.length - 1) * partnerStep;
    ctx.strokeStyle = "rgba(244, 114, 182, 0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(selfX + 46, tier2Y);
    ctx.lineTo(lastPartnerX, tier2Y);
    ctx.stroke();
    drawHeart(ctx, selfX + 86, tier2Y + 6, 16, "#f472b6", "#e11d48");
  }

  // 3. Self -> Children connector (mulai di bawah nama target agar garis tidak menimpa teks)
  if (visibleChildren.length > 0) {
    const cSpacing = Math.min(134, (treeW - 140) / Math.max(1, visibleChildren.length));
    const cStartX = centerX - ((visibleChildren.length - 1) * cSpacing) / 2;
    const cLineStartY = tier2Y + 78;
    const midY = (cLineStartY + (tier3Y - 38)) / 2;

    ctx.strokeStyle = "rgba(251, 191, 36, 0.70)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(selfX, cLineStartY);
    ctx.lineTo(selfX, midY);
    ctx.lineTo(centerX, midY);
    if (visibleChildren.length > 1) {
      ctx.moveTo(cStartX, midY);
      ctx.lineTo(cStartX + (visibleChildren.length - 1) * cSpacing, midY);
    }
    visibleChildren.forEach((_, idx) => {
      const cx = cStartX + idx * cSpacing;
      ctx.moveTo(cx, midY);
      ctx.lineTo(cx, tier3Y - 36);
    });
    ctx.stroke();
  }

  // --- Draw Tier 1: Parents ---
  if (!visibleParents.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(203, 224, 255, 0.55)";
    ctx.font = `400 15px ${FONT_REGULAR}`;
    ctx.fillText("Belum memiliki orang tua (bisa diadopsi lewat fadopt)", centerX, tier1Y);
  } else {
    const pSpacing = Math.min(180, (treeW - 180) / Math.max(1, visibleParents.length));
    const pStartX = centerX - ((visibleParents.length - 1) * pSpacing) / 2;
    visibleParents.forEach((p, idx) => {
      const px = pStartX + idx * pSpacing;
      drawCircularAvatar(ctx, px, tier1Y, 34, parentAvs[idx], p.displayName, ["#38bdf8", "#0284c7"], "#7dd3fc", 3);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 14px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, p.displayName, 145), px, tier1Y + 52);
    });
    if (parents.length > visibleParents.length) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#bae6fd";
      ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(`+${parents.length - visibleParents.length} orang tua lainnya`, treeX + treeW - 22, treeY + 28);
    }
  }

  // --- Draw Tier 2: Self + Partners ---
  drawCircularAvatar(ctx, selfX, tier2Y, 46, targetAv, target.displayName, ["#38bdf8", "#6366f1"], "#fbbf24", 4);
  ctx.textAlign = "center";
  ctx.fillStyle = "#fef08a";
  ctx.font = `bold 16px ${FONT_BOLD}`;
  ctx.fillText(fitText(ctx, target.displayName, 150), selfX, tier2Y + 66);

  if (hasPartners) {
    const firstPartnerX = selfX + 170;
    visiblePartners.forEach((p, idx) => {
      const px = firstPartnerX + idx * partnerStep;
      drawCircularAvatar(ctx, px, tier2Y, 38, partnerAvs[idx], p.displayName, ["#f472b6", "#db2777"], "#f472b6", 3.5);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 14.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, p.displayName, 122), px, tier2Y + 58);
    });
    if (partners.length > visiblePartners.length) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#fbcfe8";
      ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(`+${partners.length - visiblePartners.length} pasangan lainnya`, treeX + treeW - 22, treeY + 196);
    }
  } else {
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(251, 207, 232, 0.72)";
    ctx.font = `400 13px ${FONT_REGULAR}`;
    ctx.fillText("Single • pakai fmarry @user", treeX + treeW - 22, treeY + 196);
  }

  // --- Draw Tier 3: Children ---
  if (!visibleChildren.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(203, 224, 255, 0.55)";
    ctx.font = `400 15px ${FONT_REGULAR}`;
    ctx.fillText("Belum memiliki anak (adopsi member lewat fadopt @user)", centerX, tier3Y);
  } else {
    const cSpacing = Math.min(134, (treeW - 140) / Math.max(1, visibleChildren.length));
    const cStartX = centerX - ((visibleChildren.length - 1) * cSpacing) / 2;
    visibleChildren.forEach((c, idx) => {
      const cx = cStartX + idx * cSpacing;
      drawCircularAvatar(ctx, cx, tier3Y, 32, childAvs[idx], c.displayName, ["#fbbf24", "#f97316"], "#fde047", 3);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, c.displayName, 124), cx, tier3Y + 50);
    });
    if (children.length > visibleChildren.length) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#fde047";
      ctx.font = `600 12.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(`+${children.length - visibleChildren.length} anak lainnya`, treeX + treeW - 22, treeY + 374);
    }
  }

  // --- RIGHT SIDEBAR: Besties Box (Top) + Siblings Box (Bottom) ---
  const sideTopH = 264;
  drawGlassBox(ctx, sideX, treeY, sideW, sideTopH, 22, "rgba(56, 189, 248, 0.50)");
  ctx.textAlign = "left";
  ctx.fillStyle = "#bae6fd";
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText(`BESTIE (${besties.length})`, sideX + 22, treeY + 30);

  if (!besties.length) {
    ctx.fillStyle = "rgba(203, 224, 255, 0.62)";
    ctx.font = `400 14px ${FONT_REGULAR}`;
    ctx.fillText("Belum ada bestie.", sideX + 22, treeY + 72);
    ctx.fillText("Pakai fbestie @user!", sideX + 22, treeY + 96);
  } else {
    besties.slice(0, 6).forEach((b, idx) => {
      const by = treeY + 56 + idx * 32;
      drawRoundedRect(ctx, sideX + 18, by, sideW - 36, 26, 9);
      ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, `${idx + 1}. ${b.displayName}`, sideW - 56), sideX + 28, by + 13);
    });
    if (besties.length > 6) {
      ctx.fillStyle = "#bae6fd";
      ctx.font = `600 12px ${FONT_SEMIBOLD}`;
      ctx.fillText(`+${besties.length - 6} bestie lainnya`, sideX + 22, treeY + sideTopH - 16);
    }
  }

  const sideBotY = treeY + sideTopH + 20;
  const sideBotH = treeH - sideTopH - 20;
  drawGlassBox(ctx, sideX, sideBotY, sideW, sideBotH, 22, "rgba(192, 132, 252, 0.45)");
  ctx.fillStyle = "#e9d5ff";
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText(`SAUDARA / SIBLINGS (${siblings.length})`, sideX + 22, sideBotY + 30);

  if (!siblings.length) {
    ctx.fillStyle = "rgba(203, 224, 255, 0.62)";
    ctx.font = `400 14px ${FONT_REGULAR}`;
    ctx.fillText("Belum ada saudara.", sideX + 22, sideBotY + 72);
  } else {
    siblings.slice(0, 6).forEach((s, idx) => {
      const sy = sideBotY + 56 + idx * 32;
      drawRoundedRect(ctx, sideX + 18, sy, sideW - 36, 26, 9);
      ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
      ctx.fillText(fitText(ctx, `${idx + 1}. ${s.displayName}`, sideW - 56), sideX + 28, sy + 13);
    });
    if (siblings.length > 6) {
      ctx.fillStyle = "#e9d5ff";
      ctx.font = `600 12px ${FONT_SEMIBOLD}`;
      ctx.fillText(`+${siblings.length - 6} saudara lainnya`, sideX + 22, sideBotY + sideBotH - 16);
    }
  }

  // Footer
  const footY = H - 36;
  ctx.fillStyle = "rgba(240, 249, 255, 0.88)";
  ctx.font = `600 13.5px ${FONT_SEMIBOLD}`;
  ctx.textAlign = "left";
  ctx.fillText("Gunakan fmarry, fadopt, fbestie, fcouple, fdisown, frunaway, ffamilytop", 46, footY);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(224, 242, 254, 0.92)";
  ctx.fillText("Murphy. | path of our own.", W - 46, footY);

  return new AttachmentBuilder(await canvas.encode("jpeg", 92), {
    name: "murphy-family-tree.jpg"
  });
}

module.exports = {
  createCoupleCard,
  createFamilyTreeCard
};
