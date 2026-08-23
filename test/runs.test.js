'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/db');
const { compareRuns } = require('../src/compare');
const { getRun } = require('../src/runs');
const { saveCall, deleteCall } = require('../src/edit-calls');
const { parseCall } = require('../src/validate');
const { runBuiltIn, oneLineCall } = require('../testing/helpers');

test('each version scores what the README says', async () => {
  const db = openDatabase(':memory:');
  const scores = [];
  for (const version of ['1.0.0', '1.1.0', '1.2.0']) {
    const run = await runBuiltIn(db, version);
    scores.push(`${run.passed} of ${run.total}`);
  }
  assert.deepEqual(scores, ['13 of 19', '17 of 19', '18 of 19']);
});

test('running the same version twice gives the same results', async () => {
  const db = openDatabase(':memory:');
  const withoutTimes = (run) => run.results.map(({ durationMs, ...result }) => result);
  const first = await runBuiltIn(db, '1.2.0');
  const second = await runBuiltIn(db, '1.2.0');
  assert.notEqual(first.id, second.id);
  assert.deepEqual(withoutTimes(first), withoutTimes(second));
});

test('version 1.2.0 breaks appointment cancellation and fixes two turns', async () => {
  const db = openDatabase(':memory:');
  const { turns } = compareRuns(await runBuiltIn(db, '1.1.0'), await runBuiltIn(db, '1.2.0'));
  const idsWith = (status) => turns.filter((turn) => turn.status === status).map((turn) => turn.turnId);
  assert.deepEqual(idsWith('regressed'), ['call-006.2']);
  assert.deepEqual(idsWith('fixed'), ['call-005.2', 'call-011.2']);
});

test('the right tool with the wrong order number still fails', async () => {
  const call = oneLineCall('Where is order 11111?', {
    intent: 'order_status', tool: 'lookup_order', args: { orderId: '22222' },
  });
  const { results: [result] } = await runBuiltIn(openDatabase(':memory:', [call]), '1.1.0');
  assert.equal(result.intentOk, true);
  assert.equal(result.toolOk, false);
  assert.equal(result.passed, false);
});

test('editing or deleting a call does not change an old run', async () => {
  const db = openDatabase(':memory:', [oneLineCall('Bye', { intent: 'goodbye' })]);
  const before = await runBuiltIn(db, '1.1.0');
  assert.equal(before.passed, 1);

  saveCall(db, parseCall(oneLineCall('See you', { intent: 'farewell' })));
  assert.deepEqual(getRun(db, before.id), before);
  deleteCall(db, 'c1');
  assert.deepEqual(getRun(db, before.id), before);
});
