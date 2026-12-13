const crypto = require("node:crypto");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags
} = require("discord.js");
const {
  createAdoption,
  createBestie,
  createMarriage,
  findAdoption,
  findBestie,
  findMarriage,
  getGuildFamilyState,
  isAncestor,
  listBestiesForUser,
  listChildrenForUser,
  listMarriagesForUser,
  listParentsForUser,
  listSiblingsForUser,
  removeAdoption,
  removeAllParentsForChild,
  removeBestie,
  removeMarriage,
  updateMarriageBio
} = require("../../services/familyStore");
const { listVoicePairsForUser } = require("../../services/leaderboardStore");
const { listPairs: listStreakPairs } = require("../../services/streakStore");
const { formatDurationId } = require("../voice/duoCard");
const { createCoupleCard, createFamilyTreeCard } = require("./familyCard");

const FAMILY_BTN_PREFIX = "family:act:";
const PENDING_TTL_MS = 3 * 60 * 1000;
const pendingActions = new Map();

function prunePendingActions() {
  const now = Date.now();
  for (const [id, item] of pendingActions.entries()) {
    if (now - item.createdAt > PENDING_TTL_MS) {
      pendingActions.delete(id);
    }
  }
}

function registerPendingAction(payload) {
  prunePendingActions();
  const id = crypto.randomBytes(6).toString("hex");
  pendingActions.set(id, { ...payload, id, createdAt: Date.now() });
  return id;
}

function formatDateId(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(d);
}

function computeDaysSince(iso) {
  const ts = new Date(iso || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return 1;
  return Math.max(1, Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000)) + 1);
}

async function resolveUserProfile(guild, userId) {
  const member = guild.members.cache.get(userId)
    || await guild.members.fetch(userId).catch(() => null);
  if (member) {
    return {
      userId,
      displayName: member.displayName || member.user.globalName || member.user.username,
      username: member.user.username,
      avatarUrl: member.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }),
      member
    };
  }
  return {
    userId,
    displayName: `User ${String(userId).slice(-4)}`,
    username: String(userId),
    avatarUrl: "",
    member: null
  };
}

function getPairVoiceDurationMs(guildId, userA, userB) {
  const pairs = listVoicePairsForUser(guildId, userA);
  const found = pairs.find((p) => Array.isArray(p.userIds) && p.userIds.includes(userB));
  if (!found) return 0;
  let total = Number(found.totalMs) || 0;
  if (found.activeSession?.startedAt) {
    total += Math.max(0, Date.now() - new Date(found.activeSession.startedAt).getTime());
  }
  return total;
}

function getPairStreakInfo(guildId, userA, userB) {
  const pairs = listStreakPairs((pair) => (
    pair.guildId === guildId
    && Array.isArray(pair.userIds)
    && pair.userIds.includes(userA)
    && pair.userIds.includes(userB)
  ));
  const found = pairs[0] || null;
  return {
    current: found?.currentStreak || 0,
    best: found?.bestStreak || 0
  };
}

