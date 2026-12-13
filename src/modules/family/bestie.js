const { buildBestieProposal } = require("./familySystem");

module.exports = {
  name: "bestie",
  aliases: ["besty", "bff"],
  description: "Ajak member menjadi Bestie resmi di Murphy (bebas jumlah bestie).",
  category: "general",
  usage: "bestie @member",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first();
    if (!target) {
      await message.reply("Tag member yang ingin kamu ajak jadi bestie! Contoh: `fbestie @user`");
      return;
    }
    const res = buildBestieProposal(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
