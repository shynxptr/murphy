const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const {
  getGuildKudosState,
  getKudosUserSummary,
  listTopKudosReceivers,
  updateGuildKudosState
} = require("../../services/kudosStore");
const {
  addMvpBonusPoints,
  computeSeasonWindow,
  isExcludedStaffMember
} = require("../mvp/mvpSystem");
const { trackStaffKudosReceived } = require("../mvp/staffMvpSystem");

const MAX_KUDOS_SENT_PER_DAY = 3;
const SAME_PAIR_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MAX_MVP_BONUS_PER_RECEIVER_PER_DAY = 25;
const KUDOS_MVP_POINTS = 5;

function getTodayWibKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

async function processSendKudos({ guild, senderMember, targetMember, text, client }) {
  if (!targetMember || targetMember.user?.bot) {
    return { ok: false, reason: "Kamu hanya bisa mengirim kudos ke member sungguhan (bukan bot)." };
  }

  if (senderMember.id === targetMember.id) {
    return { ok: false, reason: "Kamu tidak bisa mengirim kudos ke diri sendiri ya!" };
  }

  const cleanText = String(text || "").trim();
  if (cleanText.length < 5) {
    return { ok: false, reason: "Tulis pesan apresiasi minimal 5 karakter ya." };
  }
  if (cleanText.length > 300) {
    return { ok: false, reason: "Pesan apresiasi maksimal 300 karakter." };
  }

  const state = getGuildKudosState(guild.id);
  const now = Date.now();
  const todayKey = getTodayWibKey();

  const sentToday = state.sentLog.filter(
    (item) => item.fromUserId === senderMember.id && item.dateKey === todayKey
  );
  if (sentToday.length >= MAX_KUDOS_SENT_PER_DAY) {
    return { ok: false, reason: `Kamu sudah mencapai batas **${MAX_KUDOS_SENT_PER_DAY} kudos** hari ini. Kirim lagi besok ya!` };
  }

  const lastToSame = state.sentLog.find(
    (item) => item.fromUserId === senderMember.id
      && item.toUserId === targetMember.id
      && now - item.sentAt < SAME_PAIR_COOLDOWN_MS
  );
  if (lastToSame) {
    return { ok: false, reason: `Kamu sudah mengirim kudos ke ${targetMember} dalam 24 jam terakhir.` };
  }

  // Award MVP bonus points if active season, receiver is member (non-staff), and under daily receiver cap
  let mvpAwarded = 0;
  let staffMvpAwarded = 0;
  const seasonWindow = computeSeasonWindow();
  const receiverDailyKey = `${todayKey}:${targetMember.id}`;
  const receiverAwardedToday = state.dailyReceiverMvpPoints?.[receiverDailyKey] || 0;

  if (
    !seasonWindow.isPreSeason
    && !seasonWindow.isOffSeason
    && !isExcludedStaffMember(targetMember, client)
    && receiverAwardedToday < MAX_MVP_BONUS_PER_RECEIVER_PER_DAY
  ) {
    const pts = Math.min(KUDOS_MVP_POINTS, MAX_MVP_BONUS_PER_RECEIVER_PER_DAY - receiverAwardedToday);
    if (pts > 0) {
      addMvpBonusPoints(guild.id, targetMember.id, pts, `Kudos dari ${senderMember.displayName}`, senderMember.id);
      mvpAwarded = pts;
    }
  } else {
    staffMvpAwarded = trackStaffKudosReceived(guild, targetMember, client);
  }

  let newCount = 0;
  updateGuildKudosState(guild.id, (cur) => {
    const rec = cur.received[targetMember.id] || { userId: targetMember.id, count: 0, recent: [] };
    newCount = (rec.count || 0) + 1;
    const recent = [
      {
        fromUserId: senderMember.id,
        fromName: senderMember.displayName || senderMember.user.username,
        text: cleanText,
        sentAt: now
      },
      ...(Array.isArray(rec.recent) ? rec.recent : [])
    ].slice(0, 10);

    const sentLog = [
      {
        fromUserId: senderMember.id,
        toUserId: targetMember.id,
        dateKey: todayKey,
        sentAt: now
      },
      ...(Array.isArray(cur.sentLog) ? cur.sentLog : [])
    ].slice(0, 500);

    const dailyMap = { ...(cur.dailyReceiverMvpPoints || {}) };
    if (mvpAwarded > 0) {
      dailyMap[receiverDailyKey] = receiverAwardedToday + mvpAwarded;
    }
    // Prune stale daily keys
    for (const key of Object.keys(dailyMap)) {
      if (!key.startsWith(`${todayKey}:`)) {
        delete dailyMap[key];
      }
    }

    return {
      ...cur,
      received: {
        ...cur.received,
        [targetMember.id]: {
          userId: targetMember.id,
          count: newCount,
          recent
        }
      },
      sentLog,
      dailyReceiverMvpPoints: dailyMap
    };
  });

  const wallEmbed = new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({
      name: "Murphy. | path of our own. • Appreciation Wall",
      iconURL: guild.iconURL({ extension: "png" }) || undefined
    })
    .setTitle(`✨ Apresiasi Baru untuk ${targetMember.displayName}`)
    .setDescription(
      [
        `> "${cleanText}"`,
        "",
        `**Dari:** ${senderMember}`,
        `**Untuk:** ${targetMember} *(Total ${newCount} kudos)*`,
        mvpAwarded > 0 ? `**Bonus MVP:** +${mvpAwarded} PTS` : null,
        staffMvpAwarded > 0 ? `**Bonus Best Staff:** +${staffMvpAwarded} PTS` : null
      ].filter(Boolean).join("\n")
    )
    .setThumbnail(targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 256 }))
    .setFooter({ text: "Murphy. | path of our own. • Kirim apresiasi lewat /kudos" })
    .setTimestamp();

  // Mirror to Appreciation Wall channel if configured
  let postedToWall = false;
  if (state.wallChannelId) {
    const wallChannel = guild.channels.cache.get(state.wallChannelId)
      || await guild.channels.fetch(state.wallChannelId).catch(() => null);
    if (wallChannel && wallChannel.type === ChannelType.GuildText) {
      await wallChannel.send({
        content: `${targetMember}`,
        embeds: [wallEmbed]
      }).then(() => { postedToWall = true; }).catch(() => null);
    }
  }

  return {
    ok: true,
    embed: wallEmbed,
    newCount,
    mvpAwarded,
    postedToWall,
    wallChannelId: state.wallChannelId
  };
}

