'use strict';

// Opens the SQLite database, creates the tables, and loads the calls into it.

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { readFixtures, saveFixtures } = require('./fixtures');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

function openDatabase(file, calls = readFixtures()) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  saveFixtures(db, calls);
  return db;
}

module.exports = { openDatabase };
