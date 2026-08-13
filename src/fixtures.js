'use strict';

// Reads the sample calls from fixtures/calls.json, checks them, and saves them
// to the database.

const fs = require('node:fs');
const path = require('node:path');
const { INTENTS, TOOLS } = require('./catalog');

const FIXTURES_FILE = path.join(__dirname, '..', 'fixtures', 'calls.json');

function readFixtures() {
  return JSON.parse(fs.readFileSync(FIXTURES_FILE, 'utf8'));
}

// Stops the app with a clear message if a call has a typo in it.
function checkTurn(turn, place) {
  if (turn.speaker === 'agent') return;
  if (turn.speaker !== 'caller') {
    throw new Error(`${place}: unknown speaker "${turn.speaker}"`);
  }
  if (!turn.expected) {
    throw new Error(`${place}: caller turns need an "expected" block`);
  }
  const { intent, tool } = turn.expected;
  if (!INTENTS.includes(intent)) {
    throw new Error(`${place}: unknown intent "${intent}"`);
  }
  if (tool !== null && !TOOLS.includes(tool)) {
    throw new Error(`${place}: unknown tool "${tool}"`);
  }
}

function checkFixtures(calls) {
  const ids = calls.map((call) => call.id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated) throw new Error(`Fixture ${repeated} appears twice`);

  for (const call of calls) {
    call.turns.forEach((turn, index) => {
      checkTurn(turn, `Fixture ${call.id}, turn ${index + 1}`);
    });
  }
}

// Adds new calls and updates changed ones. It never deletes a call, because
// reviewer labels belong to these rows.
function saveFixtures(db, calls) {
  checkFixtures(calls);

  const saveCall = db.prepare(`
    INSERT INTO calls (id, title, tags)
    VALUES (@id, @title, @tags)
    ON CONFLICT (id) DO UPDATE SET title = excluded.title, tags = excluded.tags
  `);
  const saveTurn = db.prepare(`
    INSERT INTO turns (
      id, call_id, position, speaker, text, expected_intent, expected_tool, expected_args
    ) VALUES (
      @id, @callId, @position, @speaker, @text, @intent, @tool, @args
    )
    ON CONFLICT (id) DO UPDATE SET
      speaker = excluded.speaker,
      text = excluded.text,
      expected_intent = excluded.expected_intent,
      expected_tool = excluded.expected_tool,
      expected_args = excluded.expected_args
  `);

  const saveAll = db.transaction(() => {
    for (const call of calls) {
      saveCall.run({ id: call.id, title: call.title, tags: JSON.stringify(call.tags || []) });

      call.turns.forEach((turn, index) => {
        const position = index + 1;
        const { intent = null, tool = null, args = {} } = turn.expected || {};
        saveTurn.run({
          id: `${call.id}.${position}`,
          callId: call.id,
          position,
          speaker: turn.speaker,
          text: turn.text,
          intent,
          tool,
          args: turn.expected ? JSON.stringify(args) : null,
        });
      });
    }
  });
  saveAll();
}

module.exports = { readFixtures, saveFixtures };
