const { buildRunawayConfirmation } = require("./familySystem");

module.exports = {
  name: "runaway",
  aliases: ["kabur"],
  description: "Kabur / keluar dari orang tuamu di pohon keluarga.",
  category: "general",
  usage: "runaway [@orangtua]",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first() || null;
    const res = buildRunawayConfirmation(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
