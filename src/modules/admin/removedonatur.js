const { PermissionFlagsBits } = require("discord.js");
const {
  refreshDonatorBoardForGuild,
  removeDonatorValue,
  replyWithTemporaryMessage
} = require("../leaderboards/leaderboardSystem");

function extractMentionId(value) {
  return value?.replace(/[<@!>]/g, "") || "";
}

module.exports = {
  name: "removedonatur",
  description: "Hapus satu member dari leaderboard Top Spender.",
  aliases: ["removespender", "deletespender", "removedonor", "deletedonatur"],
  category: "admin",
  usage: "removespender @user",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await replyWithTemporaryMessage(message, "Kamu butuh permission Manage Server untuk command ini.", client);
      return;
    }

    const userId = extractMentionId(args[0]);

    if (!userId) {
      await replyWithTemporaryMessage(message, "Mention user yang valid.", client);
      return;
    }

    const deleted = removeDonatorValue(message.guild.id, userId);

    if (!deleted) {
      await replyWithTemporaryMessage(message, "Data Top Spender untuk user itu belum ada.", client);
      return;
    }

    const refreshed = await refreshDonatorBoardForGuild(message.guild, client).catch(() => false);

    await replyWithTemporaryMessage(
      message,
      refreshed
        ? `Data Top Spender untuk <@${userId}> berhasil dihapus dan panel sudah otomatis diperbarui.`
        : `Data Top Spender untuk <@${userId}> berhasil dihapus. Jalankan \`frefreshspenderboard\` untuk update panel.`,
      client
    );
  }
};
