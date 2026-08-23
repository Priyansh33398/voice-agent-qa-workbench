'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreAnswer } = require('../src/score');

function passes(args) {
  const expected = { intent: 'refund', tool: 'create_refund', args: { orderId: '48213', reason: '*' } };
  return scoreAnswer(expected, { intent: 'refund', tool: 'create_refund', args }).passed;
}

test('a star accepts any value, but not a missing one', () => {
  assert.equal(passes({ orderId: '48213', reason: 'broken' }), true);
  assert.equal(passes({ orderId: '48213', reason: '' }), false);
  assert.equal(passes({ orderId: '48213' }), false);
});

test('a number and the same number as text are equal, other values are not', () => {
  assert.equal(passes({ orderId: 48213, reason: 'x' }), true);
  assert.equal(passes({ orderId: 48214, reason: 'x' }), false);
});

test('an argument that was not expected is a fail', () => {
  assert.equal(passes({ orderId: '48213', reason: 'x', amount: 5 }), false);
});

test('lists and objects are compared by their content', () => {
  const expected = { intent: null, tool: 'book', args: { guests: ['Al', 'Bo'], when: { day: 1 } } };
  const book = (args) => scoreAnswer(expected, { intent: null, tool: 'book', args }).passed;
  assert.equal(book({ when: { day: 1 }, guests: ['Al', 'Bo'] }), true);
  assert.equal(book({ when: { day: 1 }, guests: ['Bo', 'Al'] }), false);
});

test('an empty expected intent is not checked', () => {
  const expected = { intent: null, tool: null, args: {} };
  assert.equal(scoreAnswer(expected, { intent: 'anything', tool: null, args: {} }).passed, true);
  assert.equal(scoreAnswer(expected, { intent: 'anything', tool: 'lookup', args: {} }).passed, false);
});
