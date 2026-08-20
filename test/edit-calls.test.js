'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/db');
const { saveLabel, getCall, listCalls } = require('../src/calls');
const { deleteCall } = require('../src/edit-calls');
const { listRuns } = require('../src/runs');
const { startApp, runBuiltIn, oneLineCall } = require('../testing/helpers');

const refundCall = {
  title: 'Refund',
  tags: ['billing', 'billing', ' new '],
  turns: [
    { speaker: 'agent', text: 'Hello' },
    { speaker: 'caller', text: 'I want a refund', expected: { intent: 'refund', tool: 'crm.refund', args: { orderId: '1' } } },
  ],
};

test('adds, edits and deletes a call', async (t) => {
  const { request } = await startApp(t, { calls: [] });
  const added = await request('POST', '/api/calls', refundCall);
  assert.equal(added.status, 201);
  const url = `/api/calls/${added.body.id}`;

  const { body: call } = await request('GET', url);
  assert.deepEqual(call.tags, ['billing', 'new']);
  assert.deepEqual(call.turns[1].expected, refundCall.turns[1].expected);
  const { body: catalog } = await request('GET', '/api/catalog');
  assert.deepEqual([catalog.intents, catalog.tools], [['refund'], ['crm.refund']]);

  assert.equal((await request('PUT', url, { ...call, title: 'Money back' })).status, 200);
  assert.equal((await request('GET', url)).body.title, 'Money back');
  assert.equal((await request('DELETE', url)).status, 204);
  assert.equal((await request('GET', url)).status, 404);
  assert.equal((await request('PUT', url, refundCall)).status, 404);
});

test('lines keep their ids when they move, and a removed id is never used again', async (t) => {
  const { request } = await startApp(t, { calls: [{ ...refundCall, id: 'c1' }] });
  const { body: call } = await request('GET', '/api/calls/c1');
  const [hello, refund] = call.turns;
  const idsAfter = async (turns) => {
    const { status, body } = await request('PUT', '/api/calls/c1', { ...call, turns });
    assert.equal(status, 200, JSON.stringify(body));
    return (await request('GET', '/api/calls/c1')).body.turns.map((turn) => turn.id);
  };
  assert.deepEqual(await idsAfter([refund, hello]), ['c1.2', 'c1.1']);
  assert.deepEqual(await idsAfter([refund]), ['c1.2']);
  assert.deepEqual(await idsAfter([{ speaker: 'agent', text: 'New' }, refund]), ['c1.3', 'c1.2']);
  assert.deepEqual(await idsAfter([refund, { speaker: 'agent', text: 'Newer' }]), ['c1.2', 'c1.4']);
});

test('a label stays when its line moves, and goes when the line changes', async (t) => {
  const { request } = await startApp(t, { calls: [{ ...refundCall, id: 'c1' }] });
  await request('PUT', '/api/turns/c1.2/labels', { reviewer: 'Asha', verdict: 'agree' });
  const { body: call } = await request('GET', '/api/calls/c1');
  const [hello, refund] = call.turns;

  const moved = await request('PUT', '/api/calls/c1', { ...call, turns: [refund, hello] });
  assert.equal(moved.body.removedLabels, 0);
  assert.equal((await request('GET', '/api/calls/c1')).body.turns[0].labels.length, 1);

  const changed = { ...refund, expected: { ...refund.expected, tool: 'other_tool' } };
  const edited = await request('PUT', '/api/calls/c1', { ...call, turns: [changed, hello] });
  assert.equal(edited.body.removedLabels, 1);
  assert.equal((await request('GET', '/api/calls/c1')).body.turns[0].labels.length, 0);
});

