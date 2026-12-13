const { buildDivorceConfirmation } = require("./familySystem");

module.exports = {
  name: "divorce",
  aliases: ["cerai"],
  description: "Akhiri pernikahan dengan pasangan.",
  category: "general",
  usage: "divorce [@pasangan]",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first() || null;
    const res = buildDivorceConfirmation(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
