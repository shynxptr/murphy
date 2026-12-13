const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const {
  buildAdoptProposal,
  buildBestieProposal,
  buildCouplePayload,
  buildDisownConfirmation,
  buildDivorceConfirmation,
  buildFamilyTopEmbed,
  buildFamilyTreePayload,
  buildMarryProposal,
  buildRunawayConfirmation,
  buildUnbestieConfirmation,
  findMarriage,
  listMarriagesForUser,
  updateMarriageBio
} = require("./familySystem");

async function fetchGuildMember(guild, user) {
  if (!user) return null;
  return guild.members.cache.get(user.id)
    || guild.members.fetch(user.id).catch(() => null);
}

const slashData = new SlashCommandBuilder()
  .setName("family")
  .setDescription("Sistem Couple, Bestie, dan Pohon Keluarga ala Koya di Murphy")
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName("tree")
      .setDescription("Lihat gambar Pohon Keluarga (Orang Tua, Pasangan, Bestie, Saudara, Anak)")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member target (kosongkan = diri sendiri)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("couple")
      .setDescription("Lihat Kartu Couple / Bestie (hari bersama, Voice Duo, Streak, Bio)")
      .addUserOption((opt) =>
        opt.setName("pasangan").setDescription("Pasangan atau bestie yang ingin dilihat (opsional)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("marry")
      .setDescription("Lamar member untuk menjadi pasangan resmi (jumlah pasangan bebas!)")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member yang ingin kamu lamar").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("divorce")
      .setDescription("Akhiri pernikahan dengan pasangan")
      .addUserOption((opt) =>
        opt.setName("pasangan").setDescription("Pasangan yang dimaksud (wajib jika punya >1 pasangan)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("bestie")
      .setDescription("Ajak member menjadi Bestie resmi (jumlah bestie bebas!)")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member yang ingin diajak jadi bestie").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("unbestie")
      .setDescription("Akhiri status bestie dengan member")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Bestie yang dimaksud (wajib jika punya >1 bestie)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("adopt")
      .setDescription("Adopsi member menjadi anak di pohon keluargamu")
      .addUserOption((opt) =>
        opt.setName("member").setDescription("Member yang ingin diadopsi").setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("disown")
      .setDescription("Lepas anak dari pohon keluargamu")
      .addUserOption((opt) =>
        opt.setName("anak").setDescription("Anak yang dimaksud (wajib jika punya >1 anak)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("runaway")
      .setDescription("Kabur / keluar dari orang tuamu di pohon keluarga")
      .addUserOption((opt) =>
        opt.setName("orangtua").setDescription("Orang tua spesifik (kosongkan = kabur dari semua orang tua)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("bio")
      .setDescription("Ubah quote/bio yang tampil di Kartu Couple kamu")
      .addStringOption((opt) =>
        opt.setName("teks").setDescription("Quote / bio singkat (maks 140 karakter)").setMaxLength(140).setRequired(true)
      )
      .addUserOption((opt) =>
        opt.setName("pasangan").setDescription("Pasangan target (wajib jika punya >1 pasangan)").setRequired(false)
      )
  )
  .addSubcommand((sub) =>
    sub.setName("top").setDescription("Lihat Leaderboard Pasangan Terawet & Keluarga Terbesar di Murphy")
  );

module.exports = {
  name: "family",
  aliases: ["tree", "keluarga", "familytree"],
  description: "Lihat gambar Pohon Keluarga (Orang Tua, Pasangan, Bestie, Saudara, Anak).",
  category: "general",
  usage: "family [@member]",
  slashData,
  async execute(message) {
    if (!message.guild) return;
    const targetMember = message.mentions.members.first() || message.member;
    if (!targetMember || targetMember.user.bot) {
      await message.reply("Member tidak valid atau merupakan bot.");
      return;
    }
    const payload = await buildFamilyTreePayload(message.guild, targetMember.id);
    await message.reply(payload);
  },
  async executeSlash(interaction) {
    if (!interaction.inGuild()) {
      await interaction.reply({ content: "Command ini hanya bisa dipakai di server.", flags: MessageFlags.Ephemeral });
      return;
    }

    const sub = interaction.options.getSubcommand();

    if (sub === "top") {
      await interaction.reply({ embeds: [buildFamilyTopEmbed(interaction.guild)] });
      return;
    }

    if (sub === "tree") {
      const targetUser = interaction.options.getUser("member") || interaction.user;
      if (targetUser.bot) {
        await interaction.reply({ content: "Bot tidak punya pohon keluarga ya!", flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply();
      const payload = await buildFamilyTreePayload(interaction.guild, targetUser.id);
      await interaction.editReply(payload);
      return;
    }

    if (sub === "couple") {
      const partnerUser = interaction.options.getUser("pasangan");
      await interaction.deferReply();
      const res = await buildCouplePayload(interaction.guild, interaction.user.id, partnerUser?.id || null);
      if (!res.ok) {
        await interaction.editReply({ content: res.reason });
        return;
      }
      await interaction.editReply(res.payload);
      return;
    }

    if (sub === "bio") {
      const text = interaction.options.getString("teks", true).trim();
      const partnerUser = interaction.options.getUser("pasangan");
      const marriages = listMarriagesForUser(interaction.guildId, interaction.user.id);

      if (!marriages.length) {
        await interaction.reply({ content: "Kamu belum menikah dengan siapapun.", flags: MessageFlags.Ephemeral });
        return;
      }

      let partnerId = partnerUser?.id || "";
      if (!partnerId) {
        if (marriages.length === 1) {
          partnerId = marriages[0].userIds.find((id) => id !== interaction.user.id);
        } else {
          await interaction.reply({
            content: "Kamu punya lebih dari 1 pasangan — pilih opsi `pasangan:` yang mau diubah bio-nya ya!",
            flags: MessageFlags.Ephemeral
          });
          return;
        }
      }

      if (!findMarriage(interaction.guildId, interaction.user.id, partnerId)) {
        await interaction.reply({ content: `Kamu tidak sedang menikah dengan <@${partnerId}>.`, flags: MessageFlags.Ephemeral });
        return;
      }

      updateMarriageBio(interaction.guildId, interaction.user.id, partnerId, text);
      await interaction.reply({
        content: `Bio couple kamu & <@${partnerId}> berhasil diubah menjadi:\n> "${text}"`,
        allowedMentions: { parse: [] }
      });
      return;
    }

    if (sub === "marry") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("member", true));
      const res = buildMarryProposal(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "bestie") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("member", true));
      const res = buildBestieProposal(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "adopt") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("member", true));
      const res = buildAdoptProposal(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "divorce") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("pasangan"));
      const res = buildDivorceConfirmation(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "unbestie") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("member"));
      const res = buildUnbestieConfirmation(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "disown") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("anak"));
      const res = buildDisownConfirmation(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
      return;
    }

    if (sub === "runaway") {
      const targetMember = await fetchGuildMember(interaction.guild, interaction.options.getUser("orangtua"));
      const res = buildRunawayConfirmation(interaction.guild, interaction.member, targetMember);
      if (!res.ok) {
        await interaction.reply({ content: res.reason, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply(res.payload);
    }
  }
};