test('exported calls can be imported somewhere else, and importing twice changes nothing', async (t) => {
  const from = await startApp(t);
  const to = await startApp(t, { calls: [] });
  const exported = await from.request('GET', '/api/export/calls');
  assert.match(exported.headers.get('content-disposition'), /calls\.json/);

  const first = await to.request('POST', '/api/import/calls', exported.body);
  assert.deepEqual([first.body.added, first.body.updated, first.body.newNames], [12, 0, []]);
  await to.request('PUT', '/api/turns/call-001.2/labels', { reviewer: 'Asha', verdict: 'agree' });
  const again = await to.request('POST', '/api/import/calls', exported.body);
  assert.deepEqual([again.body.added, again.body.updated, again.body.removedLabels], [0, 12, 0]);
  assert.deepEqual((await to.request('GET', '/api/export/calls')).body, exported.body);
});

test('an import with one mistake saves nothing and says where it is', async (t) => {
  const { request } = await startApp(t, { calls: [] });
  const file = [oneLineCall('Bye', { intent: 'goodbye' }), oneLineCall('Hi', { intent: 'not a name' }, 'c2')];
  const result = await request('POST', '/api/import/calls', file);
  assert.equal(result.status, 400);
  assert.match(result.body.error, /^Call 2 \(c2\), line 1: the intent must start with a letter/);
  assert.deepEqual((await request('GET', '/api/calls')).body, []);
});

test('an import points out names that were not used before', async (t) => {
  const { request } = await startApp(t);
  const { body } = await request('POST', '/api/import/calls', [oneLineCall('Bye', { intent: 'goodby' })]);
  assert.deepEqual(body.newNames, ['goodby']);
});

test('a large import is accepted', async (t) => {
  const { request } = await startApp(t, { calls: [] });
  const calls = Array.from({ length: 2000 }, (_, i) => oneLineCall('x'.repeat(1000), { intent: 'a' }, `c${i}`));
  const { status, body } = await request('POST', '/api/import/calls', calls);
  assert.deepEqual([status, body.added], [200, 2000]);
});

test('calls that make no sense are refused', async (t) => {
  const { request } = await startApp(t, { calls: [] });
  const withLine = (change) => ({
    title: 'T', turns: [{ speaker: 'caller', text: 'Hi', expected: {}, ...change }],
  });
  const bad = [
    [], {}, { title: 'T' }, { title: 'T', turns: [] }, { ...withLine({}), title: ' ' }, { ...withLine({}), tags: 'a' },
    { ...withLine({}), id: 'bad id' }, { ...withLine({}), id: ['a'] },
    withLine({ speaker: 'robot' }), withLine({ text: '' }), withLine({ id: 'other.1' }),
    withLine({ expected: undefined }), withLine({ expected: { args: [] } }), withLine({ expected: { args: { a: 1 } } }),
    withLine({ expected: { tool: ['x'] } }),
    { id: 'c1', title: 'T', turns: [{ id: 'c1.1', speaker: 'agent', text: 'a' }, { id: 'c1.1', speaker: 'agent', text: 'b' }] },
  ];
  for (const body of bad) {
    const result = await request('POST', '/api/calls', body);
    assert.equal(result.status, 400, `${JSON.stringify(body)} gave ${JSON.stringify(result.body)}`);
  }
  assert.equal((await request('POST', '/api/import/calls', {})).status, 400);
  const sameId = { ...withLine({}), id: 'same' };
  assert.equal((await request('POST', '/api/import/calls', [sameId, sameId])).status, 400);
});

test('edits, deletions, labels and runs are still there after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'));
  const file = path.join(dir, 'new-folder', 'test.db');
  try {
    const first = openDatabase(file);
    saveLabel(first, 'call-001.2', {
      reviewer: 'Asha', verdict: 'agree', correctedIntent: null, correctedTool: null, note: '',
    });
    deleteCall(first, 'call-002');
    await runBuiltIn(first, '1.0.0');
    first.close();

    const second = openDatabase(file);
    assert.equal(getCall(second, 'call-001').turns[1].labels[0].reviewer, 'Asha');
    assert.equal(listRuns(second).length, 1);
    assert.equal(listCalls(second).length, 11);
    second.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