function buildActionButtons(actionId, acceptLabel, declineLabel = "Tolak") {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${FAMILY_BTN_PREFIX}${actionId}:yes`)
        .setLabel(acceptLabel)
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`${FAMILY_BTN_PREFIX}${actionId}:no`)
        .setLabel(declineLabel)
        .setStyle(ButtonStyle.Secondary)
    )
  ];
}

function buildProposalEmbed({ title, description, color = "#38bdf8", thumbnailUrl = "" }) {
  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: "Murphy. | path of our own." })
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "Tombol berlaku 3 menit • Murphy Family" })
    .setTimestamp();
  if (thumbnailUrl) {
    embed.setThumbnail(thumbnailUrl);
  }
  return embed;
}

// --- Proposal / Confirmation Builders ---

function buildMarryProposal(guild, proposerMember, targetMember) {
  if (!targetMember || targetMember.user.bot) {
    return { ok: false, reason: "Pilih member sungguhan (bukan bot) untuk diajak menikah ya!" };
  }
  if (proposerMember.id === targetMember.id) {
    return { ok: false, reason: "Kamu nggak bisa nikahin diri sendiri!" };
  }
  if (findMarriage(guild.id, proposerMember.id, targetMember.id)) {
    return { ok: false, reason: `Kamu dan ${targetMember} sudah resmi menikah!` };
  }
  if (
    findAdoption(guild.id, proposerMember.id, targetMember.id)
    || findAdoption(guild.id, targetMember.id, proposerMember.id)
  ) {
    return { ok: false, reason: "Nggak bisa menikah dengan orang tua atau anak sendiri ya!" };
  }

  const actionId = registerPendingAction({
    type: "marry",
    guildId: guild.id,
    actorId: proposerMember.id,
    targetId: targetMember.id,
    responderId: targetMember.id
  });

  return {
    ok: true,
    payload: {
      content: `${targetMember}`,
      embeds: [
        buildProposalEmbed({
          title: "💍 Lamaran Pernikahan Murphy",
          color: "#f472b6",
          description: [
            `${proposerMember} melamar ${targetMember} untuk menjadi pasangan resmi di Murphy!`,
            "",
            `Apakah kamu menerima lamaran ini, ${targetMember}?`
          ].join("\n"),
          thumbnailUrl: proposerMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
        })
      ],
      components: buildActionButtons(actionId, "💍 Terima Lamaran", "❌ Tolak")
    }
  };
}

function buildBestieProposal(guild, proposerMember, targetMember) {
  if (!targetMember || targetMember.user.bot) {
    return { ok: false, reason: "Pilih member sungguhan (bukan bot) untuk jadi bestie!" };
  }
  if (proposerMember.id === targetMember.id) {
    return { ok: false, reason: "Kamu nggak bisa jadi bestie sama diri sendiri!" };
  }
  if (findBestie(guild.id, proposerMember.id, targetMember.id)) {
    return { ok: false, reason: `Kamu dan ${targetMember} sudah resmi jadi Bestie!` };
  }

  const actionId = registerPendingAction({
    type: "bestie",
    guildId: guild.id,
    actorId: proposerMember.id,
    targetId: targetMember.id,
    responderId: targetMember.id
  });

  return {
    ok: true,
    payload: {
      content: `${targetMember}`,
      embeds: [
        buildProposalEmbed({
          title: "✨ Ajakan Jadi Bestie",
          color: "#38bdf8",
          description: [
            `${proposerMember} mengajak ${targetMember} untuk resmi jadi **Bestie** di Murphy!`,
            "",
            `Mau resmi jadi bestie, ${targetMember}?`
          ].join("\n"),
          thumbnailUrl: proposerMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
        })
      ],
      components: buildActionButtons(actionId, "✨ Terima Bestie", "❌ Tolak")
    }
  };
}

function buildAdoptProposal(guild, parentMember, childMember) {
  if (!childMember || childMember.user.bot) {
    return { ok: false, reason: "Pilih member sungguhan (bukan bot) untuk diadopsi!" };
  }
  if (parentMember.id === childMember.id) {
    return { ok: false, reason: "Kamu nggak bisa mengadopsi diri sendiri!" };
  }
  if (findAdoption(guild.id, parentMember.id, childMember.id)) {
    return { ok: false, reason: `${childMember} sudah menjadi anakmu!` };
  }
  if (findMarriage(guild.id, parentMember.id, childMember.id)) {
    return { ok: false, reason: "Nggak bisa mengadopsi pasangan sendiri ya!" };
  }
  if (isAncestor(guild.id, childMember.id, parentMember.id)) {
    return { ok: false, reason: "Nggak bisa mengadopsi orang tua / leluhur sendiri!" };
  }

  const actionId = registerPendingAction({
    type: "adopt",
    guildId: guild.id,
    actorId: parentMember.id,
    targetId: childMember.id,
    responderId: childMember.id
  });

  return {
    ok: true,
    payload: {
      content: `${childMember}`,
      embeds: [
        buildProposalEmbed({
          title: "🏡 Ajakan Adopsi Keluarga",
          color: "#fbbf24",
          description: [
            `${parentMember} ingin mengadopsi ${childMember} menjadi bagian dari keluarganya!`,
            "",
            `Apakah kamu mau diadopsi oleh ${parentMember}?`
          ].join("\n"),
          thumbnailUrl: parentMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 })
        })
      ],
      components: buildActionButtons(actionId, "🏡 Terima Adopsi", "❌ Tolak")
    }
  };
}

function buildDivorceConfirmation(guild, actorMember, targetMember = null) {
  const marriages = listMarriagesForUser(guild.id, actorMember.id);
  if (!marriages.length) {
    return { ok: false, reason: "Kamu belum menikah dengan siapapun." };
  }

  let partnerId = targetMember?.id || "";
  if (!partnerId) {
    if (marriages.length === 1) {
      partnerId = marriages[0].userIds.find((id) => id !== actorMember.id);
    } else {
      const list = marriages
        .map((m) => `<@${m.userIds.find((id) => id !== actorMember.id)}>`)
        .join(", ");
      return {
        ok: false,
        reason: `Kamu punya lebih dari 1 pasangan (${list}). Mention pasangan yang dimaksud: \`fdivorce @pasangan\`.`
      };
    }
  }

  if (!findMarriage(guild.id, actorMember.id, partnerId)) {
    return { ok: false, reason: `Kamu tidak sedang menikah dengan <@${partnerId}>.` };
  }

  const actionId = registerPendingAction({
    type: "divorce",
    guildId: guild.id,
    actorId: actorMember.id,
    targetId: partnerId,
    responderId: actorMember.id
  });

  return {
    ok: true,
    payload: {
      embeds: [
        buildProposalEmbed({
          title: "💔 Konfirmasi Perceraian",
          color: "#ef4444",
          description: `Yakin mau mengakhiri pernikahan dengan <@${partnerId}>?`
        })
      ],
      components: buildActionButtons(actionId, "💔 Ya, Cerai", "Batal")
    }
  };
}

