-- Per-guild configuration
CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id TEXT PRIMARY KEY,
  profanity_level TEXT NOT NULL DEFAULT 'light',
  roast_level TEXT NOT NULL DEFAULT 'medium',
  memory_enabled INTEGER NOT NULL DEFAULT 1,
  replies_enabled INTEGER NOT NULL DEFAULT 1,
  recap_enabled INTEGER NOT NULL DEFAULT 0,
  recap_channel_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guild_settings_recap
  ON guild_settings (recap_enabled, recap_channel_id);

-- Rolling recent messages (when memory is enabled)
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_guild_channel_time
  ON messages (guild_id, channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_guild_time
  ON messages (guild_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_created
  ON messages (created_at);

-- Saved quotes
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  added_by_id TEXT NOT NULL,
  added_by_name TEXT NOT NULL,
  quote_text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quotes_guild
  ON quotes (guild_id, created_at DESC);
