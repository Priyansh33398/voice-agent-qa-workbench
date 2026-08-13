'use strict';

// Checks what the browser or Postman sends before it reaches the database.
// Each check throws an HttpError, which app.js turns into an error response.

const { INTENTS, TOOLS, VERDICTS } = require('./catalog');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function check(isValid, message) {
  if (!isValid) throw new HttpError(400, message);
}

function parseId(value, name) {
  check(/^[1-9]\d{0,14}$/.test(String(value)), `${name} must be a positive whole number`);
  return Number(value);
}

function parseLabel(body) {
  const { reviewer, verdict, correctedIntent = null, correctedTool = null, note = '' } = body || {};
  const name = typeof reviewer === 'string' ? reviewer.trim() : '';
  const hasCorrection = correctedIntent !== null || correctedTool !== null;

  check(name && name.length <= 60, 'reviewer is required and can be up to 60 characters');
  check(VERDICTS.includes(verdict), `verdict must be one of: ${VERDICTS.join(', ')}`);
  check(correctedIntent === null || INTENTS.includes(correctedIntent), 'correctedIntent is not a known intent');
  // "none" means the agent should not have used any tool.
  check([null, 'none', ...TOOLS].includes(correctedTool), 'correctedTool is not a known tool');
  check(verdict === 'disagree' || !hasCorrection, 'Corrections are only allowed when the verdict is disagree');
  check(typeof note === 'string' && note.length <= 1000, 'note must be text of up to 1000 characters');

  return { reviewer: name, verdict, correctedIntent, correctedTool, note: note.trim() };
}

module.exports = { HttpError, parseId, parseLabel };
