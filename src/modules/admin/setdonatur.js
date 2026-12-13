const { PermissionFlagsBits } = require("discord.js");
const {
  refreshDonatorBoardForGuild,
  replyWithTemporaryMessage,
  setDonatorValue
} = require("../leaderboards/leaderboardSystem");
const { syncDonatorAutoRolesForMember } = require("../donations/donationSystem");

function extractMentionId(value) {
  return value?.replace(/[<@!>]/g, "") || "";
}

function parseAmount(raw) {
  const normalized = String(raw || "").replace(/[^\d]/g, "");
  return Number.parseInt(normalized, 10);
}

module.exports = {
  name: "setdonatur",
  description: "Set nominal Top Spender untuk leaderboard manual.",
  aliases: ["setspender", "setdonor", "setdonation"],
  category: "admin",
  usage: "setspender @user <amount>",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await replyWithTemporaryMessage(message, "Kamu butuh permission Manage Server untuk command ini.", client);
      return;
    }

    const userId = extractMentionId(args[0]);
    const amount = parseAmount(args[1]);

    if (!userId) {
      await replyWithTemporaryMessage(message, "Mention user donatur yang valid.", client);
      return;
    }

    if (!Number.isInteger(amount) || amount < 0) {
      await replyWithTemporaryMessage(message, "Nominal donatur harus berupa angka valid.", client);
      return;
    }

    setDonatorValue(message.guild.id, userId, amount);
    const refreshed = await refreshDonatorBoardForGuild(message.guild, client).catch(() => false);
    const targetMember = message.guild.members.cache.get(userId)
      || await message.guild.members.fetch(userId).catch(() => null);
    if (targetMember) {
      await syncDonatorAutoRolesForMember(message.guild, targetMember, amount).catch(() => null);
    }

    await replyWithTemporaryMessage(
      message,
      refreshed
        ? `Nominal Top Spender untuk <@${userId}> diset ke **Rp ${new Intl.NumberFormat("id-ID").format(amount)}** dan panel Top Spender sudah otomatis di-refresh.`
        : `Nominal Top Spender untuk <@${userId}> diset ke **Rp ${new Intl.NumberFormat("id-ID").format(amount)}**. Jalankan \`frefreshspenderboard\` untuk update panel.`,
      client
    );
  }
};
