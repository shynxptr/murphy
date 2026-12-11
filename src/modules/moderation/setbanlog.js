const { ChannelType, PermissionFlagsBits } = require("discord.js");
const { resolveLogChannel } = require("../../utils/channelResolver");
const { getModLogSettings, setModLogChannelForCategory } = require("./modLogSystem");
const { replyWithError, replyWithSuccess } = require("./commandHelpers");

module.exports = {
  name: "setbanlog",
  aliases: ["banlog", "setbannedlog"],
  description: "Atur channel text/forum untuk banned & unban log.",
  category: "admin",
  usage: "setbanlog [#channel | status | off]",
  async execute(message, args) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await replyWithError(message, "Kamu butuh permission Manage Server untuk command ini.");
      return;
    }

    const firstArg = (args[0] || "").trim().toLowerCase();

    if (firstArg === "status") {
      const settings = getModLogSettings(message.guild.id);
      const channelId = settings.logChannels?.ban;
      await replyWithSuccess(
        message,
        channelId
          ? `Banned log saat ini aktif di <#${channelId}>.`
          : "Banned log belum diatur. Gunakan `fsetbanlog #channel` atau `/modlogchannel set kategori:Ban/Unban channel:#channel`."
      );
      return;
    }

    if (firstArg === "off" || firstArg === "clear" || firstArg === "disable") {
      setModLogChannelForCategory(message.guild.id, "ban", "");
      await replyWithSuccess(message, "Banned log berhasil dinonaktifkan.");
      return;
    }

    const channel = resolveLogChannel(message, args[0]);

    if (!channel) {
      await replyWithError(message, "Channel tidak valid. Mention channel teks/forum atau jalankan di channel target.");
      return;
    }

    setModLogChannelForCategory(message.guild.id, "ban", channel.id);
    const typeLabel = channel.type === ChannelType.GuildForum ? "Forum" : "Text";
    await replyWithSuccess(
      message,
      `Banned & Unban log diset ke ${channel} (${typeLabel} channel). Semua ban/unban (via bot maupun manual Discord) akan otomatis tercatat di sana.`
    );
  }
};
