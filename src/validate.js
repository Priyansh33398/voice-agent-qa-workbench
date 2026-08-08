'use strict';

const VERDICTS = ['agree', 'disagree', 'unsure'];
const SPEAKERS = ['agent', 'caller'];
const MIN_PASSWORD = 12;

const NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/;
const NAME_RULE = 'must start with a letter and use only letters, numbers, "_", "-" and "."';
const CALL_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/;

const RESERVED_HEADERS = [
  'host', 'content-type', 'content-length', 'connection', 'transfer-encoding', 'expect', 'upgrade',
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function check(isValid, message) {
  if (!isValid) throw new HttpError(400, message);
}

function isName(value) {
  return typeof value === 'string' && NAME.test(value);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseId(value, name) {
  check(/^[1-9]\d{0,14}$/.test(String(value)), `${name} must be a positive whole number`);
  return Number(value);
}

function parseText(value, name, maxLength) {
  const text = typeof value === 'string' ? value.trim() : '';
  check(text && text.length <= maxLength, `${name} is required and can be up to ${maxLength} characters`);
  return text;
}

function parseLabel(body) {
  const { reviewer, verdict, correctedIntent = null, correctedTool = null, note = '' } = body || {};
  const hasCorrection = correctedIntent !== null || correctedTool !== null;
  const name = parseText(reviewer, 'reviewer', 60);

  check(VERDICTS.includes(verdict), `verdict must be one of: ${VERDICTS.join(', ')}`);
  check(correctedIntent === null || isName(correctedIntent), `correctedIntent ${NAME_RULE}`);
  check(correctedTool === null || isName(correctedTool), `correctedTool ${NAME_RULE}`);
  check(verdict === 'disagree' || !hasCorrection, 'Corrections are only allowed when the verdict is disagree');
  check(typeof note === 'string' && note.length <= 1000, 'note must be text of up to 1000 characters');

  return { reviewer: name, verdict, correctedIntent, correctedTool, note: note.trim() };
}

function parseExpected(expected, place) {
  check(isPlainObject(expected), `${place}: caller lines need an "expected" answer`);
  const intent = expected.intent || null;
  const tool = expected.tool || null;
  const args = expected.args ?? {};
  check(intent === null || isName(intent), `${place}: the intent ${NAME_RULE}`);
  check(tool === null || isName(tool), `${place}: the tool ${NAME_RULE}`);
  check(isPlainObject(args), `${place}: "args" must be an object such as {"orderId": "48213"}`);
  check(tool !== null || !Object.keys(args).length, `${place}: there are arguments but no tool`);
  check(JSON.stringify(args).length <= 5000, `${place}: the arguments are too long`);
  return { intent, tool, args };
}

function parseTurn(turn, callId, place) {
  check(isPlainObject(turn), `${place}: each line must be an object`);
  check(SPEAKERS.includes(turn.speaker), `${place}: the speaker must be "agent" or "caller"`);
  // A line id is the call id, a dot and a number, such as call-001.2
  const id = turn.id ?? null;
  const isOwnId = typeof id === 'string' && callId
    && id.startsWith(`${callId}.`) && /^[1-9]\d{0,8}$/.test(id.slice(callId.length + 1));
  check(id === null || isOwnId, `${place}: the line id "${id}" does not belong to this call`);
  return {
    id,
    speaker: turn.speaker,
    text: parseText(turn.text, `${place}: the text`, 5000),
    expected: turn.speaker === 'caller' ? parseExpected(turn.expected, place) : null,
  };
}

function parseCall(body, place = 'Call') {
  check(isPlainObject(body), `${place}: each call must be an object`);
  const id = body.id ?? null;
  check(id === null || (typeof id === 'string' && CALL_ID.test(id)), `${place}: the id can only use letters, numbers, "_", "-" and "."`);
  const name = id ? `${place} (${id})` : place;

  const tags = body.tags ?? [];
  check(Array.isArray(tags) && tags.length <= 20, `${name}: "tags" must be a list of up to 20 tags`);
  check(Array.isArray(body.turns) && body.turns.length, `${name}: add at least one line`);
  check(body.turns.length <= 200, `${name}: a call can have up to 200 lines`);

  const turns = body.turns.map((turn, index) => parseTurn(turn, id, `${name}, line ${index + 1}`));
  const ids = turns.map((turn) => turn.id).filter(Boolean);
  check(new Set(ids).size === ids.length, `${name}: two lines have the same id`);
  return {
    id,
    title: parseText(body.title, `${name}: the title`, 200),
    tags: [...new Set(tags.map((tag) => parseText(tag, `${name}: each tag`, 40)))],
    turns,
  };
}

function parseCalls(body) {
  check(Array.isArray(body) && body.length, 'The file must contain a list of calls: [ { "title": ..., "turns": [...] } ]');
  check(body.length <= 2000, 'Import up to 2000 calls at a time');
  const calls = body.map((call, index) => parseCall(call, `Call ${index + 1}`));
  const ids = calls.map((call) => call.id).filter(Boolean);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  check(!repeated, `The id "${repeated}" is used by more than one call`);
  return calls;
}

function parseAgent(body) {
  const { url, headerName, headerValue, timeoutSeconds = 30 } = body || {};
  const name = parseText(body?.name, 'name', 60);

  const address = URL.canParse(url) ? new URL(url) : null;
  check(address && ['http:', 'https:'].includes(address.protocol), 'url must start with http:// or https://');
  check(!address.username && !address.password, 'Put the key in the header fields, not in the url');
  check(address.href.length <= 2000, 'url is too long');

  // Leaving headerValue out keeps the saved one. An empty one removes it.
  check(headerValue === undefined || typeof headerValue === 'string', 'headerValue must be text');
  check(!headerName || typeof headerName === 'string', 'headerName must be text');
  const header = (headerName || 'Authorization').trim();
  check(/^[A-Za-z0-9-]{1,60}$/.test(header), 'headerName can only use letters, numbers and "-"');
  check(!RESERVED_HEADERS.includes(header.toLowerCase()), `headerName cannot be ${header}`);
  check(/^[\x20-\x7e]{0,4000}$/.test(headerValue ?? ''), 'headerValue has characters that a header cannot contain');

  check(
    Number.isInteger(timeoutSeconds) && timeoutSeconds >= 1 && timeoutSeconds <= 120,
    'timeoutSeconds must be a whole number from 1 to 120',
  );
  return { name, url: address.href, headerName: header, headerValue: headerValue?.trim(), timeoutSeconds };
}

function parseVersionLabel(value) {
  const label = value ?? '';
  check(typeof label === 'string' && label.trim().length <= 40, 'versionLabel can be up to 40 characters');
  return label.trim();
}

function parsePassword(value) {
  check(
    typeof value === 'string' && value.length >= MIN_PASSWORD && value.length <= 200,
    `The password must be ${MIN_PASSWORD} to 200 characters long`,
  );
  return value;
}

function parseUser(body) {
  return {
    name: parseText(body?.name, 'name', 60),
    password: parsePassword(body?.password),
    isAdmin: body?.isAdmin === true,
  };
}

module.exports = {
  HttpError, VERDICTS, parseId, parseLabel, parseCall, parseCalls, parseAgent, parseVersionLabel,
  parsePassword, parseUser,
};
