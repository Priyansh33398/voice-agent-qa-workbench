'use strict';

// Plays every call through one agent version, scores each answer, and saves the
// run. Also reads saved runs back.

const { isDeepStrictEqual } = require('node:util');
const { startCall } = require('./agents');
const { listCalls, getCall } = require('./calls');

// The main job of this project: run the agent, score it, save it.
function runAgent(db, agent) {
  const results = playAllCalls(db, agent);
  const runId = saveRun(db, agent.version, results);
  return getRun(db, runId);
}

function playAllCalls(db, agent) {
  const results = [];
  for (const { id } of listCalls(db)) {
    const call = getCall(db, id);
    const answer = startCall(agent);

    for (const turn of call.turns) {
      if (turn.speaker === 'caller') {
        results.push(scoreTurn(call, turn, answer(turn.text)));
      }
    }
  }
  return results;
}

// A turn passes only if the intent, the tool and the tool's arguments all match.
function scoreTurn(call, turn, actual) {
  const { expected } = turn;
  const intentOk = actual.intent === expected.intent;
  const toolOk = actual.tool === expected.tool && isDeepStrictEqual(actual.args, expected.args);
  return {
    turnId: turn.id,
    callTitle: call.title,
    text: turn.text,
    expected,
    actual,
    intentOk,
    toolOk,
    passed: intentOk && toolOk,
  };
}

function saveRun(db, agentVersion, results) {
  const insertRun = db.prepare(`
    INSERT INTO runs (agent_version, created_at, total, passed)
    VALUES (@agentVersion, @createdAt, @total, @passed)
  `);
  const insertResult = db.prepare(`
    INSERT INTO results (
      run_id, turn_id, call_title, text,
      expected_intent, expected_tool, expected_args,
      actual_intent, actual_tool, actual_args,
      intent_ok, tool_ok
    ) VALUES (
      @runId, @turnId, @callTitle, @text,
      @expectedIntent, @expectedTool, @expectedArgs,
      @actualIntent, @actualTool, @actualArgs,
      @intentOk, @toolOk
    )
  `);

  // A transaction saves the run and all its results together, or nothing at all.
  const saveAll = db.transaction(() => {
    const { lastInsertRowid: runId } = insertRun.run({
      agentVersion,
      createdAt: new Date().toISOString(),
      total: results.length,
      passed: results.filter((result) => result.passed).length,
    });
    for (const result of results) {
      insertResult.run({
        runId,
        turnId: result.turnId,
        callTitle: result.callTitle,
        text: result.text,
        expectedIntent: result.expected.intent,
        expectedTool: result.expected.tool,
        expectedArgs: JSON.stringify(result.expected.args),
        actualIntent: result.actual.intent,
        actualTool: result.actual.tool,
        actualArgs: JSON.stringify(result.actual.args),
        intentOk: Number(result.intentOk),
        toolOk: Number(result.toolOk),
      });
    }
    return runId;
  });
  return saveAll();
}

function listRuns(db) {
  return db.prepare('SELECT * FROM runs ORDER BY id DESC').all().map(formatRun);
}

function getRun(db, id) {
  const run = db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
  if (!run) return null;
  const results = db.prepare('SELECT * FROM results WHERE run_id = ? ORDER BY turn_id').all(id);
  return { ...formatRun(run), results: results.map(formatResult) };
}

// These two turn database rows into the shape the API returns.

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
  const intentOk = row.intent_ok === 1;
  const toolOk = row.tool_ok === 1;
  return {
    turnId: row.turn_id,
    callTitle: row.call_title,
    text: row.text,
    expected: {
      intent: row.expected_intent,
      tool: row.expected_tool,
      args: JSON.parse(row.expected_args),
    },
    actual: {
      intent: row.actual_intent,
      tool: row.actual_tool,
      args: JSON.parse(row.actual_args),
    },
    intentOk,
    toolOk,
    passed: intentOk && toolOk,
  };
}

module.exports = { runAgent, listRuns, getRun };
