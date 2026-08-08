'use strict';

const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { listCalls, getCall, listNames } = require('./calls');

// Saves one call that validate.js has already checked. Lines keep their ids when a
// call is edited, so old runs can still be compared with new ones.
function writeCall(db, call) {
  const id = call.id || `call-${randomBytes(4).toString('hex')}`;
  const old = getCall(db, id);
  const oldTurns = old ? old.turns : [];

  db.prepare(`
    INSERT INTO calls (id, title, tags) VALUES (@id, @title, @tags)
    ON CONFLICT (id) DO UPDATE SET title = excluded.title, tags = excluded.tags
  `).run({ id, title: call.title, tags: JSON.stringify(call.tags) });

  const turns = chooseTurnIds(db, id, call.turns, oldTurns);
  const removedLabels = removeOutdatedLabels(db, oldTurns, turns);

  // Two lines of a call cannot share a position, so the old ones move out of the way.
  db.prepare('UPDATE turns SET position = -position WHERE call_id = ?').run(id);
  const keptIds = new Set(turns.map((turn) => turn.id));
  const deleteTurn = db.prepare('DELETE FROM turns WHERE id = ?');
  for (const turn of oldTurns) {
    if (!keptIds.has(turn.id)) deleteTurn.run(turn.id);
  }

  const saveTurn = db.prepare(`
    INSERT INTO turns (
      id, call_id, position, speaker, text, expected_intent, expected_tool, expected_args
    ) VALUES (
      @id, @callId, @position, @speaker, @text, @intent, @tool, @args
    )
    ON CONFLICT (id) DO UPDATE SET
      position = excluded.position,
      speaker = excluded.speaker,
      text = excluded.text,
      expected_intent = excluded.expected_intent,
      expected_tool = excluded.expected_tool,
      expected_args = excluded.expected_args
  `);
  turns.forEach((turn, index) => {
    saveTurn.run({
      id: turn.id,
      callId: id,
      position: index + 1,
      speaker: turn.speaker,
      text: turn.text,
      intent: turn.expected ? turn.expected.intent : null,
      tool: turn.expected ? turn.expected.tool : null,
      args: turn.expected ? JSON.stringify(turn.expected.args) : null,
    });
  });
  return { id, isNew: !old, removedLabels };
}

// A hand-written file has no line ids. Its first line is then matched with the old
// first line, and so on, so importing the same file twice changes nothing.
function chooseTurnIds(db, callId, turns, oldTurns) {
  const hasIds = turns.some((turn) => turn.id);
  let next = db.prepare('SELECT next_turn FROM calls WHERE id = ?').get(callId).next_turn;
  for (const turn of turns) {
    if (turn.id) next = Math.max(next, Number(turn.id.slice(callId.length + 1)) + 1);
  }

  const result = turns.map((turn, index) => {
    const oldId = hasIds ? null : oldTurns[index]?.id;
    const id = turn.id || oldId || `${callId}.${next}`;
    if (id === `${callId}.${next}`) next += 1;
    return { ...turn, id };
  });
  db.prepare('UPDATE calls SET next_turn = ? WHERE id = ?').run(next, callId);
  return result;
}

// A label is an opinion about one line and its expected answer. If either one
// changed, the opinion no longer applies.
function removeOutdatedLabels(db, oldTurns, newTurns) {
  const newById = new Map(newTurns.map((turn) => [turn.id, turn]));
  const deleteLabels = db.prepare('DELETE FROM labels WHERE turn_id = ?');
  let removed = 0;
  for (const old of oldTurns) {
    const now = newById.get(old.id);
    const isSame = now && now.text === old.text && isDeepStrictEqual(now.expected, old.expected);
    if (!isSame) removed += deleteLabels.run(old.id).changes;
  }
  return removed;
}

function saveCall(db, call) {
  return db.transaction(() => writeCall(db, call))();
}

function importCalls(db, calls) {
  return db.transaction(() => {
    const before = listNames(db);
    const hadCalls = listCalls(db).length > 0;
    const saved = calls.map((call) => writeCall(db, call));
    const after = listNames(db);
    const known = new Set([...before.intents, ...before.tools]);
    return {
      added: saved.filter((call) => call.isNew).length,
      updated: saved.filter((call) => !call.isNew).length,
      removedLabels: saved.reduce((sum, call) => sum + call.removedLabels, 0),
      newNames: hadCalls
        ? [...new Set([...after.intents, ...after.tools])].filter((name) => !known.has(name))
        : [],
    };
  })();
}

function exportCalls(db) {
  return listCalls(db).map(({ id }) => {
    const { title, tags, turns } = getCall(db, id);
    return {
      id,
      title,
      tags,
      turns: turns.map(({ id: turnId, speaker, text, expected }) => ({
        id: turnId, speaker, text, ...(expected && { expected }),
      })),
    };
  });
}

// Old runs keep their own copy of the lines, so they still work afterwards.
function deleteCall(db, id) {
  return db.transaction(() => {
    db.prepare('DELETE FROM labels WHERE turn_id IN (SELECT id FROM turns WHERE call_id = ?)').run(id);
    db.prepare('DELETE FROM turns WHERE call_id = ?').run(id);
    return db.prepare('DELETE FROM calls WHERE id = ?').run(id).changes > 0;
  })();
}

module.exports = { saveCall, importCalls, exportCalls, deleteCall };
