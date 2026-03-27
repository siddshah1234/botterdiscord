const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { PassThrough } = require('stream');
const {
  joinVoiceChannel,
  getVoiceConnection,
  createAudioPlayer,
  createAudioResource,
  demuxProbe,
  entersState,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  StreamType,
} = require('@discordjs/voice');
const play = require('play-dl');
const ytdl = require('@distube/ytdl-core');
const { download: downloadYtDlpBin } = require('@distube/yt-dlp');
const logger = require('./logger');
const { getMemberVoiceChannel, botCanUseVoice } = require('../utils/voice');
const { removeTempDir } = require('./ttsService');

const LOG = '[YouTube]';
/** Buffer between yt-dlp stdout and prism/ffmpeg (reduces backpressure glitches). */
const YTDLP_OUT_HWM = 1 << 24;

/**
 * play.stream() / stream_from_info use `new URL()` internally. Some play-dl paths return
 * relative URLs (e.g. /watch?v=...) or omit protocol — normalize to a canonical watch URL.
 * @param {string} [rawUrl]
 * @param {string} [videoId] 11-char id from YouTubeVideo when url is bad
 * @returns {string | null}
 */
function canonicalYoutubeWatchUrl(rawUrl, videoId) {
  let s = String(rawUrl || '').trim();
  if (s && !/^https?:\/\//i.test(s)) {
    if (s.startsWith('//')) s = `https:${s}`;
    else if (s.startsWith('/')) s = `https://www.youtube.com${s}`;
    else if (/^watch\?/i.test(s)) s = `https://www.youtube.com/${s}`;
  }
  if (s) {
    try {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\./, '');
      if (host === 'youtu.be') {
        const id = u.pathname.replace(/^\//, '').split('/')[0];
        if (/^[\w-]{11}$/.test(id)) {
          return `https://www.youtube.com/watch?v=${id}`;
        }
      }
      if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
        const v = u.searchParams.get('v');
        if (v && /^[\w-]{11}$/.test(v)) {
          return `https://www.youtube.com/watch?v=${v}`;
        }
        if (u.pathname.startsWith('/shorts/')) {
          const id = u.pathname.split('/')[2];
          if (id && /^[\w-]{11}$/.test(id)) {
            return `https://www.youtube.com/watch?v=${id}`;
          }
        }
        return u.href;
      }
      return u.href;
    } catch (_) {
      /* fall through to id */
    }
  }
  const idCandidate = String(videoId || '').trim() || (s ? play.extractID(s) : '');
  if (idCandidate && /^[\w-]{11}$/.test(idCandidate)) {
    return `https://www.youtube.com/watch?v=${idCandidate}`;
  }
  return null;
}

/** Reliable 11-char id for watch URL rebuild (extractID can throw on garbage). */
function extractYoutubeVideoId(watchUrl, hint) {
  const h = String(hint || '').trim();
  if (/^[\w-]{11}$/.test(h)) return h;
  try {
    const id = play.extractID(String(watchUrl || '').trim());
    if (id && typeof id === 'string' && /^[\w-]{11}$/.test(id)) return id;
  } catch (_) {
    /* ignore */
  }
  return null;
}

/**
 * Fallback order: play-dl (video_info + stream_from_info, then stream URL) → ytdl-core (usable URL only) → yt-dlp.
 */
function ytdlBinaryPath() {
  const exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  /** Do not use require.resolve('@distube/yt-dlp/package.json') — package "exports" omit it (Node 18+ ERR_PACKAGE_PATH_NOT_EXPORTED). */
  try {
    const mainFile = require.resolve('@distube/yt-dlp');
    return path.join(path.resolve(path.dirname(mainFile), '..'), 'bin', exe);
  } catch (_) {
    return path.join(__dirname, '..', '..', 'node_modules', '@distube', 'yt-dlp', 'bin', exe);
  }
}

let ytdlpDownloadPromise = null;
let spotifyTokenCache = null;

async function ensureYtDlpBinary() {
  const binPath = ytdlBinaryPath();
  if (fs.existsSync(binPath)) return binPath;
  if (!ytdlpDownloadPromise) {
    logger.warn(`${LOG} downloading yt-dlp binary (needs GitHub reachability)…`);
    ytdlpDownloadPromise = downloadYtDlpBin().catch((e) => {
      ytdlpDownloadPromise = null;
      throw e;
    });
  }
  await ytdlpDownloadPromise;
  if (!fs.existsSync(binPath)) {
    throw new Error(
      'yt-dlp binary missing. Check firewall, set YTDLP_URL in .env, or see README.',
    );
  }
  return binPath;
}

