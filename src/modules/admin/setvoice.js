const { PermissionFlagsBits } = require("discord.js");
const { setVoiceDuration } = require("../../services/leaderboardStore");
const {
  refreshLeaderboardHubForGuild,
  replyWithTemporaryMessage
} = require("../leaderboards/leaderboardSystem");

function extractUserId(raw) {
  const cleaned = String(raw || "").replace(/[<@!>]/g, "").trim();
  return /^\d{17,20}$/.test(cleaned) ? cleaned : "";
}

/**
 * Parse flexible voice duration inputs:
 * - "616" or "616.8" -> hours
 * - "616j 51m" or "616h 51m" or "616 jam 51 menit"
 */
function parseVoiceDurationToMs(raw) {
  const text = String(raw || "").trim().toLowerCase().replace(/,/g, ".");
  if (!text) return null;

  const hmMatch = text.match(/^(\d+(?:\.\d+)?)\s*(?:j|jam|h|hr|hours?)\s*(?:(\d+)\s*(?:m|menit|min|minutes?))?$/i);
  if (hmMatch) {
    const hours = Number.parseFloat(hmMatch[1]);
    const mins = hmMatch[2] ? Number.parseInt(hmMatch[2], 10) : 0;
    if (Number.isFinite(hours) && hours >= 0) {
      return Math.round((hours * 60 + mins) * 60000);
    }
  }

  const plainHours = Number.parseFloat(text);
  if (Number.isFinite(plainHours) && plainHours >= 0) {
    return Math.round(plainHours * 3600000);
  }

  return null;
}

module.exports = {
  name: "setvoice",
  aliases: ["setvoicetime", "setvc"],
  description: "Set total jam voice member untuk leaderboard Top Voice (restore manual).",
  category: "admin",
  usage: "setvoice @user <jam | 616j 51m>",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await replyWithTemporaryMessage(message, "Kamu butuh permission Manage Server untuk command ini.", client);
      return;
    }

    const userId = extractUserId(args[0]);
    const rawDuration = args.slice(1).join(" ").trim();
    const durationMs = parseVoiceDurationToMs(rawDuration);

    if (!userId) {
      await replyWithTemporaryMessage(message, "Mention user atau masukkan User ID yang valid. Contoh: `fsetvoice @user 616j 51m`", client);
      return;
    }

    if (durationMs === null) {
      await replyWithTemporaryMessage(message, "Format durasi tidak valid. Contoh: `fsetvoice @user 616.8` atau `fsetvoice @user 616j 51m`", client);
      return;
    }

    setVoiceDuration(message.guild.id, userId, durationMs);
    const totalMinutes = Math.floor(durationMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;

    await refreshLeaderboardHubForGuild(message.guild, client, { force: true }).catch(() => false);

    await replyWithTemporaryMessage(
      message,
      `Total voice untuk <@${userId}> berhasil diset ke **${hours.toLocaleString("id-ID")} jam ${mins}m** dan papan Top Voice sudah diperbarui.`,
      client
    );
  }
};
