'use strict';

// Opens the SQLite database and brings its tables up to date.

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { readSampleCalls } = require('./samples');
const { importCalls } = require('./edit-calls');
const { parseCalls } = require('./validate');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

// Each file in migrations/ runs once, in order. SQLite's user_version remembers
// how many have already run.
function migrate(db) {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql')).sort();
  const done = db.pragma('user_version', { simple: true });
  if (done > files.length) {
    throw new Error('This database was made by a newer version of the app. Update the app first.');
  }
  files.slice(done).forEach((name, index) => {
    db.transaction(() => {
      db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
      db.pragma(`user_version = ${done + index + 1}`);
    })();
  });
}

// The sample calls are only added to a brand new database, so edited and deleted
// calls stay that way.
function openDatabase(file, newDatabaseCalls = readSampleCalls()) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new Database(file);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'calls'").get();
    migrate(db);
    if (isNew && newDatabaseCalls.length) importCalls(db, parseCalls(newDatabaseCalls));
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

module.exports = { openDatabase };
