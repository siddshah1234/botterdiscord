try {
  const ffmpegStatic = require('ffmpeg-static');
  if (ffmpegStatic) {
    process.env.FFMPEG_PATH = ffmpegStatic;
  }
} catch (_) {
  /* optional at dev time; voice features need ffmpeg on PATH or ffmpeg-static */
}

const {
  Client,
  Collection,
  GatewayIntentBits,
  Partials,
} = require('discord.js');
const express = require('express');
const fs = require('fs');
const path = require('path');
const cron = require('node-cron');

const { config } = require('./config/env');
const { initDatabase } = require('./db/init');
const logger = require('./services/logger');

/**
 * Prefetch yt-dlp after startup tick so .env (via config) is loaded and we don’t block the sync boot path.
 * Respects YTDLP_DISABLE_DOWNLOAD. Never throws to the top level.
 */
function scheduleYtDlpPrefetch() {
  /** @distube/yt-dlp treats any non-empty YTDLP_DISABLE_DOWNLOAD as true. */
  if (String(process.env.YTDLP_DISABLE_DOWNLOAD || '').trim()) {
    logger.info('yt-dlp prefetch skipped (YTDLP_DISABLE_DOWNLOAD is set)');
    return;
  }
  try {
    const { download } = require('@distube/yt-dlp');
    setImmediate(() => {
      void download()
        .then((v) => logger.info(`yt-dlp binary ready (${v})`))
        .catch((e) => logger.warn('yt-dlp prefetch failed (will retry on /play)', e.message || e));
    });
  } catch (e) {
    logger.warn('yt-dlp module unavailable for prefetch', e.message || e);
  }
}

scheduleYtDlpPrefetch();

if (!config.spotifyClientId || !config.spotifyClientSecret) {
  logger.warn('Spotify playlist support is limited: set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env');
} else {
  logger.info('Spotify API credentials detected (playlist/album link parsing enabled)');
}

const settingsService = require('./services/settingsService');
const recapService = require('./services/recapService');
const { splitMessage } = require('./utils/splitMessage');
const { BOT_NAME } = require('./config/constants');

initDatabase();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Channel],
});

client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter((f) => f.endsWith('.js'))) {
  const cmd = require(path.join(commandsPath, file));
  client.commands.set(cmd.data.name, cmd);
}

const eventsPath = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsPath).filter((f) => f.endsWith('.js'))) {
  const evt = require(path.join(eventsPath, file));
  if (evt.once) {
    client.once(evt.name, (...args) => evt.execute(...args));
  } else {
    client.on(evt.name, (...args) => evt.execute(...args));
  }
}

const app = express();
app.get('/health', (_req, res) => {
  res.status(200).type('text/plain').send('ok');
});

const listenPort = Number(process.env.PORT) || config.port || 3000;
app.listen(listenPort, () => {
  logger.info(`HTTP listening on port ${listenPort} (/health)`);
});

function scheduleRecapJob() {
  const expr = config.recapCron;
  if (!cron.validate(expr)) {
    logger.warn(`Invalid RECAP_CRON "${expr}" — daily recap scheduler disabled`);
    return;
  }
  cron.schedule(expr, async () => {
    const targets = settingsService.getRecapTargets();
    for (const t of targets) {
      try {
        const guild =
          client.guilds.cache.get(t.guildId) ||
          (await client.guilds.fetch(t.guildId).catch(() => null));
        if (!guild) continue;
        const channel =
          guild.channels.cache.get(t.channelId) ||
          (await guild.channels.fetch(t.channelId).catch(() => null));
        if (!channel || !channel.isTextBased()) continue;
        const settings = settingsService.getSettings(t.guildId);
        const text = await recapService.buildDailyRecapForGuild(t.guildId, settings);
        const parts = splitMessage(text);
        await channel.send({ content: parts[0] });
        for (let i = 1; i < parts.length; i += 1) {
          await channel.send({ content: parts[i] });
        }
      } catch (e) {
        logger.error(`Recap post failed for guild ${t.guildId}`, e);
      }
    }
  });
  logger.info(`Daily recap cron scheduled: ${expr} (host timezone: ${process.env.TZ || 'default'})`);
}

(async () => {
  try {
    const sodium = require('libsodium-wrappers');
    await sodium.ready;
  } catch (e) {
    logger.warn('libsodium-wrappers init skipped', e.message || e);
  }

  try {
    await client.login(config.discordToken);
    scheduleRecapJob();
  } catch (e) {
    logger.error('Discord login failed', e);
    process.exit(1);
  }
})();

process.on('SIGINT', () => {
  logger.info('Shutting down…');
  client.destroy();
  process.exit(0);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', reason);
});

logger.info(`${BOT_NAME} starting…`);
