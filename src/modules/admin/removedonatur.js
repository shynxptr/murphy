const { PermissionFlagsBits } = require("discord.js");
const {
  buildGuestDonatorKey,
  refreshDonatorBoardForGuild,
  removeDonatorValue,
  replyWithTemporaryMessage
} = require("../leaderboards/leaderboardSystem");
const { syncDonatorAutoRolesForMember } = require("../donations/donationSystem");

function extractMentionId(value) {
  const cleaned = String(value || "").replace(/[<@!>]/g, "").trim();
  return /^\d{17,20}$/.test(cleaned) ? cleaned : "";
}

module.exports = {
  name: "removedonatur",
  description: "Hapus satu member atau donatur guest dari leaderboard Top Spender.",
  aliases: ["removespender", "deletespender", "removedonor", "deletedonatur"],
  category: "admin",
  usage: "removespender <@user | nama guest>",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await replyWithTemporaryMessage(message, "Kamu butuh permission Manage Server untuk command ini.", client);
      return;
    }

    const rawInput = args.join(" ").trim();
    if (!rawInput) {
      await replyWithTemporaryMessage(message, "Mention user atau ketik nama donatur guest yang ingin dihapus (contoh: `fremovespender @user` atau `fremovespender jajang`).", client);
      return;
    }

    const userId = extractMentionId(args[0]);
    const targetKey = userId || (rawInput.startsWith("guest:") ? rawInput : buildGuestDonatorKey(rawInput));

    const deleted = removeDonatorValue(message.guild.id, targetKey);

    if (!deleted) {
      await replyWithTemporaryMessage(message, `Data Top Spender untuk **${rawInput}** tidak ditemukan.`, client);
      return;
    }

    const refreshed = await refreshDonatorBoardForGuild(message.guild, client).catch(() => false);
    if (userId) {
      const targetMember = message.guild.members.cache.get(userId)
        || await message.guild.members.fetch(userId).catch(() => null);
      if (targetMember) {
        await syncDonatorAutoRolesForMember(message.guild, targetMember, 0).catch(() => null);
      }
    }
    const displayTarget = userId ? `<@${userId}>` : `**${deleted.displayName || rawInput}**`;

    await replyWithTemporaryMessage(
      message,
      refreshed
        ? `Data Top Spender untuk ${displayTarget} berhasil dihapus dan panel sudah otomatis diperbarui.`
        : `Data Top Spender untuk ${displayTarget} berhasil dihapus. Jalankan \`frefreshspenderboard\` untuk update panel.`,
      client
    );
  }
};
