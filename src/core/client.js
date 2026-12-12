const { Client, Collection, GatewayIntentBits, Options, Partials } = require("discord.js");
const { config } = require("../config");

function createBotClient() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildInvites,
      GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Channel, Partials.Message],
    rest: {
      timeout: 45_000
    },
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: {
        interval: 1800,
        lifetime: 3600
      }
    }
  });

  client.commands = new Collection();
  client.commandIndex = new Collection();
  client.slashCommands = new Collection();
  client.config = config;

  return client;
}

module.exports = {
  createBotClient
};
