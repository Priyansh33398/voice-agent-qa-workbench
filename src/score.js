'use strict';

const { isDeepStrictEqual } = require('node:util');

// "*" accepts any value, for things like a free-text reason. The number 48213 and
// the text "48213" count as the same, because agents send either.
function isSameValue(expected, actual) {
  if (expected === '*') return actual !== null && actual !== undefined && actual !== '';
  const isSimple = (value) => typeof value === 'string' || typeof value === 'number';
  if (isSimple(expected) && isSimple(actual)) return String(expected) === String(actual);
  return isDeepStrictEqual(expected, actual);
}

function areSameArgs(expected, actual) {
  const names = Object.keys(expected);
  return names.length === Object.keys(actual).length
    && names.every((name) => Object.hasOwn(actual, name) && isSameValue(expected[name], actual[name]));
}

// A turn passes only if the intent, the tool and the tool's arguments all match.
// Some agents only pick tools, so an empty expected intent is not checked.
function scoreAnswer(expected, actual) {
  const intentOk = expected.intent === null || actual.intent === expected.intent;
  const toolOk = actual.tool === expected.tool && areSameArgs(expected.args, actual.args);
  return { intentOk, toolOk, passed: intentOk && toolOk };
}

module.exports = { scoreAnswer };