function buildKudosStatsEmbed(guild, targetMember) {
  const summary = getKudosUserSummary(guild.id, targetMember.id);
  const recentLines = summary.recent.length
    ? summary.recent.slice(0, 3).map((item) => (
      `• *"${item.text}"* — <@${item.fromUserId}> (<t:${Math.floor(item.sentAt / 1000)}:R>)`
    )).join("\n")
    : "`Belum ada apresiasi masuk.`";

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({
      name: `${targetMember.displayName} • Appreciation Stats`,
      iconURL: targetMember.user.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
    })
    .setTitle("Murphy Kudos / Apresiasi")
    .addFields(
      { name: "Kudos Diterima", value: `**${summary.receivedCount}**`, inline: true },
      { name: "Kudos Dikirim", value: `**${summary.sentCount}**`, inline: true },
      { name: "Apresiasi Terbaru", value: recentLines.slice(0, 1024), inline: false }
    )
    .setFooter({ text: "Murphy. | path of our own. • Appreciation Wall" })
    .setTimestamp();
}

function buildKudosTopEmbed(guild) {
  const top = listTopKudosReceivers(guild.id, 10);
  const lines = top.length
    ? top.map((entry, idx) => {
      const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `**#${idx + 1}**`;
      return `${medal} <@${entry.userId}> — **${entry.count} kudos**`;
    }).join("\n")
    : "Belum ada kudos yang dikirim. Mulai dengan `/kudos send` atau `fkudos @user <pesan>`!";

  return new EmbedBuilder()
    .setColor("#38bdf8")
    .setAuthor({ name: "Murphy. | path of our own." })
    .setTitle("✨ Top Member Paling Diapresiasi (Kudos)")
    .setDescription(lines)
    .setFooter({ text: "Murphy. | path of our own. • Appreciation Wall" })
    .setTimestamp();
}

