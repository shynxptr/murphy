const { PermissionFlagsBits } = require("discord.js");
const { updateGuildSettings } = require("../../services/guildConfigService");
const { resolveTextChannel } = require("../../utils/channelResolver");

module.exports = {
  name: "setgoodbye",
  aliases: ["setleave", "setgoodbyechannel"],
  description: "Atur channel announce member keluar (goodbye). Pakai 'off' untuk mematikan.",
  category: "admin",
  usage: "setgoodbye [#channel | off]",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await message.reply("Kamu butuh permission Manage Server untuk command ini.");
      return;
    }

    const firstArg = (args[0] || "").trim().toLowerCase();

    if (firstArg === "off" || firstArg === "clear" || firstArg === "disable") {
      updateGuildSettings(message.guild.id, (current) => ({
        ...current,
        welcome: {
          ...client.config.welcome,
          ...(current.welcome || {}),
          goodbyeChannelId: ""
        }
      }));

      await message.reply("Announce member keluar (goodbye) dinonaktifkan.");
      return;
    }

    const channel = resolveTextChannel(message, args[0]);

    if (!channel) {
      await message.reply("Channel tidak valid. Mention channel teks atau jalankan di channel target.");
      return;
    }

    updateGuildSettings(message.guild.id, (current) => ({
      ...current,
      welcome: {
        ...client.config.welcome,
        ...(current.welcome || {}),
        goodbyeChannelId: channel.id
      }
    }));

    await message.reply(`Goodbye channel diset ke ${channel}. Gunakan \`ftestgoodbye\` untuk preview.`);
  }
};

