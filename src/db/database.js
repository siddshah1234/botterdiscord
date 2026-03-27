const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.env.BOTTERO_DB_PATH || path.join(__dirname, '..', '..', 'data', 'bottero.db');

let dbInstance = null;

function getDatabase() {
  if (!dbInstance) {
    const fs = require('fs');
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    dbInstance = new Database(dbPath);
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('foreign_keys = ON');
  }
  return dbInstance;
}

function closeDatabase() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (_) {
      /* ignore */
    }
    dbInstance = null;
  }
}

module.exports = { getDatabase, closeDatabase, dbPath };
