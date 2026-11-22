const { sendPublicWelcomeMessage, sendWelcomeMessage } = require("../modules/community/welcome");
const { handleGuildMemberAdd } = require("../modules/invites/inviteTracker");

module.exports = {
  name: "guildMemberAdd",
  async execute(member, client) {
    await Promise.allSettled([
      handleGuildMemberAdd(member, client).catch((error) => {
        console.error(`Failed to track invite for member ${member.id}:`, error);
      }),
      sendWelcomeMessage(member, client).catch((error) => {
        console.error(`Failed to send welcome message for member ${member.id}:`, error);
      }),
      sendPublicWelcomeMessage(member, client).catch((error) => {
        console.error(`Failed to send public welcome message for member ${member.id}:`, error);
      })
    ]);
  }
};
