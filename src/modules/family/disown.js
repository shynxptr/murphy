const { buildDisownConfirmation } = require("./familySystem");

module.exports = {
  name: "disown",
  aliases: ["lepas"],
  description: "Lepas anak dari pohon keluargamu.",
  category: "general",
  usage: "disown [@anak]",
  async execute(message) {
    if (!message.guild) return;
    const target = message.mentions.members.first() || null;
    const res = buildDisownConfirmation(message.guild, message.member, target);
    if (!res.ok) {
      await message.reply(res.reason);
      return;
    }
    await message.reply(res.payload);
  }
};
