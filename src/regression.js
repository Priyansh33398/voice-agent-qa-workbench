'use strict';

const { isDeepStrictEqual } = require('node:util');
const { startCall } = require('./agents');

// Plays every fixture call through one agent version and saves the outcome.
function runAgent(db, agent) {
  const turns = db.prepare(`
    SELECT turns.*, calls.title AS call_title
    FROM turns JOIN calls ON calls.id = turns.call_id
    WHERE speaker = 'caller'
    ORDER BY call_id, position
  `).all();

  let callId = null;
  let respond = null;
  const results = turns.map((turn) => {
    if (turn.call_id !== callId) {
      callId = turn.call_id;
      respond = startCall(agent);
    }
    const actual = respond(turn.text);
    const toolOk = actual.tool === turn.expected_tool
      && isDeepStrictEqual(actual.args, JSON.parse(turn.expected_args));
    return { turn, actual, intentOk: actual.intent === turn.expected_intent, toolOk };
  });
  const passed = results.filter((r) => r.intentOk && r.toolOk).length;

  const saveRun = db.prepare(
    'INSERT INTO runs (agent_version, created_at, total, passed) VALUES (?, ?, ?, ?)',
  );
  const saveResult = db.prepare(`
    INSERT INTO results (
      run_id, turn_id, call_title, text, expected_intent, expected_tool, expected_args,
      actual_intent, actual_tool, actual_args, intent_ok, tool_ok
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const runId = db.transaction(() => {
    const id = saveRun.run(agent.version, new Date().toISOString(), results.length, passed).lastInsertRowid;
    for (const { turn, actual, intentOk, toolOk } of results) {
      saveResult.run(
        id, turn.id, turn.call_title, turn.text,
        turn.expected_intent, turn.expected_tool, turn.expected_args,
        actual.intent, actual.tool, JSON.stringify(actual.args),
        intentOk ? 1 : 0, toolOk ? 1 : 0,
      );
    }
    return id;
  })();

  return getRun(db, runId);
}

function formatRun(row) {
  return {
    id: row.id,
    agentVersion: row.agent_version,
    createdAt: row.created_at,
    total: row.total,
    passed: row.passed,
    failed: row.total - row.passed,
  };
}

function formatResult(row) {
  return {
    turnId: row.turn_id,
    callTitle: row.call_title,
    text: row.text,
    expected: { intent: row.expected_intent, tool: row.expected_tool, args: JSON.parse(row.expected_args) },
    actual: { intent: row.actual_intent, tool: row.actual_tool, args: JSON.parse(row.actual_args) },
    intentOk: row.intent_ok === 1,
    toolOk: row.tool_ok === 1,
    passed: row.intent_ok === 1 && row.tool_ok === 1,
  };
}

function listRuns(db) {
  return db.prepare('SELECT * FROM runs ORDER BY id DESC').all().map(formatRun);
}

function getRun(db, id) {
  const row = db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
  if (!row) return null;
  const results = db.prepare('SELECT * FROM results WHERE run_id = ? ORDER BY turn_id').all(id);
  return { ...formatRun(row), results: results.map(formatResult) };
}

const STATUS_ORDER = ['regressed', 'still_failing', 'fixed', 'added', 'removed', 'still_passing'];

function compareTurn(before, after) {
  if (!before) return 'added';
  if (!after) return 'removed';
  if (before.passed) return after.passed ? 'still_passing' : 'regressed';
  return after.passed ? 'fixed' : 'still_failing';
}

// Lines two saved runs up turn by turn, worst news first.
function compareRuns(base, candidate) {
  const before = new Map(base.results.map((r) => [r.turnId, r]));
  const after = new Map(candidate.results.map((r) => [r.turnId, r]));

  const turns = [...new Set([...before.keys(), ...after.keys()])].map((turnId) => {
    const b = before.get(turnId) || null;
    const c = after.get(turnId) || null;
    const { callTitle, text } = c || b;
    return {
      turnId,
      callTitle,
      text,
      status: compareTurn(b, c),
      // True when the fixture changed between the runs, so the two results were
      // not scored against the same thing.
      fixtureChanged: Boolean(b && c)
        && !(b.text === c.text && isDeepStrictEqual(b.expected, c.expected)),
      expected: (c || b).expected,
      base: b && b.actual,
      candidate: c && c.actual,
    };
  });
  turns.sort((x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status)
    || x.turnId.localeCompare(y.turnId));

  const summary = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]));
  for (const turn of turns) summary[turn.status] += 1;

  const { results: _b, ...baseRun } = base;
  const { results: _c, ...candidateRun } = candidate;
  return { base: baseRun, candidate: candidateRun, summary, turns };
}

module.exports = { runAgent, listRuns, getRun, compareRuns };