function buildUnbestieConfirmation(guild, actorMember, targetMember = null) {
  const besties = listBestiesForUser(guild.id, actorMember.id);
  if (!besties.length) {
    return { ok: false, reason: "Kamu belum punya bestie." };
  }

  let targetId = targetMember?.id || "";
  if (!targetId) {
    if (besties.length === 1) {
      targetId = besties[0].userIds.find((id) => id !== actorMember.id);
    } else {
      const list = besties
        .map((b) => `<@${b.userIds.find((id) => id !== actorMember.id)}>`)
        .join(", ");
      return {
        ok: false,
        reason: `Kamu punya lebih dari 1 bestie (${list}). Mention yang ingin dihapus: \`funbestie @user\`.`
      };
    }
  }

  if (!findBestie(guild.id, actorMember.id, targetId)) {
    return { ok: false, reason: `<@${targetId}> bukan bestie kamu.` };
  }

  const actionId = registerPendingAction({
    type: "unbestie",
    guildId: guild.id,
    actorId: actorMember.id,
    targetId,
    responderId: actorMember.id
  });

  return {
    ok: true,
    payload: {
      embeds: [
        buildProposalEmbed({
          title: "Konfirmasi Hapus Bestie",
          color: "#ef4444",
          description: `Yakin mau mengakhiri status bestie dengan <@${targetId}>?`
        })
      ],
      components: buildActionButtons(actionId, "Ya, Hapus", "Batal")
    }
  };
}

function buildDisownConfirmation(guild, parentMember, childMember = null) {
  const children = listChildrenForUser(guild.id, parentMember.id);
  if (!children.length) {
    return { ok: false, reason: "Kamu belum memiliki anak." };
  }

  let childId = childMember?.id || "";
  if (!childId) {
    if (children.length === 1) {
      childId = children[0].childId;
    } else {
      const list = children.map((c) => `<@${c.childId}>`).join(", ");
      return {
        ok: false,
        reason: `Kamu punya lebih dari 1 anak (${list}). Mention anak yang dimaksud: \`fdisown @anak\`.`
      };
    }
  }

  if (!findAdoption(guild.id, parentMember.id, childId)) {
    return { ok: false, reason: `<@${childId}> bukan anakmu.` };
  }

  const actionId = registerPendingAction({
    type: "disown",
    guildId: guild.id,
    actorId: parentMember.id,
    targetId: childId,
    responderId: parentMember.id
  });

  return {
    ok: true,
    payload: {
      embeds: [
        buildProposalEmbed({
          title: "Konfirmasi Lepas Anak (Disown)",
          color: "#ef4444",
          description: `Yakin mau melepas <@${childId}> dari daftar anakmu?`
        })
      ],
      components: buildActionButtons(actionId, "Ya, Lepas", "Batal")
    }
  };
}