/** @param {{ url?: string } | null | undefined} format */
function formatHasPlayableHttpsUrl(format) {
  if (!format || typeof format.url !== 'string') return false;
  const u = format.url.trim();
  if (!u) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * yt-dlp accepts --ffmpeg-location as path to the ffmpeg binary OR its directory.
 * Prefer absolute path to the executable (index.js sets FFMPEG_PATH from ffmpeg-static).
 * @returns {string | null}
 */
function resolveFfmpegLocationForYtDlp() {
  const fromEnv = process.env.FFMPEG_PATH?.trim();
  if (fromEnv) {
    try {
      const abs = path.resolve(fromEnv);
      if (fs.existsSync(abs)) {
        const st = fs.statSync(abs);
        if (st.isFile()) return abs;
      }
    } catch (_) {
      /* ignore */
    }
  }
  try {
    const p = require('ffmpeg-static');
    if (typeof p === 'string' && p) {
      const abs = path.resolve(p);
      if (fs.existsSync(abs)) return abs;
    }
  } catch (_) {
    /* optional */
  }
  return null;
}

/**
 * Pipe yt-dlp stdout through a PassThrough with a large highWaterMark so Discord’s pipeline
 * can read without stalling the child too early; forward errors and tidy up the child.
 * @param {import('child_process').ChildProcess} proc
 * @returns {import('stream').Readable}
 */
function wrapYtDlpStdout(proc) {
  const out = new PassThrough({ highWaterMark: YTDLP_OUT_HWM });
  let stderrBuf = '';

  const flushStderr = (final) => {
    const parts = (stderrBuf + (final || '')).split('\n');
    stderrBuf = final ? '' : parts.pop() || '';
    for (const line of parts) {
      const t = line.trim();
      if (t && !/^\[download\]\s+\d/.test(t)) {
        logger.warn(`${LOG} yt-dlp:`, t.slice(0, 500));
      }
    }
  };

  proc.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 8_192) flushStderr();
  });

  proc.stdout.on('error', (err) => out.destroy(err));
  proc.stdout.pipe(out);

  proc.on('error', (err) => {
    out.destroy(err);
    try {
      proc.kill('SIGKILL');
    } catch (_) {
      /* ignore */
    }
  });

  proc.on('exit', (code, signal) => {
    flushStderr('\n');
    if (code !== 0 && code !== null) {
      out.destroy(new Error(`yt-dlp exited with code ${code}${signal ? ` (${signal})` : ''}`));
    }
  });

  out.on('close', () => {
    try {
      if (proc.exitCode == null && !proc.killed) proc.kill('SIGTERM');
    } catch (_) {
      /* ignore */
    }
  });

  return out;
}

/**
 * @param {string} watchUrl
 * @returns {Promise<import('stream').Readable>}
 */
async function streamYoutubeViaYtDlp(watchUrl) {
  const bin = await ensureYtDlpBinary();
  const args = [];
  const cookieFile = process.env.YOUTUBE_COOKIES_FILE?.trim();
  if (cookieFile) {
    if (!fs.existsSync(cookieFile)) {
      logger.warn(`${LOG} YOUTUBE_COOKIES_FILE set but file not found: ${cookieFile}`);
    } else {
      args.push('--cookies', cookieFile);
    }
  }
  const ff = resolveFfmpegLocationForYtDlp();
  if (ff) {
    args.push('--ffmpeg-location', ff);
  } else {
    logger.warn(`${LOG} yt-dlp: no ffmpeg path (FFMPEG_PATH / ffmpeg-static); merge/postprocess may fail`);
  }
  args.push(
    '-f',
    'bestaudio/best',
    '-o',
    '-',
    '--no-playlist',
    '--no-part',
    '--no-warnings',
    '--newline',
    watchUrl,
  );
  const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  return wrapYtDlpStdout(proc);
}

