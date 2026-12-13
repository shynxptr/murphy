const { buildAdoptProposal } = require("./familySystem");

module.exports = {
  name: "adopt",
  aliases: ["adopsi"],
  description: "Adopsi member menjadi anak di pohon keluargamu.",
  category: "general",
  usage: "adopt @member",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first();
    if (!target) {
      await message.reply("Tag member yang ingin kamu adopsi! Contoh: `fadopt @user`");
      return;
    }
    const res = buildAdoptProposal(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
