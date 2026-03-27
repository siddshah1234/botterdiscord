require('dotenv').config();

function required(name) {
  const v = process.env[name];
  if (v === undefined || String(v).trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return String(v).trim();
}

function optional(name, fallback = '') {
  const v = process.env[name];
  if (v === undefined || String(v).trim() === '') return fallback;
  return String(v).trim();
}

const config = {
  discordToken: required('DISCORD_TOKEN'),
  discordClientId: required('DISCORD_CLIENT_ID'),
  discordGuildId: optional('DISCORD_GUILD_ID', ''),
  openaiApiKey: required('OPENAI_API_KEY'),
  openaiModel: optional('OPENAI_MODEL', 'gpt-4o-mini'),
  openaiTtsModel: optional('OPENAI_TTS_MODEL', 'tts-1'),
  openaiTtsVoice: optional('OPENAI_TTS_VOICE', 'alloy'),
  spotifyClientId: optional('SPOTIFY_CLIENT_ID', ''),
  spotifyClientSecret: optional('SPOTIFY_CLIENT_SECRET', ''),
  recapCron: optional('RECAP_CRON', '0 9 * * *'),
  port: parseInt(optional('PORT', '3000'), 10) || 3000,
};

module.exports = { config };
