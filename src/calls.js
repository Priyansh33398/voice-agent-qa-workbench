'use strict';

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

function listCalls(db, { tag } = {}) {
  const rows = db.prepare(`
    SELECT calls.*,
      (SELECT COUNT(*) FROM turns WHERE call_id = calls.id AND speaker = 'caller') AS caller_turns,
      (SELECT COUNT(DISTINCT turn_id) FROM labels JOIN turns ON turns.id = labels.turn_id
        WHERE turns.call_id = calls.id) AS labelled_turns
    FROM calls ORDER BY id
  `).all();
  const calls = rows.map((row) => ({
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
  const labels = db.prepare(`
    SELECT labels.* FROM labels JOIN turns ON turns.id = labels.turn_id
    WHERE turns.call_id = ? ORDER BY labels.reviewer
  `).all(id).map(formatLabel);

  return {
    id: call.id,
    title: call.title,
    tags: JSON.parse(call.tags),
    turns: turns.map((turn) => ({
      id: turn.id,
      speaker: turn.speaker,
      text: turn.text,
      expected: turn.speaker === 'caller'
        ? { intent: turn.expected_intent, tool: turn.expected_tool, args: JSON.parse(turn.expected_args) }
        : null,
      labels: labels.filter((label) => label.turnId === turn.id),
    })),
  };
}

function getTurn(db, id) {
  return db.prepare('SELECT id, speaker FROM turns WHERE id = ?').get(id) || null;
}

// One label per reviewer per turn: saving again replaces the earlier one.
function saveLabel(db, turnId, label) {
  const row = db.prepare(`
    INSERT INTO labels (turn_id, reviewer, verdict, corrected_intent, corrected_tool, note, updated_at)
    VALUES (@turnId, @reviewer, @verdict, @correctedIntent, @correctedTool, @note, @updatedAt)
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

module.exports = { listCalls, getCall, getTurn, saveLabel, deleteLabel };
