const { buildFamilyTopEmbed } = require("./familySystem");

module.exports = {
  name: "marrytop",
  aliases: ["familytop", "coupletop", "topfamily"],
  description: "Lihat Leaderboard Pasangan Terawet & Keluarga Terbesar di Murphy.",
  category: "general",
  usage: "marrytop",
  async execute(message) {
    if (!message.guild) return;
    await message.reply({ embeds: [buildFamilyTopEmbed(message.guild)] });
  }
};
