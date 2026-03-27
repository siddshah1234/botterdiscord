const { Events, ActivityType } = require('discord.js');
const logger = require('../services/logger');
const { BOT_NAME } = require('../config/constants');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    logger.info(`Logged in as ${client.user.tag}`);
    client.user.setActivity('your nonsense', { type: ActivityType.Watching });
    logger.info(`${BOT_NAME} is online in ${client.guilds.cache.size} server(s)`);
  },
};
