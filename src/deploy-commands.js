/**
 * Register slash commands with Discord.
 * Requires: DISCORD_TOKEN, DISCORD_CLIENT_ID
 *
 * If DISCORD_GUILD_ID is set to a valid snowflake, commands deploy to that guild only (instant).
 * If unset or invalid, commands deploy globally (can take up to ~1 hour to appear everywhere).
 *
 * Loads every module in src/commands/*.js that exports SlashCommandBuilder `data`.
 * Fails fast on duplicate command names.
 */
require('dotenv').config();

const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const logger = require('./services/logger');

const SNOWFLAKE_RE = /^\d{17,20}$/;

const token = process.env.DISCORD_TOKEN?.trim();
const clientId = process.env.DISCORD_CLIENT_ID?.trim();
const guildIdRaw = process.env.DISCORD_GUILD_ID?.trim();
const guildId = guildIdRaw && SNOWFLAKE_RE.test(guildIdRaw) ? guildIdRaw : null;

if (!token || !clientId) {
  logger.error('DISCORD_TOKEN and DISCORD_CLIENT_ID are required to deploy commands.');
  process.exit(1);
}

if (!SNOWFLAKE_RE.test(clientId)) {
  logger.error(
    `DISCORD_CLIENT_ID must be a numeric application ID (17–20 digits). Got "${clientId}".`,
  );
  process.exit(1);
}

if (guildIdRaw && !guildId) {
  logger.warn(
    `DISCORD_GUILD_ID is set ("${guildIdRaw}") but is not a valid snowflake — deploying GLOBAL commands instead.`,
  );
}

const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs
  .readdirSync(commandsPath)
  .filter((f) => f.endsWith('.js'))
  .sort();

const commands = [];
const seenNames = new Set();

for (const file of commandFiles) {
  const cmd = require(path.join(commandsPath, file));
  if (cmd.data && typeof cmd.data.toJSON === 'function') {
    const json = cmd.data.toJSON();
    const name = json.name;
    if (seenNames.has(name)) {
      logger.error(`Duplicate slash command name "${name}" (${file}). Fix before deploying.`);
      process.exit(1);
    }
    seenNames.add(name);
    commands.push(json);
  } else {
    logger.warn(`Skipping ${file}: missing SlashCommandBuilder export`);
  }
}

const commandNames = [...seenNames].sort();
logger.info(`Prepared ${commands.length} slash commands: ${commandNames.join(', ')}`);

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  try {
    if (guildId) {
      logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      logger.info('  DEPLOY TARGET: GUILD (instant in that server only)');
      logger.info(`  Application (client) ID: ${clientId}`);
      logger.info(`  Guild ID: ${guildId}`);
      logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
      logger.info(`OK — ${commands.length} guild command(s) PUT for guild ${guildId}.`);
    } else {
      logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      logger.info('  DEPLOY TARGET: GLOBAL (every server that has the bot)');
      logger.info(`  Application (client) ID: ${clientId}`);
      logger.warn('  Discord may take up to ~1 HOUR to show new/updated global commands.');
      logger.info('  Tip: set DISCORD_GUILD_ID for a test server to deploy instantly.');
      logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
      logger.info(`OK — ${commands.length} global command(s) PUT for application ${clientId}.`);
    }
  } catch (e) {
    logger.error('Command deploy failed', e);
    process.exit(1);
  }
})();