function ytdlBaseOptions() {
  const opts = {
    playerClients: ['WEB', 'WEB_EMBEDDED', 'IOS', 'ANDROID', 'TV'],
  };
  const cookie = process.env.YOUTUBE_COOKIES?.trim();
  if (cookie) {
    opts.requestOptions = { headers: { cookie } };
  }
  return opts;
}

async function tryPlayDlStreamFromInfo(watchUrl) {
  const info = await play.video_info(watchUrl);
  const attempts = [
    { label: 'discordPlayerCompatibility:true', fn: () => play.stream_from_info(info, { discordPlayerCompatibility: true }) },
    { label: 'discordPlayerCompatibility:false', fn: () => play.stream_from_info(info, { discordPlayerCompatibility: false }) },
    { label: 'default', fn: () => play.stream_from_info(info) },
  ];
  for (const { label, fn } of attempts) {
    try {
      logger.info(`${LOG} play-dl: stream_from_info (${label})`);
      return await fn();
    } catch (e) {
      logger.warn(`${LOG} play-dl failed (${label}):`, e.message || e);
    }
  }
  return null;
}

async function tryPlayDlStreamUrl(watchUrl) {
  const attempts = [
    { label: 'stream(discordPlayerCompatibility)', opts: { discordPlayerCompatibility: true } },
    { label: 'stream(default options)', opts: undefined },
  ];
  for (const { label, opts } of attempts) {
    try {
      logger.info(`${LOG} play-dl: ${label}`);
      return opts ? await play.stream(watchUrl, opts) : await play.stream(watchUrl);
    } catch (e) {
      logger.warn(`${LOG} play-dl failed (${label}):`, e.message || e);
    }
  }
  return null;
}

/** @returns {Promise<{ stream: import('stream').Readable, type: string }>} */
async function createYoutubeStream(watchUrl) {
  logger.info(`${LOG} extract step 1/3: play-dl`);
  try {
    const fromInfo = await tryPlayDlStreamFromInfo(watchUrl);
    if (fromInfo) return fromInfo;
  } catch (infoErr) {
    logger.warn(`${LOG} play-dl video_info / stream_from_info chain failed:`, infoErr.message || infoErr);
  }

  const fromUrl = await tryPlayDlStreamUrl(watchUrl);
  if (fromUrl) return fromUrl;

  logger.info(`${LOG} extract step 2/3: @distube/ytdl-core`);
  try {
    const yOpts = ytdlBaseOptions();
    const vidInfo = await ytdl.getInfo(watchUrl, yOpts);
    const picked = ytdl.chooseFormat(vidInfo.formats, { filter: 'audioonly', quality: 'highestaudio' });
    if (!formatHasPlayableHttpsUrl(picked)) {
      throw new Error('chooseFormat returned a format without a usable http(s) URL (decipher likely broken)');
    }
    logger.info(`${LOG} ytdl-core: usable format itag=${picked.itag}, opening stream`);
    const stream = ytdl.downloadFromInfo(vidInfo, {
      ...yOpts,
      filter: 'audioonly',
      quality: 'highestaudio',
      highWaterMark: 1 << 25,
      dlChunkSize: 0,
    });
    return { stream, type: StreamType.Arbitrary };
  } catch (yErr) {
    logger.warn(`${LOG} ytdl-core path skipped:`, yErr.message || yErr);
  }

  logger.info(`${LOG} extract step 3/3: yt-dlp → stdout (no JS decipher)`);
  const stream = await streamYoutubeViaYtDlp(watchUrl);
  return { stream, type: StreamType.Arbitrary };
}

/** @type {Map<string, GuildMusicState>} */
const guildStates = new Map();

/**
 * @typedef {object} YoutubeQueueItem
 * @property {'youtube'} type
 * @property {string} title
 * @property {string} url
 * @property {string | null} [videoId]
 * @property {string} requestedBy
 *
 * @typedef {object} TtsQueueItem
 * @property {'tts'} type
 * @property {string} path
 * @property {string} cleanupDir
 *
 * @typedef {YoutubeQueueItem|TtsQueueItem} QueueItem
 *
 * @typedef {object} GuildMusicState
 * @property {import('@discordjs/voice').AudioPlayer} player
 * @property {import('@discordjs/voice').VoiceConnection | null} connection
 * @property {QueueItem[]} queue
 * @property {boolean} playerEventsHooked
 * @property {string} guildId
 * @property {string | null} pendingTtsCleanup
 */

