const { PermissionFlagsBits } = require("discord.js");
const { resolveTextChannel } = require("../../utils/channelResolver");
const { sendGoodbyeMessage } = require("../community/goodbye");

module.exports = {
  name: "testgoodbye",
  aliases: ["testleave"],
  description: "Preview goodbye message di channel target atau channel goodbye aktif.",
  category: "admin",
  usage: "testgoodbye [#channel]",
  async execute(message, args, client) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      await message.reply("Kamu butuh permission Manage Server untuk command ini.");
      return;
    }

    const targetChannel = args[0] ? resolveTextChannel(message, args[0]) : null;

    if (args[0] && !targetChannel) {
      await message.reply("Channel tidak valid. Mention channel teks yang benar.");
      return;
    }

    const sent = await sendGoodbyeMessage(message.member, client, targetChannel);

    if (!sent) {
      await message.reply("Goodbye channel belum diatur. Set dulu pakai `fsetgoodbye #channel`.");
      return;
    }

    await message.reply(
      targetChannel
        ? `Preview goodbye dikirim ke ${targetChannel}.`
        : "Preview goodbye dikirim ke goodbye channel aktif."
    );
  }
};

