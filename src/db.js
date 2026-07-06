'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { INTENTS, TOOLS } = require('./catalog');

const FIXTURES_FILE = path.join(__dirname, '..', 'fixtures', 'calls.json');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS calls (
    id    TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    tags  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS turns (
    id              TEXT PRIMARY KEY,
    call_id         TEXT NOT NULL REFERENCES calls(id),
    position        INTEGER NOT NULL,
    speaker         TEXT NOT NULL CHECK (speaker IN ('agent', 'caller')),
    text            TEXT NOT NULL,
    expected_intent TEXT,
    expected_tool   TEXT,
    expected_args   TEXT,
    UNIQUE (call_id, position)
  );

  CREATE TABLE IF NOT EXISTS labels (
    id               INTEGER PRIMARY KEY,
    turn_id          TEXT NOT NULL REFERENCES turns(id),
    reviewer         TEXT NOT NULL,
    verdict          TEXT NOT NULL CHECK (verdict IN ('agree', 'disagree', 'unsure')),
    corrected_intent TEXT,
    corrected_tool   TEXT,
    note             TEXT NOT NULL DEFAULT '',
    updated_at       TEXT NOT NULL,
    UNIQUE (turn_id, reviewer)
  );

  CREATE TABLE IF NOT EXISTS runs (
    id            INTEGER PRIMARY KEY,
    agent_version TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    total         INTEGER NOT NULL,
    passed        INTEGER NOT NULL
  );

  -- Each result keeps its own copy of the words and expectations it was scored
  -- against, so editing a fixture later does not rewrite the history of old runs.
  CREATE TABLE IF NOT EXISTS results (
    run_id          INTEGER NOT NULL REFERENCES runs(id),
    turn_id         TEXT NOT NULL,
    call_title      TEXT NOT NULL,
    text            TEXT NOT NULL,
    expected_intent TEXT NOT NULL,
    expected_tool   TEXT,
    expected_args   TEXT NOT NULL,
    actual_intent   TEXT NOT NULL,
    actual_tool     TEXT,
    actual_args     TEXT NOT NULL,
    intent_ok       INTEGER NOT NULL,
    tool_ok         INTEGER NOT NULL,
    PRIMARY KEY (run_id, turn_id)
  );
`;

function checkFixtures(calls) {
  const seen = new Set();
  for (const call of calls) {
    if (seen.has(call.id)) throw new Error(`Fixture ${call.id} appears twice`);
    seen.add(call.id);
    call.turns.forEach((turn, index) => {
      const where = `Fixture ${call.id}, turn ${index + 1}`;
      if (turn.speaker === 'agent') return;
      if (turn.speaker !== 'caller') throw new Error(`${where}: unknown speaker "${turn.speaker}"`);
      if (!turn.expected) throw new Error(`${where}: caller turns need an "expected" block`);
      if (!INTENTS.includes(turn.expected.intent)) {
        throw new Error(`${where}: unknown intent "${turn.expected.intent}"`);
      }
      if (turn.expected.tool !== null && !TOOLS.includes(turn.expected.tool)) {
        throw new Error(`${where}: unknown tool "${turn.expected.tool}"`);
      }
    });
  }
}

// Adds new fixtures and updates changed ones. Nothing is deleted, because
// reviewer labels hang off these rows.
function loadFixtures(db, calls) {
  checkFixtures(calls);
  const saveCall = db.prepare(`
    INSERT INTO calls (id, title, tags) VALUES (?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET title = excluded.title, tags = excluded.tags
  `);
  const saveTurn = db.prepare(`
    INSERT INTO turns (id, call_id, position, speaker, text, expected_intent, expected_tool, expected_args)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET
      speaker = excluded.speaker, text = excluded.text,
      expected_intent = excluded.expected_intent,
      expected_tool = excluded.expected_tool,
      expected_args = excluded.expected_args
  `);

  db.transaction(() => {
    for (const call of calls) {
      saveCall.run(call.id, call.title, JSON.stringify(call.tags || []));
      call.turns.forEach((turn, index) => {
        const position = index + 1;
        const expected = turn.expected;
        saveTurn.run(
          `${call.id}.${position}`, call.id, position, turn.speaker, turn.text,
          expected ? expected.intent : null,
          expected ? expected.tool : null,
          expected ? JSON.stringify(expected.args || {}) : null,
        );
      });
    }
  })();
}

function openDatabase(file, calls = JSON.parse(fs.readFileSync(FIXTURES_FILE, 'utf8'))) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  loadFixtures(db, calls);
  return db;
}

module.exports = { openDatabase };
