const { buildMarryProposal } = require("./familySystem");

module.exports = {
  name: "marry",
  aliases: ["propose", "nikah"],
  description: "Lamar member untuk menjadi pasangan resmi di Murphy (bebas jumlah pasangan).",
  category: "general",
  usage: "marry @member",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first();
    if (!target) {
      await message.reply("Tag member yang ingin kamu lamar! Contoh: `fmarry @user`");
      return;
    }
    const res = buildMarryProposal(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
