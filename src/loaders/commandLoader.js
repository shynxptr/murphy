const fs = require("node:fs");
const path = require("node:path");

const DISABLED_MODULE_DIRS = new Set([
  "levels",
  "shop",
  "profile",
  "staff-duty",
  "idcard",
  "private-rooms",
  "temp-voice",
  "name-requests",
  "suggestions",
  "music"
]);

const DISABLED_COMMAND_FILES = new Set([
  "refreshmusicboard.js",
  "setmusicboard.js",
  "sendnamepanel.js",
  "setnamelog.js",
  "setnamepanel.js",
  "setnamereview.js",
  "setnameroles.js",
  "sendtempvoiceinterface.js",
  "settempvoiceanchor.js",
  "settempvoicecategory.js",
  "settempvoicecreator.js",
  "settempvoicepanel.js"
]);

function getJavaScriptFiles(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });

  return entries.flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (DISABLED_MODULE_DIRS.has(entry.name)) {
        return [];
      }
      return getJavaScriptFiles(entryPath);
    }

    if (DISABLED_COMMAND_FILES.has(entry.name)) {
      return [];
    }

    return entry.name.endsWith(".js") ? [entryPath] : [];
  });
}

function loadCommands(client) {
  const commandsRoot = path.join(__dirname, "..", "modules");
  const commandFiles = getJavaScriptFiles(commandsRoot);

  for (const filePath of commandFiles) {
    const command = require(filePath);

    if (!command.name || typeof command.execute !== "function") {
      continue;
    }

    if (command.prefixEnabled === false) {
      continue;
    }

    const normalized = {
      category: command.category || "general",
      aliases: [],
      ...command
    };

    client.commands.set(normalized.name, normalized);
    client.commandIndex.set(normalized.name, normalized);

    for (const alias of normalized.aliases) {
      client.commandIndex.set(alias, normalized);
    }
  }
}

module.exports = {
  loadCommands
};
