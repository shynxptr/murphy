const { AttachmentBuilder, ChannelType, EmbedBuilder } = require("discord.js");
const fs = require("node:fs");
const path = require("node:path");
const { getEffectiveGuildSettings } = require("../../utils/guildSettings");

const GIF_PATH = path.join(__dirname, "..", "..", "..", "assets", "bannergif.gif");

function buildGoodbyeEmbed(member, accentColor, includeGif = true) {
  const userTag = member.user?.tag || member.user?.username || member.displayName || "Member";
  const memberCount = member.guild?.memberCount ?? 0;

  const embed = new EmbedBuilder()
    .setColor(accentColor || "#111111")
    .setDescription(
      `<@${member.id}> (**${userTag}**) telah meninggalkan **Murphy**. Sekarang tersisa **${memberCount}** member.`
    )
    .setFooter({
      text: "Murphy. | path of our own."
    })
    .setTimestamp();

  if (includeGif) {
    embed.setImage("attachment://bannergif.gif");
  }

  return embed;
}

async function sendGoodbyeMessage(member, client, channelOverride = null) {
  if (!member?.guild) {
    return false;
  }

  const { welcome } = getEffectiveGuildSettings(member.guild.id, client);
  const channelId = channelOverride?.id || welcome?.goodbyeChannelId || process.env.GOODBYE_CHANNEL_ID || "";

  if (!channelId) {
    return false;
  }

  const targetChannel = channelOverride
    || member.guild.channels.cache.get(channelId)
    || await member.guild.channels.fetch(channelId).catch(() => null);

  if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
    return false;
  }

  const hasGif = fs.existsSync(GIF_PATH);
  const accentColor = welcome?.accentColor || "#111111";

  if (hasGif) {
    try {
      const gifAttachment = new AttachmentBuilder(GIF_PATH, { name: "bannergif.gif" });
      await targetChannel.send({
        embeds: [buildGoodbyeEmbed(member, accentColor, true)],
        files: [gifAttachment]
      });
      return true;
    } catch (error) {
      console.error(`[Goodbye] Failed to send goodbye with gif for ${member.id}, retrying without gif:`, error);
    }
  }

  await targetChannel.send({
    embeds: [buildGoodbyeEmbed(member, accentColor, false)]
  });
  return true;
}

module.exports = {
  buildGoodbyeEmbed,
  sendGoodbyeMessage
};