const slashData = new SlashCommandBuilder()
  .setName("kudos")
  .setDescription("Kirim apresiasi (Kudos) ke member lain + bonus poin MVP")
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName("send")
      .setDescription("Kirim pesan apresiasi ke member lain")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member yang ingin diapresiasi").setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName("pesan")
          .setDescription("Pesan apresiasi singkat (5-300 karakter)")
          .setMinLength(5)
          .setMaxLength(300)
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("stats")
      .setDescription("Lihat statistik kudos & apresiasi terbaru milikmu atau member lain")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member target (opsional)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("top").setDescription("Lihat Top 10 member dengan kudos terbanyak")
  )
  .addSubcommand((sub) =>
    sub
      .setName("set-wall")
      .setDescription("(Admin) Set channel Appreciation Wall untuk memajang kudos")
      .addChannelOption((opt) =>
        opt
          .setName("channel")
          .setDescription("Channel text target (kosongkan untuk matikan)")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(false)
      )
  );

module.exports = {
  name: "kudos",
  aliases: ["apresiasi", "appreciate"],
  description: "Kirim apresiasi (Kudos) ke member lain atau cek Appreciation Wall.",
  category: "general",
  usage: "kudos <@member <pesan> | stats [@member] | top>",
  slashData,
  async execute(message, args, client) {
    if (!message.guild) return;

    const first = (args[0] || "").toLowerCase();

    if (!first || first === "stats" || first === "me") {
      const target = message.mentions.members.first() || message.member;
      await message.reply({ embeds: [buildKudosStatsEmbed(message.guild, target)] });
      return;
    }

    if (first === "top" || first === "lb") {
      await message.reply({ embeds: [buildKudosTopEmbed(message.guild)] });
      return;
    }

    const targetMember = message.mentions.members.first();
    if (!targetMember) {
      await message.reply("Format: `fkudos @member <pesan apresiasi>` atau `fkudos stats` / `fkudos top`.");
      return;
    }

    const text = args.slice(1).join(" ").trim();
    const result = await processSendKudos({
      guild: message.guild,
      senderMember: message.member,
      targetMember,
      text,
      client
    });

    if (!result.ok) {
      await message.reply(result.reason);
      return;
    }

    if (result.postedToWall && result.wallChannelId !== message.channel.id) {
      await message.reply(
        `Apresiasi untuk ${targetMember} berhasil dikirim ke <#${result.wallChannelId}>!${result.mvpAwarded > 0 ? ` (+${result.mvpAwarded} PTS MVP)` : ""}`
      );
      return;
    }

    await message.reply({ embeds: [result.embed] });
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "set-wall") {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({
          content: "Kamu butuh permission Manage Server untuk mengatur Appreciation Wall.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const channel = interaction.options.getChannel("channel");
      updateGuildKudosState(interaction.guildId, (cur) => ({
        ...cur,
        wallChannelId: channel ? channel.id : ""
      }));

      await interaction.reply({
        content: channel
          ? `Channel **Appreciation Wall (Kudos)** diset ke ${channel}.`
          : "Channel Appreciation Wall dinonaktifkan (kudos tetap dibalas langsung di channel command).",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (sub === "top") {
      await interaction.reply({ embeds: [buildKudosTopEmbed(interaction.guild)] });
      return;
    }

    if (sub === "stats") {
      const targetUser = interaction.options.getUser("member") || interaction.user;
      const targetMember = interaction.guild.members.cache.get(targetUser.id)
        || await interaction.guild.members.fetch(targetUser.id).catch(() => interaction.member);
      await interaction.reply({ embeds: [buildKudosStatsEmbed(interaction.guild, targetMember)] });
      return;
    }

    await interaction.deferReply();
    const targetUser = interaction.options.getUser("member", true);
    const text = interaction.options.getString("pesan", true);
    const targetMember = interaction.guild.members.cache.get(targetUser.id)
      || await interaction.guild.members.fetch(targetUser.id).catch(() => null);

    const result = await processSendKudos({
      guild: interaction.guild,
      senderMember: interaction.member,
      targetMember,
      text,
      client
    });

    if (!result.ok) {
      await interaction.editReply({ content: result.reason });
      return;
    }

    if (result.postedToWall && result.wallChannelId !== interaction.channelId) {
      await interaction.editReply({
        content: `✨ Apresiasi untuk ${targetMember} berhasil dipajang di <#${result.wallChannelId}>!${result.mvpAwarded > 0 ? ` (+${result.mvpAwarded} PTS MVP)` : ""}`
      });
      return;
    }

    await interaction.editReply({ embeds: [result.embed] });
  }
};
