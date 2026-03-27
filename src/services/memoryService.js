const { getDatabase } = require('../db/database');
const {
  MESSAGE_MAX_ROWS_PER_GUILD,
  MESSAGE_MAX_AGE_DAYS,
  MEMORY_CONTEXT_MAX_MESSAGES,
} = require('../config/constants');

function nowIso() {
  return new Date().toISOString();
}

function pruneOldMessages() {
  const db = getDatabase();
  const cutoff = new Date(Date.now() - MESSAGE_MAX_AGE_DAYS * 86400000).toISOString();
  db.prepare('DELETE FROM messages WHERE created_at < ?').run(cutoff);
}

function pruneGuildOverflow(guildId) {
  const db = getDatabase();
  const row = db
    .prepare('SELECT COUNT(*) AS c FROM messages WHERE guild_id = ?')
    .get(guildId);
  const count = row ? row.c : 0;
  if (count <= MESSAGE_MAX_ROWS_PER_GUILD) return;
  const excess = count - MESSAGE_MAX_ROWS_PER_GUILD;
  db.prepare(
    `DELETE FROM messages WHERE id IN (
      SELECT id FROM messages WHERE guild_id = ? ORDER BY created_at ASC LIMIT ?
    )`
  ).run(guildId, excess);
}

/**
 * Store a guild message line (caller ensures memory is enabled for guild).
 */
function recordMessage({ guildId, channelId, authorId, authorName, content }) {
  if (!guildId || !channelId || !authorId || !content || !String(content).trim()) return;
  const db = getDatabase();
  db.prepare(
    `INSERT INTO messages (guild_id, channel_id, author_id, author_name, content, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(guildId, channelId, authorId, authorName || 'Unknown', String(content).slice(0, 4000), nowIso());
  pruneOldMessages();
  pruneGuildOverflow(guildId);
}

/**
 * Recent messages for a channel, oldest first (for readable transcript).
 */
function getRecentChannelMessages(guildId, channelId, limit) {
  const db = getDatabase();
  const lim = Math.max(1, Math.min(200, limit || 50));
  const rows = db
    .prepare(
      `SELECT author_name, content, created_at FROM messages
       WHERE guild_id = ? AND channel_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(guildId, channelId, lim);
  return rows.reverse();
}

/**
 * Recent messages across the guild for recap (same day filter applied by caller).
 */
function getGuildMessagesSince(guildId, sinceIso) {
  const db = getDatabase();
  return db
    .prepare(
      `SELECT channel_id, author_name, content, created_at FROM messages
       WHERE guild_id = ? AND created_at >= ?
       ORDER BY created_at ASC
       LIMIT 3000`
    )
    .all(guildId, sinceIso);
}

function formatContextLines(rows) {
  const slice = rows.slice(-MEMORY_CONTEXT_MAX_MESSAGES);
  return slice
    .map((r) => `${r.author_name}: ${String(r.content).replace(/\s+/g, ' ').trim()}`)
    .join('\n');
}

module.exports = {
  recordMessage,
  getRecentChannelMessages,
  getGuildMessagesSince,
  formatContextLines,
  pruneOldMessages,
};
