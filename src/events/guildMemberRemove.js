const { handleGuildMemberRemove } = require("../modules/invites/inviteTracker");
const { sendGoodbyeMessage } = require("../modules/community/goodbye");

module.exports = {
  name: "guildMemberRemove",
  async execute(member, client) {
    try {
      handleGuildMemberRemove(member);
    } catch (error) {
      console.error(`Failed to handle member leave invite tracking for ${member?.id}:`, error);
    }

    if (member && !member.user?.bot) {
      await sendGoodbyeMessage(member, client).catch((error) => {
        console.error(`Failed to send goodbye message for ${member?.id}:`, error);
      });
    }
  }
};
