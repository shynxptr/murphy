const { buildUnbestieConfirmation } = require("./familySystem");

module.exports = {
  name: "unbestie",
  aliases: ["removebestie"],
  description: "Akhiri status bestie dengan member.",
  category: "general",
  usage: "unbestie [@bestie]",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first() || null;
    const res = buildUnbestieConfirmation(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
