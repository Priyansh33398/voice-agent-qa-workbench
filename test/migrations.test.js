'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { openDatabase } = require('../src/db');
const { getCall, listCalls } = require('../src/calls');
const { getRun } = require('../src/runs');
const { saveCall } = require('../src/edit-calls');
const { parseCall } = require('../src/validate');

const FIRST_VERSION = path.join(__dirname, '..', 'src', 'migrations', '001-first-version.sql');

function makeTempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'test.db');
}

test('a version 1 database is upgraded and keeps its data', (t) => {
  const file = makeTempFile(t);
  const old = new Database(file);
  old.exec(fs.readFileSync(FIRST_VERSION, 'utf8'));
  old.exec(`
    INSERT INTO calls VALUES ('c1', 'Old call', '["orders"]');
    INSERT INTO turns VALUES ('c1.1', 'c1', 1, 'agent', 'Hello', NULL, NULL, NULL);
    INSERT INTO turns VALUES ('c1.2', 'c1', 2, 'caller', 'Bye', 'goodbye', NULL, '{}');
    INSERT INTO labels (turn_id, reviewer, verdict, note, updated_at) VALUES ('c1.2', 'Asha', 'agree', '', '2026-01-01');
    INSERT INTO runs (id, agent_version, created_at, total, passed) VALUES (7, '1.0.0', '2026-01-01', 1, 1);
    INSERT INTO results VALUES (7, 'c1.2', 'Old call', 'Bye', 'goodbye', NULL, '{}', 'goodbye', NULL, '{}', 1, 1);
  `);
  old.close();

  const db = openDatabase(file);
  assert.equal(listCalls(db).length, 1); // No sample calls were added.
  assert.equal(getCall(db, 'c1').turns[1].labels[0].reviewer, 'Asha');
  const run = getRun(db, 7);
  assert.deepEqual(
    [run.status, run.agentName, run.agentVersion, run.completed, run.results[0].passed, run.results[0].error],
    ['done', 'Rule-based agent', '1.0.0', 1, true, null],
  );

  const { turns } = getCall(db, 'c1');
  saveCall(db, parseCall({ id: 'c1', title: 'Old call', turns: [...turns, { speaker: 'agent', text: 'New' }] }));
  assert.equal(getCall(db, 'c1').turns[2].id, 'c1.3');
  db.close();
  openDatabase(file).close(); // Opening it again does not run the upgrade twice.
});

test('a database from a newer version of the app is refused', (t) => {
  const file = makeTempFile(t);
  const db = openDatabase(file);
  db.pragma('user_version = 99');
  db.close();
  assert.throws(() => openDatabase(file), /newer version/);
});