function buildRunawayConfirmation(guild, childMember, parentMember = null) {
  const parents = listParentsForUser(guild.id, childMember.id);
  if (!parents.length) {
    return { ok: false, reason: "Kamu belum punya orang tua di pohon keluarga." };
  }

  let targetParentId = parentMember?.id || "";
  if (targetParentId && !findAdoption(guild.id, targetParentId, childMember.id)) {
    return { ok: false, reason: `<@${targetParentId}> bukan orang tuamu.` };
  }

  const actionId = registerPendingAction({
    type: "runaway",
    guildId: guild.id,
    actorId: childMember.id,
    targetId: targetParentId || "ALL",
    responderId: childMember.id
  });

  const desc = targetParentId
    ? `Yakin mau kabur dari orang tuamu <@${targetParentId}>?`
    : `Yakin mau kabur dari semua orang tuamu (${parents.map((p) => `<@${p.parentId}>`).join(", ")})?`;

  return {
    ok: true,
    payload: {
      embeds: [
        buildProposalEmbed({
          title: "🏃 Konfirmasi Kabur (Runaway)",
          color: "#f97316",
          description: desc
        })
      ],
      components: buildActionButtons(actionId, "🏃 Ya, Kabur", "Batal")
    }
  };
}

// --- Button Handler ---

