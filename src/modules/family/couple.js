const { buildCouplePayload } = require("./familySystem");

module.exports = {
  name: "couple",
  aliases: ["ship", "pasangan"],
  description: "Lihat Kartu Couple / Bestie (hari bersama, Voice Duo, Streak, & Bio).",
  category: "general",
  usage: "couple [@pasangan / @bestie]",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first() || null;
    const res = await buildCouplePayload(message.guild, message.author.id, target?.id || null);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
