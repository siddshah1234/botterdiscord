const { VOICE_CMD_COOLDOWN_MS } = require('../config/constants');

const lastByGuild = new Map();

function allowVoiceCommand(guildId) {
  if (!guildId) return true;
  const now = Date.now();
  const last = lastByGuild.get(guildId) || 0;
  if (now - last < VOICE_CMD_COOLDOWN_MS) return false;
  lastByGuild.set(guildId, now);
  return true;
}

module.exports = { allowVoiceCommand };
