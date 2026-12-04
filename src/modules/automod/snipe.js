const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const { getAutomodSnipes, getGuildAutomodSnipes } = require("./automodSystem");
const { hasBotPermissionAccess } = require("../../utils/botPermissions");

async function canUseAutomodSnipe(member, client) {
  if (!member?.guild) {
    return false;
  }

  if (
    member.permissions.has(PermissionFlagsBits.ManageMessages)
    || member.permissions.has(PermissionFlagsBits.ModerateMembers)
    || member.permissions.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }

  if (await hasBotPermissionAccess(member, "automod", client)) {
    return true;
  }

  if (await hasBotPermissionAccess(member, "moderation", client)) {
    return true;
  }

  return false;
}

function buildSnipeEmbed(entry, index, total, scopeLabel) {
  const deletedUnix = Math.floor((entry.deletedAt || Date.now()) / 1000);
  const contentValue = entry.content && entry.content !== "`[empty]`"
    ? entry.content.slice(0, 1024)
    : "`[tidak ada teks]`";

  const embed = new EmbedBuilder()
    .setColor("#ef4444")
    .setAuthor({
      name: `${entry.authorTag} (${entry.authorId || "Unknown"})`,
      iconURL: entry.authorAvatarUrl || undefined
    })
    .setTitle(`Automod Snipe • ${entry.ruleLabel || "Automod"}`)
    .setDescription(contentValue)
    .addFields(
      {
        name: "Pelaku",
        value: entry.authorId ? `<@${entry.authorId}>` : entry.authorTag,
        inline: true
      },
      {
        name: "Channel",
        value: `<#${entry.channelId}>`,
        inline: true
      },
      {
        name: "Waktu Dihapus",
        value: `<t:${deletedUnix}:R>`,
        inline: true
      },
      {
        name: "Trigger / Match",
        value: entry.details ? `\`${entry.details.slice(0, 200)}\`` : "`-`",
        inline: false
      }
    )
    .setFooter({
      text: `${scopeLabel} • #${index + 1} dari ${total} pesan automod tersimpan`
    })
    .setTimestamp(entry.deletedAt || Date.now());

  if (entry.attachments?.length) {
    const attachmentText = entry.attachments
      .map((item) => `[${item.name}](${item.url})`)
      .join("\n")
      .slice(0, 1024);

    embed.addFields({
      name: "Attachments",
      value: attachmentText,
      inline: false
    });
  }

  return embed;
}

const slashData = new SlashCommandBuilder()
  .setName("snipe")
  .setDescription("Lihat pesan terakhir yang dihapus oleh automod")
  .setDMPermission(false)
  .addIntegerOption((option) =>
    option
      .setName("nomor")
      .setDescription("Urutan pesan (1 = terbaru, default 1)")
      .setMinValue(1)
      .setMaxValue(25)
      .setRequired(false)
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Filter channel tertentu (kosongkan untuk channel ini)")
      .addChannelTypes(
        ChannelType.GuildText,
        ChannelType.GuildAnnouncement,
        ChannelType.PublicThread,
        ChannelType.PrivateThread
      )
      .setRequired(false)
  )
  .addStringOption((option) =>
    option
      .setName("scope")
      .setDescription("Cakupan pencarian snipe")
      .addChoices(
        { name: "Channel ini / pilihan", value: "channel" },
        { name: "Seluruh server", value: "server" }
      )
      .setRequired(false)
  );

module.exports = {
  name: "snipe",
  aliases: ["amsnipe", "automodsnipe"],
  description: "Lihat pesan terakhir yang dihapus oleh automod.",
  category: "automod",
  usage: "snipe [nomor | #channel [nomor] | all [nomor]]",
  slashData,
  async execute(message, args, client) {
    if (!await canUseAutomodSnipe(message.member, client)) {
      await message.reply("Kamu butuh permission Manage Messages / Moderate Members untuk memakai command ini.");
      return;
    }

    let scope = "channel";
    let targetChannelId = message.channel.id;
    let indexInput = 1;

    const firstArg = (args[0] || "").trim().toLowerCase();

    if (firstArg === "all" || firstArg === "server") {
      scope = "server";
      if (args[1]) {
        indexInput = Number.parseInt(args[1], 10);
      }
    } else if (/^<#\d+>$/.test(args[0] || "") || /^\d{17,20}$/.test(args[0] || "")) {
      targetChannelId = args[0].replace(/[<#>]/g, "");
      if (args[1]) {
        indexInput = Number.parseInt(args[1], 10);
      }
    } else if (args[0]) {
      indexInput = Number.parseInt(args[0], 10);
    }

    const list = scope === "server"
      ? getGuildAutomodSnipes(message.guild.id)
      : getAutomodSnipes(message.guild.id, targetChannelId);

    if (!list.length) {
      await message.reply(
        scope === "server"
          ? "Belum ada pesan yang dihapus automod di server ini sejak bot aktif."
          : `Belum ada pesan yang dihapus automod di <#${targetChannelId}> sejak bot aktif.`
      );
      return;
    }

    const safeIndex = Number.isInteger(indexInput) && indexInput >= 1
      ? Math.min(indexInput, list.length) - 1
      : 0;

    const entry = list[safeIndex];
    const scopeLabel = scope === "server" ? "Server Automod Snipe" : "Channel Automod Snipe";

    await message.reply({
      embeds: [buildSnipeEmbed(entry, safeIndex, list.length, scopeLabel)]
    });
  },
  async executeSlash(interaction, client) {
    if (!interaction.inGuild()) {
      await interaction.reply({
        content: "Command ini hanya bisa dipakai di server.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!await canUseAutomodSnipe(interaction.member, client)) {
      await interaction.reply({
        content: "Kamu butuh permission Manage Messages / Moderate Members untuk memakai command ini.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const nomor = interaction.options.getInteger("nomor") || 1;
    const channelOption = interaction.options.getChannel("channel");
    const scope = interaction.options.getString("scope") || (channelOption ? "channel" : "channel");
    const targetChannelId = channelOption?.id || interaction.channelId;

    const list = scope === "server"
      ? getGuildAutomodSnipes(interaction.guildId)
      : getAutomodSnipes(interaction.guildId, targetChannelId);

    if (!list.length) {
      await interaction.reply({
        content: scope === "server"
          ? "Belum ada pesan yang dihapus automod di server ini sejak bot aktif."
          : `Belum ada pesan yang dihapus automod di <#${targetChannelId}> sejak bot aktif.`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const safeIndex = Math.min(Math.max(1, nomor), list.length) - 1;
    const entry = list[safeIndex];
    const scopeLabel = scope === "server" ? "Server Automod Snipe" : "Channel Automod Snipe";

    await interaction.reply({
      embeds: [buildSnipeEmbed(entry, safeIndex, list.length, scopeLabel)],
      flags: MessageFlags.Ephemeral
    });
  }
};