function getState(guildId) {
  return guildStates.get(guildId) || null;
}

function createState(guildId) {
  const player = createAudioPlayer();
  const state = {
    player,
    connection: null,
    queue: [],
    playerEventsHooked: false,
    guildId,
    pendingTtsCleanup: null,
  };
  guildStates.set(guildId, state);
  return state;
}

function getOrCreateState(guildId) {
  return getState(guildId) || createState(guildId);
}

function attachPlayerEvents(state) {
  if (state.playerEventsHooked) return;
  state.playerEventsHooked = true;
  state.player.on('stateChange', (oldS, newS) => {
    if (newS.status === AudioPlayerStatus.Idle && oldS.status !== AudioPlayerStatus.Idle) {
      void runNext(state.guildId).catch((e) => logger.error('[voice] runNext after idle', e));
    }
  });
  state.player.on('error', (err) => {
    logger.error(`[voice:${state.guildId}] AudioPlayer error`, err.message || err);
  });
}

/**
 * @returns {Promise<{ state: GuildMusicState, channel: import('discord.js').VoiceBasedChannel } | { error: string }>}
 */
async function ensureVoiceSession(interaction) {
  const member = interaction.member;
  const channel = getMemberVoiceChannel(member);
  if (!channel) {
    return { error: 'Join a voice channel first.' };
  }
  const me = interaction.guild.members.me;
  if (!botCanUseVoice(channel, me)) {
    return { error: 'I need **Connect** and **Speak** in that voice channel.' };
  }

  const guildId = interaction.guild.id;
  let existingConn = getVoiceConnection(guildId);
  if (existingConn && existingConn.joinConfig.channelId !== channel.id) {
    try {
      existingConn.destroy();
    } catch (_) {
      /* ignore */
    }
    existingConn = null;
  }

  const state = getOrCreateState(guildId);
  state.guildId = guildId;
  attachPlayerEvents(state);

  if (!getVoiceConnection(guildId)) {
    const conn = joinVoiceChannel({
      channelId: channel.id,
      guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator,
      selfDeaf: true,
    });
    state.connection = conn;
    try {
      await entersState(conn, VoiceConnectionStatus.Ready, 25_000);
    } catch (e) {
      logger.error('[voice] connection not ready', e);
      try {
        conn.destroy();
      } catch (_) {
        /* ignore */
      }
      state.connection = null;
      return { error: 'Could not connect to voice. Try again.' };
    }
    conn.subscribe(state.player);
  } else {
    state.connection = getVoiceConnection(guildId);
    if (state.connection) {
      await entersState(state.connection, VoiceConnectionStatus.Ready, 8_000).catch(() => null);
      try {
        state.connection.subscribe(state.player);
      } catch (_) {
        /* already subscribed */
      }
    }
  }

  return { state, channel };
}

async function runNext(guildId) {
  const state = getState(guildId);
  if (!state) return;

  if (state.pendingTtsCleanup) {
    await removeTempDir(state.pendingTtsCleanup);
    state.pendingTtsCleanup = null;
  }

  if (state.queue.length === 0) return;

  const item = state.queue.shift();
  if (!item) return;

  try {
    if (item.type === 'tts') {
      state.pendingTtsCleanup = item.cleanupDir;
      const readStream = fs.createReadStream(item.path);
      let probed;
      try {
        probed = await demuxProbe(readStream);
      } catch (demuxErr) {
        logger.error('[voice] TTS demuxProbe failed (ffmpeg / FFMPEG_PATH?)', demuxErr);
        await removeTempDir(item.cleanupDir);
        state.pendingTtsCleanup = null;
        await runNext(guildId);
        return;
      }
      const resource = createAudioResource(probed.stream, { inputType: probed.type });
      state.player.play(resource);
      return;
    }

    if (item.type === 'youtube') {
      const watchUrl = canonicalYoutubeWatchUrl(item.url, item.videoId);
      if (!watchUrl || play.yt_validate(watchUrl) !== 'video') {
        logger.warn(`${LOG} skipping queue item (bad URL)`, item.url);
        await runNext(guildId);
        return;
      }
      const { stream, type } = await createYoutubeStream(watchUrl);
      const resource = createAudioResource(stream, {
        inputType: type,
        silencePaddingFrames: 5,
      });
      state.player.play(resource);
    }
  } catch (e) {
    logger.error('[voice] playback failed', e);
    if (item.type === 'tts') {
      await removeTempDir(item.cleanupDir);
      state.pendingTtsCleanup = null;
    }
    await runNext(guildId);
  }
}

