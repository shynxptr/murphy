const { AuditLogEvent } = require("discord.js");
const { buildModLogEmbed, sendModLog } = require("../modules/moderation/modLogSystem");

module.exports = {
  name: "guildBanRemove",
  async execute(ban, client) {
    if (!ban?.guild || !ban?.user) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 400));

    let moderatorValue = "Unknown";
    let reason = "No reason provided";
    let isBotAction = false;

    try {
      const logs = await ban.guild.fetchAuditLogs({
        type: AuditLogEvent.MemberBanRemove,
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

    // Skip jika unban dilakukan lewat command bot (sudah dicatat oleh moderationSystem)
    if (isBotAction) {
      return;
    }

    const embed = buildModLogEmbed({
      title: "Member Unbanned",
      description: `${ban.user} (\`${ban.user.tag}\`) telah di-unban dari server.`,
      color: 0x22c55e,
      fields: [
        { name: "User", value: `${ban.user} (\`${ban.user.tag}\`)`, inline: false },
        { name: "Moderator", value: moderatorValue, inline: true },
        { name: "Reason", value: String(reason).slice(0, 1024), inline: true }
      ],
      footerText: `User ID: ${ban.user.id}`
    });

    const avatarUrl = ban.user.displayAvatarURL?.({ extension: "png", forceStatic: true, size: 256 });
    if (avatarUrl) {
      embed.setThumbnail(avatarUrl);
    }

    await sendModLog(ban.guild, "ban", embed);
  }
};
