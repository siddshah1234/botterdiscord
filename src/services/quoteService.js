const { getDatabase } = require('../db/database');
const { QUOTE_LIST_LIMIT } = require('../config/constants');

function nowIso() {
  return new Date().toISOString();
}

function addQuote({ guildId, channelId, addedById, addedByName, text }) {
  const db = getDatabase();
  const info = db
    .prepare(
      `INSERT INTO quotes (guild_id, channel_id, added_by_id, added_by_name, quote_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(guildId, channelId, addedById, addedByName || 'Unknown', String(text).slice(0, 2000), nowIso());
  return info.lastInsertRowid;
}

function randomQuote(guildId) {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT id, quote_text, added_by_name, created_at FROM quotes
       WHERE guild_id = ?
       ORDER BY RANDOM() LIMIT 1`
    )
    .get(guildId);
  return row || null;
}

function listQuotes(guildId) {
  const db = getDatabase();
  return db
    .prepare(
      `SELECT id, quote_text, added_by_name, created_at FROM quotes
       WHERE guild_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(guildId, QUOTE_LIST_LIMIT);
}

function removeQuote(guildId, id) {
  const db = getDatabase();
  const info = db.prepare('DELETE FROM quotes WHERE guild_id = ? AND id = ?').run(guildId, id);
  return info.changes > 0;
}

function getQuoteById(guildId, id) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM quotes WHERE guild_id = ? AND id = ?').get(guildId, id) || null;
}

module.exports = {
  addQuote,
  randomQuote,
  listQuotes,
  removeQuote,
  getQuoteById,
};