async function searchYoutubeFirst(query) {
  const q = String(query || '').trim();
  if (!q) return { error: 'Empty search.' };
  try {
    const validated = play.yt_validate(q);
    if (validated === 'video') {
      try {
        const info = await play.video_basic_info(q);
        const vd = info.video_details;
        const title = vd?.title || 'YouTube video';
        const url =
          canonicalYoutubeWatchUrl(vd?.url, vd?.id) ||
          canonicalYoutubeWatchUrl(q) ||
          null;
        if (!url) {
          return { error: 'Could not resolve a playable YouTube URL.' };
        }
        const videoId = extractYoutubeVideoId(url, vd?.id);
        return { title, url, videoId };
      } catch (_) {
        const url = canonicalYoutubeWatchUrl(q);
        if (!url) return { error: 'Could not resolve a playable YouTube URL.' };
        return { title: 'YouTube video', url, videoId: extractYoutubeVideoId(url) };
      }
    }

    const results = await play.search(q, { limit: 5 });
    if (!results || !results.length) {
      return { error: 'Nothing found on YouTube for that.' };
    }
    const vid = results.find((r) => {
      if (!r) return false;
      const u = canonicalYoutubeWatchUrl(r.url, r.id);
      return u && play.yt_validate(u) === 'video';
    });
    if (!vid) {
      return { error: 'No playable video result.' };
    }
    const url = canonicalYoutubeWatchUrl(vid.url, vid.id);
    if (!url) {
      return { error: 'No playable video result.' };
    }
    return {
      title: vid.title || 'Unknown track',
      url,
      videoId: extractYoutubeVideoId(url, vid.id),
    };
  } catch (e) {
    logger.error(`${LOG} search failed`, e);
    return { error: 'YouTube search failed. Try another query.' };
  }
}

function toBasicAuth(clientId, clientSecret) {
  return Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

function getSpotifyCredentials() {
  const clientId = String(process.env.SPOTIFY_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function parseSpotifyInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;

  if (raw.startsWith('spotify:')) {
    const parts = raw.split(':');
    if (parts.length >= 3) {
      const type = parts[1];
      const id = parts[2];
      if ((type === 'track' || type === 'playlist' || type === 'album') && id) {
        return { type, id };
      }
    }
    return null;
  }

  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'open.spotify.com') return null;
    const segments = u.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const type = segments[0];
    const id = segments[1];
    if ((type === 'track' || type === 'playlist' || type === 'album') && id) {
      return { type, id };
    }
    return null;
  } catch (_) {
    return null;
  }
}

async function getSpotifyAccessToken() {
  if (spotifyTokenCache && spotifyTokenCache.expiresAt > Date.now() + 10_000) {
    return spotifyTokenCache.token;
  }

  const creds = getSpotifyCredentials();
  if (!creds) {
    throw new Error('missing-spotify-credentials');
  }

  const body = new URLSearchParams({ grant_type: 'client_credentials' });
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${toBasicAuth(creds.clientId, creds.clientSecret)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`spotify-token-failed:${res.status}:${txt.slice(0, 160)}`);
  }

  const json = await res.json();
  const token = String(json.access_token || '').trim();
  const expiresIn = Number(json.expires_in || 3600);
  if (!token) throw new Error('spotify-token-missing');

  spotifyTokenCache = {
    token,
    expiresAt: Date.now() + Math.max(60, expiresIn - 30) * 1000,
  };
  return token;
}

