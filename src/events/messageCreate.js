const { parsePrefixedCommand } = require("../utils/commandContext");
const {
  buildAdminAccessState,
  isProtectedPrefixedCommand,
  withScopedAdminAccess
} = require("../utils/adminAccess");
const { buildBotPermissionAccessState } = require("../utils/botPermissions");
const { handleAutomodMessage } = require("../modules/automod/automodSystem");
const { handleCountingMessage } = require("../modules/counting/countingSystem");
const {
  handleBlockedGeneralChannelCommand,
  trackChatMessage
} = require("../modules/leaderboards/leaderboardSystem");
const { handleStreakMessage } = require("../modules/streak/streakSystem");
const { handleStickyMessage } = require("../modules/sticky/stickySystem");
const { handleCustomRoleTicketMessage } = require("../modules/custom-roles/customRoleSystem");
const {
  clearAfkFromMessage,
  isAfkCommandContext,
  notifyMentionedAfkUsers,
  parseQuestionAfkCommand
} = require("../modules/afk/afkSystem");
const { handleAutoThreadMessage } = require("../modules/autothread/autoThreadSystem");
const { trackMvpChatMessage } = require("../modules/mvp/mvpSystem");
const { trackStaffMvpChatMessage } = require("../modules/mvp/staffMvpSystem");
const { handleSocialWebhookBridgeMessage } = require("../modules/social-alerts/socialAlertSystem");
const { handleDonationWebhookBridgeMessage } = require("../modules/donations/donationSystem");

module.exports = {
  name: "messageCreate",
  async execute(message, client) {
    if (!message.guild) {
      return;
    }

    if (message.author.bot) {
      if (message.webhookId) {
        const handledWebhook = await handleSocialWebhookBridgeMessage(message, client);
        if (handledWebhook) {
          return;
        }
        const handledDonationWebhook = await handleDonationWebhookBridgeMessage(message, client);
        if (handledDonationWebhook) {
          return;
        }
      }

      await handleStickyMessage(message, client);
      return;
    }

    // Track chat message di background (non-blocking) supaya command tidak ikut telat respon.
    trackChatMessage(message, client).catch((error) => {
      console.error("Failed to track chat message:", error);
    });

    trackMvpChatMessage(message, client).catch((error) => {
      console.error("Failed to track MVP chat message:", error);
    });

    trackStaffMvpChatMessage(message, client).catch((error) => {
      console.error("Failed to track Staff MVP chat message:", error);
    });

    const questionAfkContext = parseQuestionAfkCommand(message.content);

    if (questionAfkContext) {
      const afkCommand = client.commandIndex.get("afk");

      if (afkCommand) {
        try {
          await afkCommand.execute(message, questionAfkContext.args, client);
        } catch (error) {
          console.error('Failed to execute AFK shortcut command "?afk":', error);
          await message.reply("Terjadi error saat mengaktifkan status AFK.");
        }
      }

      await handleStickyMessage(message, client);
      return;
    }

    const customRoleMessageHandled = await handleCustomRoleTicketMessage(message, client);

    if (customRoleMessageHandled) {
      return;
    }

    const automodHandled = await handleAutomodMessage(message);

    if (automodHandled) {
      return;
    }

    const context = parsePrefixedCommand(message.content, client.config.prefix);

    const blockedCommand = await handleBlockedGeneralChannelCommand(message, client, context);

    if (blockedCommand) {
      return;
    }

    const streakHandled = await handleStreakMessage(message, client, {
      hasPrefixedCommand: Boolean(context)
    });

    if (streakHandled) {
      return;
    }

    if (!isAfkCommandContext(context)) {
      await clearAfkFromMessage(message);
    }

    if (!context) {
      await notifyMentionedAfkUsers(message);
      await handleAutoThreadMessage(message, client);
      await handleCountingMessage(message, client);
      await handleStickyMessage(message, client);
      return;
    }

    const command = client.commandIndex.get(context.commandName);

    if (!command) {
      await handleStickyMessage(message, client);
      return;
    }

    try {
      if (command.botOwnerOnly) {
        const access = await buildAdminAccessState(message.member, client);

        if (!access.botOwner) {
          await message.reply("Command ini hanya bisa dipakai oleh bot owner.");
          return;
        }
      } else if (command.requiredAccess) {
        const access = await buildBotPermissionAccessState(message.member, command.requiredAccess, client);

        if (!access.hasAccess) {
          await message.reply(`Kamu tidak punya akses bot \`${access.accessName}\` untuk memakai command ini.`);
          return;
        }
      } else if (isProtectedPrefixedCommand(command)) {
        const access = await buildAdminAccessState(message.member, client);

        if (!access.hasAccess) {
          await message.reply("Command admin ini hanya bisa dipakai oleh admin yang sudah diset bot owner.");
          return;
        }
      }

      await withScopedAdminAccess(message.member, client, async () => {
        await command.execute(message, context.args, client);
      });
    } catch (error) {
      console.error(`Failed to execute command "${context.commandName}":`, error);
      await message.reply("Terjadi error saat menjalankan command.");
    }

    await handleStickyMessage(message, client);
  }
};
