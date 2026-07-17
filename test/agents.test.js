'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getAgent, startCall, findSpokenOrderId } = require('../src/agents');
const { openDatabase } = require('../src/db');
const { runAgent, compareRuns } = require('../src/regression');

const CALL = {
  id: 'c1',
  title: 'Cancel an appointment',
  turns: [{
    speaker: 'caller',
    text: 'Cancel my appointment',
    expected: { intent: 'cancel_appointment', tool: 'cancel_appointment', args: {} },
  }],
};

test('spoken order numbers need exactly five digits in a row', () => {
  assert.equal(findSpokenOrderId('track seven seven oh one four please'), '77014');
  assert.equal(findSpokenOrderId('it is one two nine oh six.'), '12906');
  assert.equal(findSpokenOrderId('one two three four'), null);
  assert.equal(findSpokenOrderId('one two three four five six'), null);
  assert.equal(findSpokenOrderId('one of my two orders'), null);
});

test('version 1.1.0 remembers the order number within a call, 1.0.0 does not', () => {
  const replies = ['1.0.0', '1.1.0'].map((version) => {
    const respond = startCall(getAgent(version));
    respond('Where is order 55120?');
    return respond('Please cancel that order.');
  });
  assert.deepEqual(replies[0], { intent: 'cancel_order', tool: 'ask_for_order_id', args: {} });
  assert.deepEqual(replies[1], { intent: 'cancel_order', tool: 'cancel_order', args: { orderId: '55120' } });
});

test('an order number does not leak into the next call', () => {
  const agent = getAgent('1.1.0');
  startCall(agent)('Where is order 55120?');
  assert.equal(startCall(agent)('Please cancel that order.').tool, 'ask_for_order_id');
});

test('running the same version twice gives the same results', () => {
  const db = openDatabase(':memory:');
  const first = runAgent(db, getAgent('1.2.0'));
  const second = runAgent(db, getAgent('1.2.0'));
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.results, second.results);
});

test('comparing 1.1.0 with 1.2.0 finds the broken appointment cancellation', () => {
  const db = openDatabase(':memory:');
  const result = compareRuns(runAgent(db, getAgent('1.1.0')), runAgent(db, getAgent('1.2.0')));
  const ids = (status) => result.turns.filter((t) => t.status === status).map((t) => t.turnId);

  assert.deepEqual(ids('regressed'), ['call-006.2']);
  assert.deepEqual(ids('fixed'), ['call-005.2', 'call-011.2']);
  assert.equal(result.turns[0].status, 'regressed');
});

test('a wrong order number fails the turn even when the tool is right', () => {
  const call = structuredClone(CALL);
  call.turns[0] = {
    speaker: 'caller',
    text: 'Where is order 11111?',
    expected: { intent: 'order_status', tool: 'lookup_order', args: { orderId: '22222' } },
  };
  const [result] = runAgent(openDatabase(':memory:', [call]), getAgent('1.1.0')).results;
  assert.equal(result.intentOk, true);
  assert.equal(result.toolOk, false);
  assert.equal(result.passed, false);
});

test('fixtures with an unknown intent or tool are rejected', () => {
  const badIntent = structuredClone(CALL);
  badIntent.turns[0].expected.intent = 'cancel_apointment';
  assert.throws(() => openDatabase(':memory:', [badIntent]), /c1, turn 1: unknown intent/);

  const badTool = structuredClone(CALL);
  badTool.turns[0].expected.tool = 'delete_everything';
  assert.throws(() => openDatabase(':memory:', [badTool]), /c1, turn 1: unknown tool/);
});
