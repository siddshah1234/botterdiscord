const fs = require('fs');
const path = require('path');
const { getDatabase } = require('./database');

function initDatabase() {
  const db = getDatabase();
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(sql);
}

module.exports = { initDatabase };
