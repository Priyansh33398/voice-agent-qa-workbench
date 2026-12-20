'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../testing/helpers');

let request;
let closeApp;

before(async () => {
  ({ request } = await startApp({ after: (close) => { closeApp = close; } }));
});

after(() => closeApp());

test('public files omit modification times and file-based tags', async () => {
  for (const path of ['/', '/styles.css', '/js/main.js']) {
    const { status, headers } = await request('HEAD', path);
    assert.equal(status, 200);
    assert.equal(headers.get('last-modified'), null);
    assert.equal(headers.get('etag'), null);
  }
});

test('lists calls and filters them by tag', async () => {
  const all = await request('GET', '/api/calls');
  assert.equal(all.status, 200);
  assert.equal(all.body.length, 12);

  const billing = await request('GET', '/api/calls?tag=billing');
  assert.deepEqual(billing.body.map((c) => c.id), ['call-010']);
});

test('returns a transcript with expectations on caller turns only', async () => {
  const { body } = await request('GET', '/api/calls/call-001');
  assert.deepEqual(body.turns.map((t) => t.speaker), ['agent', 'caller', 'agent', 'caller']);
  assert.equal(body.turns[0].expected, null);
  assert.deepEqual(body.turns[1].expected, {
    intent: 'order_status', tool: 'lookup_order', args: { orderId: '48213' },
  });
});

test('saves, replaces and deletes a reviewer label', async () => {
  const url = '/api/turns/call-002.2/labels';
  const first = await request('PUT', url, { reviewer: 'Asha', verdict: 'agree' });
  assert.equal(first.status, 200);

  const second = await request('PUT', url, {
    reviewer: ' Asha ', verdict: 'disagree', correctedIntent: 'provide_order_id', correctedTool: 'none', note: 'Check this',
  });
  assert.equal(second.body.id, first.body.id);

  await request('PUT', url, { reviewer: 'Ben', verdict: 'unsure' });
  const call = await request('GET', '/api/calls/call-002');
  assert.deepEqual(
    call.body.turns[1].labels.map((l) => [l.reviewer, l.verdict, l.correctedIntent, l.correctedTool]),
    [['Asha', 'disagree', 'provide_order_id', 'none'], ['Ben', 'unsure', null, null]],
  );

  assert.equal((await request('DELETE', `/api/labels/${first.body.id}`)).status, 204);
  assert.equal((await request('DELETE', `/api/labels/${first.body.id}`)).status, 404);
});

test('rejects labels that make no sense', async () => {
  const url = '/api/turns/call-001.2/labels';
  const bad = [
    {},
    { reviewer: '   ', verdict: 'agree' },
    { reviewer: 'Asha', verdict: 'maybe' },
    { reviewer: 'Asha', verdict: 'disagree', correctedIntent: 'not a name' },
    { reviewer: 'Asha', verdict: 'disagree', correctedTool: '9lives' },
    { reviewer: 'Asha', verdict: 'agree', correctedIntent: 'goodbye' },
    { reviewer: 'Asha', verdict: 'agree', note: 'x'.repeat(1001) },
  ];
  for (const body of bad) {
    assert.equal((await request('PUT', url, body)).status, 400, JSON.stringify(body).slice(0, 80));
  }
  const good = { reviewer: 'Asha', verdict: 'agree' };
  assert.equal((await request('PUT', '/api/turns/call-001.1/labels', good)).status, 400);
  assert.equal((await request('PUT', '/api/turns/nope/labels', good)).status, 404);
});

test('saves runs and compares them', async () => {
  const base = await request('POST', '/api/runs', { agentVersion: '1.1.0' });
  const candidate = await request('POST', '/api/runs', { agentVersion: '1.2.0' });
  assert.equal(base.status, 201);

  const saved = await request('GET', `/api/runs/${base.body.id}`);
  assert.deepEqual(saved.body, base.body);

  const list = await request('GET', '/api/runs');
  assert.deepEqual(list.body.map((r) => r.id), [candidate.body.id, base.body.id]);

  const result = await request('GET', `/api/compare?base=${base.body.id}&candidate=${candidate.body.id}`);
  assert.equal(result.body.summary.regressed, 1);
  assert.equal(result.body.summary.fixed, 2);
});

test('reports bad run requests clearly', async () => {
  assert.equal((await request('POST', '/api/runs', { agentVersion: '9.9.9' })).status, 400);
  assert.equal((await request('POST', '/api/runs')).status, 400);
  assert.equal((await request('POST', '/api/runs', { agentId: 'x' })).status, 400);
  assert.equal((await request('GET', '/api/runs/999')).status, 404);
  assert.equal((await request('GET', '/api/runs/abc')).status, 400);
  assert.equal((await request('GET', '/api/compare?base=1')).status, 400);
  assert.equal((await request('GET', '/api/nope')).status, 404);
});
