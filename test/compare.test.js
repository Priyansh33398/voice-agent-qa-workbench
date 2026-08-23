'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compareRuns } = require('../src/compare');

function result(turnId, passed, text = 'Hello') {
  const expected = { intent: 'goodbye', tool: null, args: {} };
  return { turnId, callTitle: 'Test call', text, expected, actual: expected, passed };
}

function run(id, results) {
  return { id, agentVersion: '1.0.0', results };
}

test('every kind of change is found and listed worst first', () => {
  const before = run(1, [
    result('a', true), result('b', false), result('c', false), result('d', true), result('e', true),
  ]);
  const after = run(2, [
    result('a', true), result('b', true), result('c', false), result('d', false), result('f', true),
  ]);

  const { turns, summary } = compareRuns(before, after);
  assert.deepEqual(turns.map((turn) => [turn.turnId, turn.status]), [
    ['d', 'regressed'],
    ['c', 'still_failing'],
    ['b', 'fixed'],
    ['f', 'added'],
    ['e', 'removed'],
    ['a', 'still_passing'],
  ]);
  assert.deepEqual(summary, {
    regressed: 1, still_failing: 1, no_answer: 0, fixed: 1, added: 1, removed: 1, still_passing: 1,
  });
});

test('a line without an answer is not counted as broken or fixed', () => {
  const noAnswer = (turnId) => ({ ...result(turnId, false), actual: null, error: 'No answer within 30 seconds' });
  const before = run(1, [result('a', true), noAnswer('b')]);
  const after = run(2, [noAnswer('a'), result('b', true)]);
  const { turns, summary } = compareRuns(before, after);
  assert.equal(summary.no_answer, 2);
  assert.equal(summary.regressed, 0);
  assert.equal(turns[0].candidateError, 'No answer within 30 seconds');
  assert.equal(turns[1].baseError, 'No answer within 30 seconds');
});

test('a turn is marked when its text was edited between the runs', () => {
  const before = run(1, [result('a', true, 'Bye'), result('b', true)]);
  const after = run(2, [result('a', true, 'Goodbye'), result('b', true)]);
  const { turns } = compareRuns(before, after);
  assert.deepEqual(turns.map((turn) => turn.fixtureChanged), [true, false]);
});
