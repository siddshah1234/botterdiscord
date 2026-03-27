const { getDatabase } = require('../db/database');

const DEFAULTS = {
  profanity_level: 'light',
  roast_level: 'medium',
  memory_enabled: 1,
  replies_enabled: 1,
  recap_enabled: 0,
  recap_channel_id: null,
};

function nowIso() {
  return new Date().toISOString();
}

function rowToSettings(row) {
  if (!row) return null;
  return {
    guild_id: row.guild_id,
    profanity_level: row.profanity_level,
    roast_level: row.roast_level,
    memory_enabled: !!row.memory_enabled,
    replies_enabled: !!row.replies_enabled,
    recap_enabled: !!row.recap_enabled,
    recap_channel_id: row.recap_channel_id || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function ensureGuildSettings(guildId) {
  const db = getDatabase();
  const existing = db
    .prepare('SELECT * FROM guild_settings WHERE guild_id = ?')
    .get(guildId);
  if (existing) return rowToSettings(existing);

  const t = nowIso();
  db.prepare(
    `INSERT INTO guild_settings (
      guild_id, profanity_level, roast_level, memory_enabled, replies_enabled,
      recap_enabled, recap_channel_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    guildId,
    DEFAULTS.profanity_level,
    DEFAULTS.roast_level,
    DEFAULTS.memory_enabled,
    DEFAULTS.replies_enabled,
    DEFAULTS.recap_enabled,
    DEFAULTS.recap_channel_id,
    t,
    t
  );
  return rowToSettings(
    db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId)
  );
}

function getSettings(guildId) {
  return ensureGuildSettings(guildId);
}

function updateSettings(guildId, patch) {
  ensureGuildSettings(guildId);
  const db = getDatabase();
  const allowed = [
    'profanity_level',
    'roast_level',
    'memory_enabled',
    'replies_enabled',
    'recap_enabled',
    'recap_channel_id',
  ];
  const sets = [];
  const vals = [];
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      sets.push(`${key} = ?`);
      vals.push(patch[key]);
    }
  }
  if (sets.length === 0) return getSettings(guildId);
  sets.push('updated_at = ?');
  vals.push(nowIso());
  vals.push(guildId);
  db.prepare(`UPDATE guild_settings SET ${sets.join(', ')} WHERE guild_id = ?`).run(...vals);
  return getSettings(guildId);
}

function getRecapTargets() {
  const db = getDatabase();
  const rows = db
    .prepare(
      `SELECT guild_id, recap_channel_id FROM guild_settings
       WHERE recap_enabled = 1 AND recap_channel_id IS NOT NULL AND recap_channel_id != ''`
    )
    .all();
  return rows.map((r) => ({ guildId: r.guild_id, channelId: r.recap_channel_id }));
}

module.exports = {
  ensureGuildSettings,
  getSettings,
  updateSettings,
  getRecapTargets,
  DEFAULTS,
};
