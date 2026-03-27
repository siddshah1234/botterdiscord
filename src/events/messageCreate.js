const { Events } = require('discord.js');
const settingsService = require('../services/settingsService');
const memoryService = require('../services/memoryService');
const openaiService = require('../services/openaiService');
const { splitMessage } = require('../utils/splitMessage');
const { AUTO_REPLY_COOLDOWN_MS, BOT_NAME } = require('../config/constants');
const logger = require('../services/logger');
const moderationService = require('../services/moderationService');

const lastReplyByChannel = new Map();

function wasMentioned(message, clientUserId) {
  return message.mentions.users.has(clientUserId);
}

function addressedByName(content) {
  const t = String(content || '').trim();
  const re = new RegExp(`^${BOT_NAME}\\b`, 'i');
  return re.test(t);
}

function canAutoReply(channelId) {
  const last = lastReplyByChannel.get(channelId) || 0;
  if (Date.now() - last < AUTO_REPLY_COOLDOWN_MS) return false;
  return true;
}

function markAutoReply(channelId) {
  lastReplyByChannel.set(channelId, Date.now());
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    if (!message.guild) return;
    if (message.author.bot) return;
    const text = String(message.content || '').trim();
    if (!text) return;

    const guildId = message.guild.id;
    const settings = settingsService.getSettings(guildId);
    const quick = moderationService.validateUserInputQuick(text);

    if (settings.memory_enabled && quick.ok) {
      memoryService.recordMessage({
        guildId,
        channelId: message.channel.id,
        authorId: message.author.id,
        authorName: message.member?.displayName || message.author.username,
        content: text,
      });
    }

    const clientId = message.client.user.id;
    const mentioned = wasMentioned(message, clientId);
    const addressed = settings.replies_enabled && addressedByName(text) && !mentioned;

    if (!mentioned && !addressed) return;
    if (!canAutoReply(message.channel.id)) return;

    if (!quick.ok) return;

    markAutoReply(message.channel.id);

    let context = '';
    if (settings.memory_enabled) {
      const rows = memoryService.getRecentChannelMessages(guildId, message.channel.id, 35);
      context = memoryService.formatContextLines(rows);
    }

    const fallback = `${BOT_NAME} is here. You rang?`;

    try {
      const replyText = await openaiService.safeGenerate(
        () =>
          openaiService.autoReplyResponse({
            messageContent: text,
            channelContext: context,
            profanityLevel: settings.profanity_level,
          }),
        fallback
      );
      const parts = splitMessage(replyText);
      await message.reply({ content: parts[0] });
      for (let i = 1; i < parts.length; i += 1) {
        await message.channel.send({ content: parts[i] });
      }
    } catch (e) {
      logger.error('Auto-reply failed', e);
      await message.reply({ content: fallback }).catch(() => null);
    }
  },
};
