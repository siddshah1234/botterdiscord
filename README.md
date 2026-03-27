# Bottero

Bottero is a fun, AI-powered Discord bot for private friend-group servers: witty, a little sarcastic, and Discord-native. It blocks slurs, hate, threats, doxxing-style content, and self-harm encouragement, while keeping normal chat and AI replies usable.

## Features

- **AI chat** (`/ask`) with optional recent channel context when memory is on
- **Jokes** (`/joke`) with OpenAI and a local fallback if the API fails
- **Playful roasts** (`/roast`) — mild, clean-friendly teasing with intensity levels
- **Quotes** (`/quote`) — add, list, random, remove (remove is admin-only)
- **Catch-up** (`/catchup`) — short summary of recent activity in the channel
- **Daily recap** (`/recap`) — scheduled summary of the day’s server chatter (optional channel + toggle)
- **Per-server settings** (`/settings`) — profanity level, roast default, memory, auto-replies
- **Message memory** — rolling recent messages in SQLite (when enabled)
- **Auto-replies** — when mentioned (and optionally when addressed by name); per-channel cooldown
- **Text-to-speech** (`/tts`) — OpenAI TTS in your voice channel (queued with music in the same per-guild player)
- **YouTube music** (`/play`, `/playlist`, `/skip`, `/pause`, `/resume`, `/leave`) — per-guild queue; resilient playback via **play-dl** → **@distube/ytdl-core** → **yt-dlp** (see below)
- **Health HTTP server** — `GET /health` for Render and monitors

## Tech stack

