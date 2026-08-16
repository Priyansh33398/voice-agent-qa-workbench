'use strict';

const { isDeepStrictEqual } = require('node:util');

const STATUSES = ['regressed', 'still_failing', 'no_answer', 'fixed', 'added', 'removed', 'still_passing'];

function getStatus(before, after) {
  if (!before) return 'added';
  if (!after) return 'removed';
  // A timeout says nothing about whether the agent got better or worse.
  if (before.error || after.error) return 'no_answer';
  if (before.passed && after.passed) return 'still_passing';
  if (before.passed) return 'regressed';
  if (after.passed) return 'fixed';
  return 'still_failing';
}

// If someone edited the call between the two runs, the results were not scored
// against the same thing, and the page says so.
function wasFixtureChanged(before, after) {
  if (!before || !after) return false;
  return before.text !== after.text || !isDeepStrictEqual(before.expected, after.expected);
}

function compareTurn(before, after) {
  const { turnId, callTitle, text, expected } = after || before;
  return {
    turnId,
    callTitle,
    text,
    status: getStatus(before, after),
    fixtureChanged: wasFixtureChanged(before, after),
    expected,
    base: before ? before.actual : null,
    baseError: before?.error ?? null,
    candidate: after ? after.actual : null,
    candidateError: after?.error ?? null,
  };
}

function compareRuns(base, candidate) {
  const { results: baseResults, ...baseRun } = base;
  const { results: candidateResults, ...candidateRun } = candidate;
  const before = new Map(baseResults.map((result) => [result.turnId, result]));
  const after = new Map(candidateResults.map((result) => [result.turnId, result]));
  const turnIds = [...new Set([...after.keys(), ...before.keys()])];

  const allTurns = turnIds.map((id) => compareTurn(before.get(id), after.get(id)));
  const summary = {};
  const turns = [];
  for (const status of STATUSES) {
    const matching = allTurns.filter((turn) => turn.status === status);
    summary[status] = matching.length;
    turns.push(...matching);
  }
  return { base: baseRun, candidate: candidateRun, summary, turns };
}

module.exports = { compareRuns };
