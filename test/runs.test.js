'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/db');
const { getAgent } = require('../src/agents');
const { runAgent } = require('../src/runs');
const { compareRuns } = require('../src/compare');

function oneTurnCall(text, expected) {
  return [{ id: 'c1', title: 'Test call', turns: [{ speaker: 'caller', text, expected }] }];
}

test('each version scores what the README says', () => {
  const db = openDatabase(':memory:');
  const scores = ['1.0.0', '1.1.0', '1.2.0'].map((version) => {
    const run = runAgent(db, getAgent(version));
    return `${run.passed} of ${run.total}`;
  });
  assert.deepEqual(scores, ['13 of 19', '17 of 19', '18 of 19']);
});

test('running the same version twice gives the same results', () => {
  const db = openDatabase(':memory:');
  const first = runAgent(db, getAgent('1.2.0'));
  const second = runAgent(db, getAgent('1.2.0'));
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.results, second.results);
});

test('version 1.2.0 breaks appointment cancellation and fixes two turns', () => {
  const db = openDatabase(':memory:');
  const { turns } = compareRuns(
    runAgent(db, getAgent('1.1.0')),
    runAgent(db, getAgent('1.2.0')),
  );
  const idsWith = (status) => turns.filter((turn) => turn.status === status).map((turn) => turn.turnId);
  assert.deepEqual(idsWith('regressed'), ['call-006.2']);
  assert.deepEqual(idsWith('fixed'), ['call-005.2', 'call-011.2']);
});

test('the right tool with the wrong order number still fails', () => {
  const calls = oneTurnCall('Where is order 11111?', {
    intent: 'order_status', tool: 'lookup_order', args: { orderId: '22222' },
  });
  const [result] = runAgent(openDatabase(':memory:', calls), getAgent('1.1.0')).results;
  assert.equal(result.intentOk, true);
  assert.equal(result.toolOk, false);
  assert.equal(result.passed, false);
});

test('a typo in a fixture is reported with its location', () => {
  const badIntent = oneTurnCall('Hi', { intent: 'goodby', tool: null, args: {} });
  assert.throws(() => openDatabase(':memory:', badIntent), /c1, turn 1: unknown intent "goodby"/);

  const badTool = oneTurnCall('Bye', { intent: 'goodbye', tool: 'hang_up', args: {} });
  assert.throws(() => openDatabase(':memory:', badTool), /c1, turn 1: unknown tool "hang_up"/);
});
