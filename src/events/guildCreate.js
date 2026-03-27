const { Events } = require('discord.js');
const settingsService = require('../services/settingsService');
const logger = require('../services/logger');
const { BOT_NAME } = require('../config/constants');

module.exports = {
  name: Events.GuildCreate,
  execute(guild) {
    try {
      settingsService.ensureGuildSettings(guild.id);
      logger.info(`Joined guild ${guild.name} (${guild.id}) — ${BOT_NAME} defaults ready`);
    } catch (e) {
      logger.error('guildCreate settings init failed', e);
    }
  },
};
