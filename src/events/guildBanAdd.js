const { AuditLogEvent } = require("discord.js");
const { buildModLogEmbed, sendModLog } = require("../modules/moderation/modLogSystem");

module.exports = {
  name: "guildBanAdd",
  async execute(ban, client) {
    if (!ban?.guild || !ban?.user) {
      return;
    }

    // Tunggu sebentar agar entry audit log Discord sudah tercatat
    await new Promise((resolve) => setTimeout(resolve, 400));

    let moderatorValue = "Unknown";
    let reason = ban.reason || "No reason provided";
    let isBotAction = false;

    try {
      const logs = await ban.guild.fetchAuditLogs({
        type: AuditLogEvent.MemberBanAdd,
        limit: 3
      });
      const entry = logs.entries.find(
        (item) => item.target?.id === ban.user.id && Date.now() - item.createdTimestamp < 10_000
      );

      if (entry) {
        moderatorValue = entry.executor
          ? `${entry.executor} (\`${entry.executor.tag}\`)`
          : "Unknown";
        reason = entry.reason || reason;
        isBotAction = entry.executor?.id === client.user?.id;
      }
    } catch {
      // Bot ga punya View Audit Log permission
    }

    // Skip jika ban dilakukan lewat command bot (sudah dicatat oleh moderationSystem)
    if (isBotAction) {
      return;
    }

    const createdUnix = ban.user.createdTimestamp
      ? Math.floor(ban.user.createdTimestamp / 1000)
      : null;

    const fields = [
      { name: "User", value: `${ban.user} (\`${ban.user.tag}\`)`, inline: false },
      { name: "Moderator", value: moderatorValue, inline: true },
      { name: "Reason", value: String(reason).slice(0, 1024), inline: true }
    ];

    if (createdUnix) {
      fields.push({ name: "Account Created", value: `<t:${createdUnix}:R>`, inline: true });
    }

    const embed = buildModLogEmbed({
      title: "Member Banned",
      description: `${ban.user} (\`${ban.user.tag}\`) telah di-ban dari server.`,
      color: 0xef4444,
      fields,
      footerText: `User ID: ${ban.user.id}`
    });

    const avatarUrl = ban.user.displayAvatarURL?.({ extension: "png", forceStatic: true, size: 256 });
    if (avatarUrl) {
      embed.setThumbnail(avatarUrl);
    }

    await sendModLog(ban.guild, "ban", embed);
  }
};