async function spotifyApiGet(pathOrUrl, token) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `https://api.spotify.com/v1${pathOrUrl}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`spotify-api-failed:${res.status}:${txt.slice(0, 160)}`);
  }
  return res.json();
}

function normalizeSpotifyTrack(track) {
  if (!track || !track.name) return null;
  const artists = Array.isArray(track.artists)
    ? track.artists.map((a) => ({ name: String(a?.name || '').trim() })).filter((a) => a.name)
    : [];
  return {
    name: String(track.name).trim(),
    artists,
  };
}

async function fetchSpotifyTrackEntity(id, token) {
  const track = await spotifyApiGet(`/tracks/${id}`, token);
  const normalized = normalizeSpotifyTrack(track);
  if (!normalized) return { title: 'Spotify track', tracks: [] };
  return {
    title: normalized.name || 'Spotify track',
    tracks: [normalized],
  };
}

async function fetchSpotifyAlbumEntity(id, token) {
  const album = await spotifyApiGet(`/albums/${id}`, token);
  const title = String(album?.name || 'Spotify album').trim();
  const tracks = [];
  let next = album?.tracks?.href || null;
  let firstItems = Array.isArray(album?.tracks?.items) ? album.tracks.items : [];
  for (const t of firstItems) {
    const n = normalizeSpotifyTrack(t);
    if (n) tracks.push(n);
  }
  while (next) {
    const page = await spotifyApiGet(next, token);
    const items = Array.isArray(page?.items) ? page.items : [];
    for (const t of items) {
      const n = normalizeSpotifyTrack(t);
      if (n) tracks.push(n);
    }
    next = page?.next || null;
  }
  return { title, tracks };
}

async function fetchSpotifyPlaylistEntity(id, token) {
  const playlist = await spotifyApiGet(`/playlists/${id}`, token);
  const title = String(playlist?.name || 'Spotify playlist').trim();
  const tracks = [];

  const addItems = (items) => {
    for (const it of items) {
      const t = it?.track;
      if (!t || t.is_local) continue;
      const n = normalizeSpotifyTrack(t);
      if (n) tracks.push(n);
    }
  };

  addItems(Array.isArray(playlist?.tracks?.items) ? playlist.tracks.items : []);
  let next = playlist?.tracks?.next || null;
  while (next) {
    const page = await spotifyApiGet(next, token);
    addItems(Array.isArray(page?.items) ? page.items : []);
    next = page?.next || null;
  }

  return { title, tracks };
}

function spotifyTrackToYoutubeQuery(track) {
  const name = String(track?.name || '').trim();
  const artists = Array.isArray(track?.artists)
    ? track.artists.map((a) => String(a?.name || '').trim()).filter(Boolean)
    : [];
  if (!name) return '';
  if (!artists.length) return `${name} audio`;
  return `${name} ${artists.join(' ')} audio`;
}

async function resolveSpotifyItems(inputUrl) {
  const parsed = parseSpotifyInput(inputUrl);
  if (!parsed) {
    return { error: 'Only Spotify track, album, or playlist links are supported.' };
  }

  let token;
  try {
    token = await getSpotifyAccessToken();
  } catch (e) {
    if (String(e?.message || '').startsWith('missing-spotify-credentials')) {
      return {
        error:
          'Spotify credentials are missing. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env.',
      };
    }
    logger.error('[voice] spotify token failed', e.message || e);
    return { error: 'Could not authenticate with Spotify right now. Try again soon.' };
  }

  try {
    let out;
    if (parsed.type === 'track') out = await fetchSpotifyTrackEntity(parsed.id, token);
    else if (parsed.type === 'album') out = await fetchSpotifyAlbumEntity(parsed.id, token);
    else out = await fetchSpotifyPlaylistEntity(parsed.id, token);

    if (!out.tracks.length) {
      return { error: 'That Spotify link has no tracks I can queue.' };
    }

    return {
      title: out.title,
      type: parsed.type,
      tracks: out.tracks,
    };
  } catch (e) {
    logger.error('[voice] spotify fetch failed', e.message || e);
    return { error: 'Could not read that Spotify link. Check that it is public.' };
  }
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {string} query
 */
async function enqueueYoutube(interaction, query) {
  const session = await ensureVoiceSession(interaction);
  if (session.error) return session;

  const found = await searchYoutubeFirst(query);
  if (found.error) return found;

  const state = session.state;
  const wasIdle = state.player.state.status === AudioPlayerStatus.Idle;

  state.queue.push({
    type: 'youtube',
    title: found.title,
    url: found.url,
    videoId: found.videoId || null,
    requestedBy: interaction.user.tag,
  });

  if (wasIdle) {
    void runNext(interaction.guild.id).catch((e) => logger.error('[voice] enqueue play', e));
  }

  return {
    title: found.title,
    url: found.url,
    queued: !wasIdle,
  };
}

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {string} spotifyUrl
 */
async function enqueueSpotifyPlaylist(interaction, spotifyUrl) {
  const session = await ensureVoiceSession(interaction);
  if (session.error) return session;

  let resolved;
  try {
    resolved = await resolveSpotifyItems(spotifyUrl);
  } catch (e) {
    logger.error('[voice] spotify resolve failed', e);
    return { error: 'Failed to read Spotify link. Try another link.' };
  }

  if (resolved.error) return resolved;

  const state = session.state;
  const wasIdle = state.player.state.status === AudioPlayerStatus.Idle;
  const queuedTitles = [];
  let failed = 0;

  for (const track of resolved.tracks) {
    const query = spotifyTrackToYoutubeQuery(track);
    if (!query) {
      failed += 1;
      continue;
    }
    const found = await searchYoutubeFirst(query);
    if (found.error) {
      failed += 1;
      continue;
    }
    state.queue.push({
      type: 'youtube',
      title: found.title,
      url: found.url,
      videoId: found.videoId || null,
      requestedBy: interaction.user.tag,
    });
    queuedTitles.push(found.title);
  }

  if (!queuedTitles.length) {
    return { error: 'I could not find playable YouTube matches for that Spotify link.' };
  }

  if (wasIdle) {
    void runNext(interaction.guild.id).catch((e) => logger.error('[voice] enqueue spotify', e));
  }

  return {
    queuedCount: queuedTitles.length,
    failedCount: failed,
    sourceTitle: resolved.title,
    firstTitle: queuedTitles[0],
    queued: !wasIdle,
  };
}

async function enqueueTts(interaction, filePath, cleanupDir) {
  const session = await ensureVoiceSession(interaction);
  if (session.error) return session;

  const state = session.state;
  state.queue.unshift({
    type: 'tts',
    path: filePath,
    cleanupDir,
  });

  const status = state.player.state.status;
  if (status === AudioPlayerStatus.Playing || status === AudioPlayerStatus.Buffering) {
    state.player.stop(true);
  } else if (status === AudioPlayerStatus.Idle) {
    void runNext(interaction.guild.id).catch((e) => logger.error('[voice] tts play', e));
  }

  return { ok: true };
}

function skip(guildId) {
  const state = getState(guildId);
  if (!state) return { error: 'Nothing playing.' };
  if (state.player.state.status === AudioPlayerStatus.Idle && state.queue.length === 0) {
    return { error: 'Nothing to skip.' };
  }
  if (state.player.state.status === AudioPlayerStatus.Idle && state.queue.length > 0) {
    void runNext(guildId).catch((e) => logger.error('[voice] skip drain', e));
    return { ok: true };
  }
  state.player.stop(true);
  return { ok: true };
}

function pause(guildId) {
  if (!getVoiceConnection(guildId)) return { error: 'Not in voice.' };
  const state = getState(guildId);
  if (!state) return { error: 'Not in voice.' };
  if (!state.player.pause(true)) {
    return { error: 'Cannot pause right now.' };
  }
  return { ok: true };
}

function resume(guildId) {
  if (!getVoiceConnection(guildId)) return { error: 'Not in voice.' };
  const state = getState(guildId);
  if (!state) return { error: 'Not in voice.' };
  if (!state.player.unpause()) {
    return { error: 'Cannot resume right now.' };
  }
  return { ok: true };
}

function leave(guildId) {
  const state = getState(guildId);
  const conn = getVoiceConnection(guildId);
  if (state) {
    state.queue.length = 0;
    if (state.pendingTtsCleanup) {
      void removeTempDir(state.pendingTtsCleanup);
      state.pendingTtsCleanup = null;
    }
    try {
      state.player.stop(true);
    } catch (_) {
      /* ignore */
    }
  }
  if (conn) {
    try {
      conn.destroy();
    } catch (_) {
      /* ignore */
    }
  }
  guildStates.delete(guildId);
  return { ok: true };
}

function getQueueLength(guildId) {
  const s = getState(guildId);
  return s ? s.queue.length : 0;
}

module.exports = {
  ensureVoiceSession,
  enqueueYoutube,
  enqueueSpotifyPlaylist,
  enqueueTts,
  skip,
  pause,
  resume,
  leave,
  getQueueLength,
  getState,
};
