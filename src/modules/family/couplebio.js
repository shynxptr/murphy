const { findMarriage, listMarriagesForUser, updateMarriageBio } = require("./familySystem");

module.exports = {
  name: "couplebio",
  aliases: ["biocouple"],
  description: "Set quote/bio yang tampil di Kartu Couple kamu.",
  category: "general",
  usage: "couplebio [@pasangan] <teks bio>",
  async execute(message, args) {
    if (!message.guild) return;
    const marriages = listMarriagesForUser(message.guild.id, message.author.id);
    if (!marriages.length) {
      await message.reply("Kamu belum menikah dengan siapapun. Pakai `fmarry @user` dulu!");
      return;
    }

    const mentioned = message.mentions.members.first() || null;
    const cleanedArgs = mentioned ? args.filter((a) => !a.includes(mentioned.id)) : args;
    const bioText = cleanedArgs.join(" ").trim();

    if (!bioText) {
      await message.reply("Tulis teks bio-nya ya! Contoh: `fcouplebio Selalu bareng di Murphy!` atau `fcouplebio @pasangan <teks>`.");
      return;
    }

    let partnerId = mentioned?.id || "";
    if (!partnerId) {
      if (marriages.length === 1) {
        partnerId = marriages[0].userIds.find((id) => id !== message.author.id);
      } else {
        await message.reply("Kamu punya lebih dari 1 pasangan — tag pasangan yang dimaksud: `fcouplebio @pasangan <teks>`.");
        return;
      }
    }

    if (!findMarriage(message.guild.id, message.author.id, partnerId)) {
      await message.reply(`Kamu tidak sedang menikah dengan <@${partnerId}>.`);
      return;
    }

    updateMarriageBio(message.guild.id, message.author.id, partnerId, bioText.slice(0, 140));
    await message.reply({
      content: `Bio couple kamu & <@${partnerId}> berhasil disimpan:\n> "${bioText.slice(0, 140)}"`,
      allowedMentions: { parse: [] }
    });
  }
};
