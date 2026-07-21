'use strict';

// Reads calls from the database, and saves what reviewers think of them.

function listCalls(db, tag) {
  const calls = db.prepare(`
    SELECT
      calls.*,
      COUNT(DISTINCT turns.id) AS caller_turns,
      COUNT(DISTINCT labels.turn_id) AS labelled_turns
    FROM calls
    LEFT JOIN turns ON turns.call_id = calls.id AND turns.speaker = 'caller'
    LEFT JOIN labels ON labels.turn_id = turns.id
    GROUP BY calls.id
    ORDER BY calls.id
  `).all().map((row) => ({
    id: row.id,
    title: row.title,
    tags: JSON.parse(row.tags),
    callerTurns: row.caller_turns,
    labelledTurns: row.labelled_turns,
  }));
  return tag ? calls.filter((call) => call.tags.includes(tag)) : calls;
}

function getCall(db, id) {
  const call = db.prepare('SELECT * FROM calls WHERE id = ?').get(id);
  if (!call) return null;

  const turns = db.prepare('SELECT * FROM turns WHERE call_id = ? ORDER BY position').all(id);
  const labelsForTurn = db.prepare('SELECT * FROM labels WHERE turn_id = ? ORDER BY reviewer');
  return {
    id: call.id,
    title: call.title,
    tags: JSON.parse(call.tags),
    turns: turns.map((turn) => formatTurn(turn, labelsForTurn.all(turn.id))),
  };
}

function getTurn(db, id) {
  return db.prepare('SELECT id, speaker FROM turns WHERE id = ?').get(id) || null;
}

// Each reviewer has one label per turn, so saving again replaces the old one.
function saveLabel(db, turnId, label) {
  const row = db.prepare(`
    INSERT INTO labels (
      turn_id, reviewer, verdict, corrected_intent, corrected_tool, note, updated_at
    ) VALUES (
      @turnId, @reviewer, @verdict, @correctedIntent, @correctedTool, @note, @updatedAt
    )
    ON CONFLICT (turn_id, reviewer) DO UPDATE SET
      verdict = excluded.verdict,
      corrected_intent = excluded.corrected_intent,
      corrected_tool = excluded.corrected_tool,
      note = excluded.note,
      updated_at = excluded.updated_at
    RETURNING *
  `).get({ ...label, turnId, updatedAt: new Date().toISOString() });
  return formatLabel(row);
}

function deleteLabel(db, id) {
  return db.prepare('DELETE FROM labels WHERE id = ?').run(id).changes > 0;
}

// These two turn database rows into the shape the API returns.

function formatTurn(row, labels) {
  const isCaller = row.speaker === 'caller';
  return {
    id: row.id,
    speaker: row.speaker,
    text: row.text,
    expected: isCaller
      ? { intent: row.expected_intent, tool: row.expected_tool, args: JSON.parse(row.expected_args) }
      : null,
    labels: labels.map(formatLabel),
  };
}

function formatLabel(row) {
  return {
    id: row.id,
    turnId: row.turn_id,
    reviewer: row.reviewer,
    verdict: row.verdict,
    correctedIntent: row.corrected_intent,
    correctedTool: row.corrected_tool,
    note: row.note,
    updatedAt: row.updated_at,
  };
}

module.exports = { listCalls, getCall, getTurn, saveLabel, deleteLabel };
