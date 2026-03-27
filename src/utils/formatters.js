const { BOT_NAME } = require('../config/constants');

function formatSettingsEmbedDescription(settings) {
  if (!settings) return 'No settings found.';
  const lines = [
    `**Profanity:** ${settings.profanity_level}`,
    `**Default roast intensity:** ${settings.roast_level}`,
    `**Message memory:** ${settings.memory_enabled ? 'on' : 'off'}`,
    `**Auto-replies:** ${settings.replies_enabled ? 'on' : 'off'}`,
    `**Daily recap:** ${settings.recap_enabled ? 'on' : 'off'}`,
    `**Recap channel:** ${settings.recap_channel_id ? `<#${settings.recap_channel_id}>` : 'not set'}`,
  ];
  return lines.join('\n');
}

function fallbackAskError() {
  return "Brain.exe stopped responding. Try again in a sec — or don't, I'm not your supervisor.";
}

function fallbackRoastRejected() {
  return "That roast was gonna cross a line. Let's keep it friend-group energy, not a tribunal.";
}

function fallbackGeneric() {
  return `${BOT_NAME} hit a snag. Blame the cloud, not your vibes.`;
}

module.exports = {
  formatSettingsEmbedDescription,
  fallbackAskError,
  fallbackRoastRejected,
  fallbackGeneric,
};