- Node.js (18+)
- [discord.js](https://discord.js.org/) v14, [@discordjs/voice](https://github.com/discordjs/voice)
- [OpenAI API](https://platform.openai.com/) (chat + moderation + TTS)
- [play-dl](https://github.com/play-dl/play-dl), [@distube/ytdl-core](https://github.com/distubejs/ytdl-core), [@distube/yt-dlp](https://github.com/distubejs/yt-dlp) (bundled **yt-dlp** binary downloader)
- [ffmpeg-static](https://www.npmjs.com/package/ffmpeg-static), [prism-media](https://github.com/amishshah/prism-media) (direct dependency for reproducible installs; also used by `@discordjs/voice`)
- SQLite ([better-sqlite3](https://github.com/WiseLibs/better-sqlite3))
- [dotenv](https://github.com/motdotla/dotenv), [node-cron](https://github.com/node-cron/node-cron), [Express](https://expressjs.com/)

## Why YouTube breaks sometimes

YouTube serves **obfuscated player JavaScript** (signature cipher, `n` throttling, etc.). Libraries like **play-dl** and **ytdl-core** reimplement that logic in JavaScript. When Google ships a new player, those parsers **lag**, which shows up as `Invalid URL`, decipher parse warnings, or formats without usable URLs — **extractor rot**, not “wrong API usage.”

Bottero’s **third** step uses the **yt-dlp** program (downloaded via `@distube/yt-dlp`), which is updated independently and streams `bestaudio/best` to **stdout** for Discord voice. That path does **not** rely on Bottero’s JS decipher for the final bytes.

### Extraction order (`/play`)

1. **play-dl** — `video_info` + up to three `stream_from_info` attempts; if that chain fails, **`play.stream(watchUrl)`** (with and without Discord-compat options).
2. **@distube/ytdl-core** — only if `getInfo` + `chooseFormat` produce a format whose URL is valid **http:** or **https:** (skips broken decipher).
3. **yt-dlp** — `-f bestaudio/best -o - --no-part` (single-stream stdout), stderr line-buffered for logs, stdout piped through a high-water-mark **PassThrough** into `@discordjs/voice` as **`StreamType.Arbitrary`**, with **`silencePaddingFrames`** on the `AudioResource`. **`--ffmpeg-location`** is set to the **absolute path** of the ffmpeg binary from `FFMPEG_PATH` (set from **ffmpeg-static** in `index.js`) or from **ffmpeg-static** directly.

## Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Discord application**

   - [Developer Portal](https://discord.com/developers/applications) → create app → **Bot** → copy token.
   - Enable **Message Content Intent** (and **Server Members Intent** if you rely on display names for roasts).
   - Enable **Privileged Gateway Intents** as needed for your features.
   - OAuth2 URL: scopes **bot** + **applications.commands**.
   - Bot permissions: **Send Messages**, **Embed Links**, **Read Message History**, **Connect**, **Speak**, **Use Voice Activity** (and **Use Slash Commands** as applicable).

3. **Environment**

   ```bash
   cp .env.example .env
   ```

   Fill in real values (never commit `.env`).

## Configuring `.env`

| Variable | Required | Description |
|----------|----------|-------------|
| `DISCORD_TOKEN` | Yes | Bot token |
| `DISCORD_CLIENT_ID` | Yes | Application ID (slash command registration; 17–20 digits) |
| `DISCORD_GUILD_ID` | No | **Recommended for testing:** your server’s numeric ID → **guild** command deploy (instant). If unset or invalid, deploy is **global** (~up to 1 hour). |
| `OPENAI_API_KEY` | Yes | OpenAI API key |
| `OPENAI_MODEL` | No | Chat model (default `gpt-4o-mini`) |
| `OPENAI_TTS_MODEL` | No | e.g. `tts-1` (default `tts-1`) |
| `OPENAI_TTS_VOICE` | No | e.g. `alloy`, `nova` (default `alloy`) |
| `SPOTIFY_CLIENT_ID` | No* | Required for `/playlist` with Spotify URLs |
| `SPOTIFY_CLIENT_SECRET` | No* | Required for `/playlist` with Spotify URLs |
| `RECAP_CRON` | No | Daily recap cron (default `0 9 * * *`) |
| `PORT` | No | HTTP port; Render sets `PORT` automatically |
| `TZ` | No | Host timezone for cron clarity |
| `FFMPEG_PATH` | No | Optional override; otherwise **ffmpeg-static** sets it at startup |
| `YOUTUBE_COOKIES` | No | Raw `Cookie` header for **ytdl-core** only |
| `YOUTUBE_COOKIES_FILE` | No | Path to Netscape **cookies.txt** for **yt-dlp** `--cookies` |
| `YTDLP_URL` | No | Override URL to download **yt-dlp** if GitHub is blocked |
| `YTDLP_DISABLE_DOWNLOAD` | No | Any non-empty value skips automatic binary download (`@distube/yt-dlp` semantics) |
| `YTDLP_DIR` / `YTDLP_FILENAME` | No | Override binary path pieces (advanced) |

\*Spotify vars are optional unless you use `/playlist` with Spotify links.

## Deploying slash commands

```bash
npm run deploy-commands
```

- **`DISCORD_CLIENT_ID`** must be a valid snowflake (17–20 digits); otherwise the script exits with an error.
- If **`DISCORD_GUILD_ID`** is valid, the script deploys **GUILD** commands — updates appear **immediately** in that server.
- Otherwise it deploys **GLOBAL** commands — Discord may take **up to ~1 hour** to show them everywhere.

Logs clearly show **DEPLOY TARGET: GUILD** vs **GLOBAL** plus application and guild IDs.

Re-run whenever command definitions change. Registered commands include **`/play`**, **`/playlist`**, **`/skip`**, **`/pause`**, **`/resume`**, **`/leave`**, **`/tts`**, and the rest of `src/commands/*.js`.

## Running locally

```bash
npm start
```

- **yt-dlp prefetch** runs on the next tick (`setImmediate`) after boot so environment variables are loaded; it is skipped if **`YTDLP_DISABLE_DOWNLOAD`** is set (non-empty). Failures are logged only; **`musicService`** retries download on first `/play` that needs yt-dlp.
- Discord bot connects and **Express** listens on `PORT` or **3000**.
- Open `http://localhost:3000/health` → should return `ok`.
- **ffmpeg-static** sets **`FFMPEG_PATH`** for `@discordjs/voice`; the same resolved executable path is passed to yt-dlp as **`--ffmpeg-location`**.

### Windows

- Paths use `path.join` / `path.resolve`; **yt-dlp.exe** lives under `node_modules/@distube/yt-dlp/bin/`.
- **windowsHide: true** is used when spawning yt-dlp so a console window doesn’t flash.

### Text-to-speech (`/tts`)

1. Join a **voice channel**.
2. Run `/tts` with your text (moderation rules apply).
3. Bot joins (or moves to) your channel and plays synthesized speech.

TTS items are **prepended** to the same per-guild queue as music; interrupting playback uses the existing player/stop logic. YouTube tracks use a separate `createAudioResource` path so TTS **demuxProbe** behavior is unchanged.

### YouTube music

1. Join a **voice channel**.
2. `/play query:<search or YouTube URL>` — first reasonable match plays; further adds **queue**.
3. `/playlist url:<Spotify playlist/album/track URL>` — converts each Spotify track into a YouTube search and enqueues matches.
4. `/skip` — stop current and continue (or drain if idle with queue).
5. `/pause` / `/resume`.
6. `/leave` — stop, clear queue, disconnect, remove guild voice state.

Logs are prefixed with **`[YouTube]`** / **`[voice]`** so you can see which extractor ran.

### Spotify playlists (`/playlist`)

`/playlist` accepts Spotify **track**, **album**, or **playlist** links and converts tracks to YouTube queue items.

1. Create a Spotify app at https://developer.spotify.com/dashboard
2. Copy **Client ID** and **Client Secret**
3. Put them in `.env` as `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`
4. Restart the bot (`npm start`)

Notes:
- Spotify audio itself is not streamed directly; the bot resolves metadata and searches YouTube per track.
- Private/unavailable/region-locked tracks may be skipped.

## Deploying to Render

1. Push the repo to GitHub (or another supported Git host).
2. **New → Web Service** → connect repo.
3. **Build:** `npm install` — **Start:** `npm start`
4. Set env vars: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `OPENAI_API_KEY`, `OPENAI_MODEL`, plus optional TTS and `DISCORD_GUILD_ID`, `TZ`, YouTube-related vars, etc. Render provides **`PORT`**.
5. Run `npm run deploy-commands` from your machine (with production IDs) after deploy.
6. Re-invite the bot if you add new permissions (voice).

### Render limitations for voice / music

- **Free** web services **spin down** when idle; the process stops, voice disconnects, and **music/TTS are not suitable** for “always-on” use. Use a **paid** always-on instance if you care about reliable voice.
- **yt-dlp** downloads its binary from **GitHub** on install/boot; if your host blocks GitHub, set **`YTDLP_URL`** or follow `@distube/yt-dlp` troubleshooting.
- **Ephemeral disk** is not durable; SQLite and temp TTS files are fine for normal bot use but not long-term archival.

## Moderation behavior

- **Local rules** always block obvious slurs (see `src/data/moderation-terms.json`), hate phrases, threats, self-harm encouragement, and phone/SSN-style patterns.
- **OpenAI Moderation API** is used when it works; if the API **errors**, Bottero **logs** and **does not** reject output solely for that reason — it falls back to the local rules so normal replies are not blocked constantly.
- Chat prompts default to **cleaner, safer humor**; roasts are **milder** by default.

You can extend `moderation-terms.json` for your group’s standards.

## Troubleshooting

| Issue | What to check |
|-------|----------------|
| Bot offline | Token, Render env vars, paid plan if you need 24/7 |
| Slash commands missing | `npm run deploy-commands`; confirm GUILD vs GLOBAL in logs |
| deploy-commands exits immediately | `DISCORD_CLIENT_ID` must be 17–20 digit snowflake |
| Global commands slow | Expected — up to ~1 hour; use `DISCORD_GUILD_ID` for instant test server |
| No message content | Enable **Message Content Intent** |
| Voice: no audio | `ffmpeg-static` installed; bot has **Connect** + **Speak**; check `[YouTube]` / `[voice]` logs |
| Voice: encryption error | `libsodium-wrappers` installed (included in `package.json`) |
| YouTube: JS extractor errors | Normal during churn; yt-dlp fallback should run — update deps / yt-dlp binary |
| YouTube: still fails | Try `YOUTUBE_COOKIES_FILE` (cookies.txt) or `YOUTUBE_COOKIES`; check age/geo restrictions |
| TTS fails | `OPENAI_API_KEY`, TTS billing/access, text length limits |
| `/health` fails | `npm start`, correct `PORT` on Render |

## License

MIT
