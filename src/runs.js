'use strict';

const { startCall } = require('./agents');
const { AgentError, askAgent } = require('./connected-agents');
const { listCalls, getCall } = require('./calls');
const { scoreAnswer } = require('./score');
const { HttpError } = require('./validate');

const CALLS_AT_ONCE = 4;
const MAX_ERRORS_IN_A_ROW = 5;

function builtInAgent(agent) {
  return {
    id: null,
    name: 'Rule-based agent',
    version: agent.version,
    start: () => {
      const answer = startCall(agent);
      return ({ text }) => answer(text);
    },
  };
}

function connectedAgent(row, version) {
  return {
    id: row.id,
    name: row.name,
    version,
    start: (call, runId) => ({ text, history, signal }) => askAgent(row, {
      callId: call.id, sessionId: `run-${runId}-${call.id}`, text, history,
    }, signal),
  };
}

function createRunner(db) {
  const active = new Map(); // run id -> { controller, finished }

  // These were still going when the server last stopped.
  db.prepare(`
    UPDATE runs SET status = 'failed', error = 'The server stopped during this run.' WHERE status = 'running'
  `).run();

  function start(agent, startedBy = null) {
    const calls = listCalls(db).map(({ id }) => getCall(db, id));
    const total = calls.flatMap((call) => call.turns).filter((turn) => turn.speaker === 'caller').length;
    if (!total) throw new HttpError(400, 'Add a call with at least one caller line first');

    if (agent.id && db.prepare("SELECT 1 FROM runs WHERE agent_id = ? AND status = 'running'").get(agent.id)) {
      throw new HttpError(409, `${agent.name} already has a run in progress`);
    }
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO runs (agent_id, agent_name, agent_version, started_by, created_at, status, total, passed)
      VALUES (?, ?, ?, ?, ?, 'running', ?, 0)
    `).run(agent.id, agent.name, agent.version, startedBy, new Date().toISOString(), total);
    const runId = Number(lastInsertRowid);

    const controller = new AbortController();
    const countTurn = db.prepare('UPDATE runs SET completed = completed + 1 WHERE id = ?');
    const finished = playCalls(agent, runId, calls, controller.signal, () => countTurn.run(runId))
      .then((results) => saveResults(db, runId, results))
      .catch((err) => saveProblem(db, runId, err, controller.signal.aborted))
      .finally(() => active.delete(runId));
    active.set(runId, { controller, finished });
    return { runId, finished };
  }

  async function cancel(runId) {
    const run = active.get(runId);
    if (!run) return false;
    run.controller.abort();
    await run.finished;
    return true;
  }

  async function stopAll() {
    await Promise.all([...active.keys()].map(cancel));
  }

  return { start, cancel, stopAll };
}

// Plays a few calls at the same time, but the lines of one call stay in order.
async function playCalls(agent, runId, calls, cancelSignal, onTurnDone) {
  const tooManyErrors = new AbortController();
  const signal = AbortSignal.any([cancelSignal, tooManyErrors.signal]);
  const results = calls.map(() => []);
  let nextCall = 0;
  let errorsInARow = 0;

  async function playCall(call) {
    const answer = agent.start(call, runId);
    const history = [];
    const callResults = [];
    for (const turn of call.turns) {
      if (turn.speaker === 'caller') {
        const result = await playTurn(call, turn, () => answer({ text: turn.text, history: [...history], signal }));
        signal.throwIfAborted();
        callResults.push(result);
        onTurnDone();

        errorsInARow = result.error ? errorsInARow + 1 : 0;
        if (errorsInARow >= MAX_ERRORS_IN_A_ROW) {
          tooManyErrors.abort(new AgentError(
            `Stopped after ${MAX_ERRORS_IN_A_ROW} errors in a row. The last one was: ${result.error}.`,
          ));
          signal.throwIfAborted();
        }
      }
      history.push({ speaker: turn.speaker, text: turn.text });
    }
    return callResults;
  }

  async function playNextCalls() {
    while (nextCall < calls.length) {
      const index = nextCall;
      nextCall += 1;
      results[index] = await playCall(calls[index]);
    }
  }

  try {
    await Promise.all(Array.from({ length: CALLS_AT_ONCE }, playNextCalls));
  } catch (err) {
    tooManyErrors.abort(); // One call stopped the run, so stop the others too.
    throw err;
  }
  const all = results.flat();
  if (all.every((result) => result.error)) {
    throw new AgentError(`The agent did not answer any line. The last error was: ${all.at(-1).error}.`);
  }
  return all;
}

async function playTurn(call, turn, ask) {
  const result = { turnId: turn.id, callTitle: call.title, text: turn.text, expected: turn.expected };
  const startedAt = performance.now();
  const getDuration = () => Math.round(performance.now() - startedAt);
  try {
    const actual = await ask();
    return { ...result, actual, ...scoreAnswer(turn.expected, actual), error: null, durationMs: getDuration() };
  } catch (err) {
    if (!(err instanceof AgentError)) throw err;
    return {
      ...result, actual: null, intentOk: false, toolOk: false, passed: false, error: err.message, durationMs: getDuration(),
    };
  }
}

function saveResults(db, runId, results) {
  const insertResult = db.prepare(`
    INSERT INTO results (
      run_id, turn_id, call_title, text,
      expected_intent, expected_tool, expected_args,
      actual_intent, actual_tool, actual_args,
      intent_ok, tool_ok, error, duration_ms
    ) VALUES (
      @runId, @turnId, @callTitle, @text,
      @expectedIntent, @expectedTool, @expectedArgs,
      @actualIntent, @actualTool, @actualArgs,
      @intentOk, @toolOk, @error, @durationMs
    )
  `);
  db.transaction(() => {
    for (const result of results) {
      insertResult.run({
        runId,
        turnId: result.turnId,
        callTitle: result.callTitle,
        text: result.text,
        expectedIntent: result.expected.intent,
        expectedTool: result.expected.tool,
        expectedArgs: JSON.stringify(result.expected.args),
        actualIntent: result.actual?.intent ?? null,
        actualTool: result.actual?.tool ?? null,
        actualArgs: result.actual ? JSON.stringify(result.actual.args) : null,
        intentOk: Number(result.intentOk),
        toolOk: Number(result.toolOk),
        error: result.error,
        durationMs: result.durationMs,
      });
    }
    db.prepare("UPDATE runs SET status = 'done', passed = ?, errored = ? WHERE id = ?").run(
      results.filter((result) => result.passed).length,
      results.filter((result) => result.error).length,
      runId,
    );
  })();
}

function saveProblem(db, runId, err, wasCancelled) {
  const isExpected = wasCancelled || err instanceof AgentError;
  if (!isExpected) console.error(err);
  db.prepare('UPDATE runs SET status = ?, error = ? WHERE id = ?').run(
    wasCancelled ? 'cancelled' : 'failed',
    wasCancelled ? null : (err instanceof AgentError && err.message) || 'Something went wrong in the app.',
    runId,
  );
}

function listRuns(db) {
  return db.prepare('SELECT * FROM runs ORDER BY id DESC').all().map(formatRun);
}

function getRun(db, id) {
  const run = db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
  if (!run) return null;
  const results = db.prepare('SELECT * FROM results WHERE run_id = ? ORDER BY rowid').all(id);
  return { ...formatRun(run), results: results.map(formatResult) };
}

function deleteRun(db, id) {
  return db.prepare('DELETE FROM runs WHERE id = ?').run(id).changes > 0;
}

function formatRun(row) {
  return {
    id: row.id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    agentVersion: row.agent_version,
    startedBy: row.started_by,
    createdAt: row.created_at,
    status: row.status,
    error: row.error,
    completed: row.completed,
    total: row.total,
    passed: row.passed,
    failed: row.status === 'done' ? row.total - row.passed - row.errored : 0,
    errored: row.errored,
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
    actual: row.actual_args === null ? null : {
      intent: row.actual_intent,
      tool: row.actual_tool,
      args: JSON.parse(row.actual_args),
    },
    intentOk,
    toolOk,
    passed: intentOk && toolOk,
    error: row.error,
    durationMs: row.duration_ms,
  };
}

module.exports = { createRunner, builtInAgent, connectedAgent, listRuns, getRun, deleteRun };
