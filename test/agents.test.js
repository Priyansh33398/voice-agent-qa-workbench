'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getAgent, startCall, findSpokenOrderId } = require('../src/agents');

test('spoken order numbers need exactly five digits in a row', () => {
  assert.equal(findSpokenOrderId('track seven seven oh one four please'), '77014');
  assert.equal(findSpokenOrderId('it is one two nine oh six.'), '12906');
  assert.equal(findSpokenOrderId('one two three four'), null);
  assert.equal(findSpokenOrderId('one two three four five six'), null);
  assert.equal(findSpokenOrderId('one of my two orders'), null);
});

test('version 1.0.0 does not remember the order number', () => {
  const answer = startCall(getAgent('1.0.0'));
  answer('Where is order 55120?');
  assert.deepEqual(answer('Please cancel that order.'), {
    intent: 'cancel_order', tool: 'ask_for_order_id', args: {},
  });
});

test('version 1.1.0 remembers the order number', () => {
  const answer = startCall(getAgent('1.1.0'));
  answer('Where is order 55120?');
  assert.deepEqual(answer('Please cancel that order.'), {
    intent: 'cancel_order', tool: 'cancel_order', args: { orderId: '55120' },
  });
});

test('an order number is not carried into the next call', () => {
  const agent = getAgent('1.1.0');
  startCall(agent)('Where is order 55120?');
  const answerNextCall = startCall(agent);
  assert.equal(answerNextCall('Please cancel that order.').tool, 'ask_for_order_id');
});

test('words that match no rule give an unknown intent and no tool', () => {
  const answer = startCall(getAgent('1.2.0'));
  assert.deepEqual(answer('The weather is nice.'), { intent: 'unknown', tool: null, args: {} });
});