async function handleFamilyButton(interaction) {
  if (!interaction.customId.startsWith(FAMILY_BTN_PREFIX)) {
    return false;
  }

  const rest = interaction.customId.slice(FAMILY_BTN_PREFIX.length);
  const [actionId, decision] = rest.split(":");
  const pending = pendingActions.get(actionId);

  if (!pending || Date.now() - pending.createdAt > PENDING_TTL_MS) {
    pendingActions.delete(actionId);
    await interaction.reply({
      content: "Permintaan ini sudah kedaluwarsa (lebih dari 3 menit). Coba kirim ulang ya.",
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  if (interaction.user.id !== pending.responderId) {
    await interaction.reply({
      content: "Tombol ini bukan untuk kamu!",
      flags: MessageFlags.Ephemeral
    }).catch(() => null);
    return true;
  }

  pendingActions.delete(actionId);

  if (decision !== "yes") {
    const cancelText = {
      marry: `❌ <@${pending.targetId}> menolak lamaran dari <@${pending.actorId}>.`,
      bestie: `❌ <@${pending.targetId}> menolak ajakan bestie dari <@${pending.actorId}>.`,
      adopt: `❌ <@${pending.targetId}> menolak adopsi dari <@${pending.actorId}>.`,
      divorce: "Perceraian dibatalkan. Syukurlah masih akur!",
      unbestie: "Penghapusan bestie dibatalkan.",
      disown: "Disown dibatalkan.",
      runaway: "Kabur dibatalkan. Tetap di rumah ya!"
    }[pending.type] || "Aksi dibatalkan.";

    await interaction.update({
      embeds: [
        new EmbedBuilder()
          .setColor("#64748b")
          .setDescription(cancelText)
          .setFooter({ text: "Murphy. | path of our own." })
      ],
      components: []
    }).catch(() => null);
    return true;
  }

  let resultEmbed = null;

  if (pending.type === "marry") {
    createMarriage(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#f472b6")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("💍 Selamat Menempuh Hidup Baru!")
      .setDescription(`<@${pending.actorId}> ❤️ <@${pending.targetId}> sekarang resmi menikah di Murphy!\nKetik \`fcouple\` untuk melihat Kartu Couple kalian!`)
      .setTimestamp();
  } else if (pending.type === "bestie") {
    createBestie(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#38bdf8")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("✨ Resmi Jadi Bestie!")
      .setDescription(`<@${pending.actorId}> ✨ <@${pending.targetId}> sekarang resmi menjadi **Bestie** di Murphy!\nKetik \`fcouple @bestie\` atau \`ffamily\` untuk melihat kartu kalian!`)
      .setTimestamp();
  } else if (pending.type === "adopt") {
    createAdoption(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#fbbf24")
      .setAuthor({ name: "Murphy. | path of our own." })
      .setTitle("🏡 Anggota Keluarga Baru!")
      .setDescription(`<@${pending.actorId}> resmi mengadopsi <@${pending.targetId}> sebagai anak!\nKetik \`ffamily\` untuk melihat pohon keluarga terbaru!`)
      .setTimestamp();
  } else if (pending.type === "divorce") {
    removeMarriage(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#ef4444")
      .setTitle("💔 Resmi Berpisah")
      .setDescription(`<@${pending.actorId}> dan <@${pending.targetId}> telah resmi bercerai.`)
      .setTimestamp();
  } else if (pending.type === "unbestie") {
    removeBestie(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#64748b")
      .setTitle("Status Bestie Berakhir")
      .setDescription(`<@${pending.actorId}> dan <@${pending.targetId}> bukan bestie lagi.`)
      .setTimestamp();
  } else if (pending.type === "disown") {
    removeAdoption(pending.guildId, pending.actorId, pending.targetId);
    resultEmbed = new EmbedBuilder()
      .setColor("#ef4444")
      .setTitle("Anak Dilepas dari Keluarga")
      .setDescription(`<@${pending.actorId}> telah melepas <@${pending.targetId}> dari pohon keluarganya.`)
      .setTimestamp();
  } else if (pending.type === "runaway") {
    if (pending.targetId === "ALL") {
      removeAllParentsForChild(pending.guildId, pending.actorId);
      resultEmbed = new EmbedBuilder()
        .setColor("#f97316")
        .setTitle("🏃 Berhasil Kabur!")
        .setDescription(`<@${pending.actorId}> telah kabur dari semua orang tuanya!`)
        .setTimestamp();
    } else {
      removeAdoption(pending.guildId, pending.targetId, pending.actorId);
      resultEmbed = new EmbedBuilder()
        .setColor("#f97316")
        .setTitle("🏃 Berhasil Kabur!")
        .setDescription(`<@${pending.actorId}> telah kabur dari <@${pending.targetId}>!`)
        .setTimestamp();
    }
  }

  await interaction.update({
    embeds: [resultEmbed],
    components: []
  }).catch(() => null);
  return true;
}

// --- Card & Leaderboard Payload Builders ---

async function buildCouplePayload(guild, leftUserId, rightUserId = null) {
  const marriages = listMarriagesForUser(guild.id, leftUserId);
  const besties = listBestiesForUser(guild.id, leftUserId);

  let targetPartnerId = rightUserId;
  let isBestie = false;
  let bondRecord = null;

  if (targetPartnerId && targetPartnerId !== leftUserId) {
    const m = findMarriage(guild.id, leftUserId, targetPartnerId);
    if (m) {
      bondRecord = m;
      isBestie = false;
    } else {
      const b = findBestie(guild.id, leftUserId, targetPartnerId);
      if (b) {
        bondRecord = b;
        isBestie = true;
      } else {
        return {
          ok: false,
          reason: `<@${leftUserId}> dan <@${targetPartnerId}> belum terikat sebagai Pasangan maupun Bestie. Gunakan \`fmarry\` atau \`fbestie\` dulu!`
        };
      }
    }
  } else if (marriages.length) {
    bondRecord = marriages[0];
    targetPartnerId = bondRecord.userIds.find((id) => id !== leftUserId);
    isBestie = false;
  } else if (besties.length) {
    bondRecord = besties[0];
    targetPartnerId = bondRecord.userIds.find((id) => id !== leftUserId);
    isBestie = true;
  } else {
    return {
      ok: false,
      reason: `<@${leftUserId}> belum punya pasangan atau bestie. Mulai dengan \`fmarry @user\` atau \`fbestie @user\`!`
    };
  }

  const [leftProfile, rightProfile] = await Promise.all([
    resolveUserProfile(guild, leftUserId),
    resolveUserProfile(guild, targetPartnerId)
  ]);

  const sinceIso = isBestie ? bondRecord.sinceAt : bondRecord.marriedAt;
  const voiceMs = getPairVoiceDurationMs(guild.id, leftUserId, targetPartnerId);
  const streak = getPairStreakInfo(guild.id, leftUserId, targetPartnerId);

  const card = await createCoupleCard({
    leftUser: leftProfile,
    rightUser: rightProfile,
    isBestie,
    daysTogether: computeDaysSince(sinceIso),
    sinceLabel: formatDateId(sinceIso),
    voiceDurationLabel: formatDurationId(voiceMs),
    streakCurrent: streak.current,
    streakBest: streak.best,
    bio: bondRecord.bio || ""
  });

  const extraPartners = marriages
    .map((m) => m.userIds.find((id) => id !== leftUserId))
    .filter((id) => id !== targetPartnerId);

  const extraNote = !isBestie && extraPartners.length
    ? `💍 Pasangan lainnya (${extraPartners.length}): ${extraPartners.slice(0, 8).map((id) => `<@${id}>`).join(", ")} *(tag \`fcouple @pasangan\` untuk lihat kartu lainnya)*`
    : "";

  return {
    ok: true,
    payload: {
      content: extraNote || undefined,
      files: [card],
      allowedMentions: { parse: [] }
    }
  };
}

async function buildFamilyTreePayload(guild, targetUserId) {
  const parentIds = listParentsForUser(guild.id, targetUserId).map((a) => a.parentId);
  const partnerIds = listMarriagesForUser(guild.id, targetUserId).map((m) => m.userIds.find((id) => id !== targetUserId));
  const bestieIds = listBestiesForUser(guild.id, targetUserId).map((b) => b.userIds.find((id) => id !== targetUserId));
  const siblingIds = listSiblingsForUser(guild.id, targetUserId);
  const childIds = listChildrenForUser(guild.id, targetUserId).map((a) => a.childId);

  const [target, parents, partners, besties, siblings, children] = await Promise.all([
    resolveUserProfile(guild, targetUserId),
    Promise.all(parentIds.map((id) => resolveUserProfile(guild, id))),
    Promise.all(partnerIds.map((id) => resolveUserProfile(guild, id))),
    Promise.all(bestieIds.map((id) => resolveUserProfile(guild, id))),
    Promise.all(siblingIds.map((id) => resolveUserProfile(guild, id))),
    Promise.all(childIds.map((id) => resolveUserProfile(guild, id)))
  ]);

  const card = await createFamilyTreeCard({
    target,
    parents,
    partners,
    besties,
    siblings,
    children
  });

  return {
    files: [card]
  };
}

function buildFamilyTopEmbed(guild) {
  const state = getGuildFamilyState(guild.id);

  // 1. Longest Couples
  const longestCouples = [...state.marriages]
    .sort((a, b) => new Date(a.marriedAt).getTime() - new Date(b.marriedAt).getTime())
    .slice(0, 10);

  const coupleLines = longestCouples.length
    ? longestCouples.map((m, idx) => {
      const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `**#${idx + 1}**`;
      const days = computeDaysSince(m.marriedAt);
      return `${medal} <@${m.userIds[0]}> ❤️ <@${m.userIds[1]}> — **${days} hari** *(sejak ${formatDateId(m.marriedAt)})*`;
    }).join("\n")
    : "`Belum ada pasangan yang menikah. Mulai dengan fmarry @user!`";

  // 2. Biggest Families (parents with most children)
  const childCountByParent = new Map();
  for (const edge of state.adoptions) {
    childCountByParent.set(edge.parentId, (childCountByParent.get(edge.parentId) || 0) + 1);
  }
  const topParents = [...childCountByParent.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const familyLines = topParents.length
    ? topParents.map(([uid, count], idx) => (
      `**#${idx + 1}** <@${uid}> — **${count} anak**`
    )).join("\n")
    : "`Belum ada data adopsi. Mulai dengan fadopt @user!`";

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({ name: "Murphy. | path of our own." })
    .setTitle("💍 Top Couple & Keluarga Terbesar Murphy")
    .addFields(
      { name: "❤️ Pasangan Terawet (Longest Couple)", value: coupleLines, inline: false },
      { name: "🏡 Orang Tua dengan Anak Terbanyak", value: familyLines, inline: false }
    )
    .setFooter({ text: `Total ${state.marriages.length} pernikahan • ${state.besties.length} bestie • ${state.adoptions.length} adopsi` })
    .setTimestamp();
}

module.exports = {
  buildAdoptProposal,
  buildBestieProposal,
  buildCouplePayload,
  buildDisownConfirmation,
  buildDivorceConfirmation,
  buildFamilyTopEmbed,
  buildFamilyTreePayload,
  buildMarryProposal,
  buildRunawayConfirmation,
  buildUnbestieConfirmation,
  findMarriage,
  handleFamilyButton,
  listMarriagesForUser,
  updateMarriageBio
};
