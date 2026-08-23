'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRunner, listRuns } = require('../src/runs');
const { startApp, startAgent, waitFor, oneLineCall } = require('../testing/helpers');

const bye = { intent: 'goodbye', tool: null, args: {} };
const byeCalls = (count) => Array.from({ length: count }, (_, i) => oneLineCall('Bye', bye, `c${i + 1}`));

async function connect(app, url, extra = {}) {
  const { status, body } = await app.request('POST', '/api/agents', { name: 'My agent', url, ...extra });
  assert.equal(status, 201, JSON.stringify(body));
  return body;
}

async function runToEnd(app, agentId, versionLabel) {
  const { status, body } = await app.request('POST', '/api/runs', { agentId, versionLabel });
  assert.equal(status, 201, JSON.stringify(body));
  return waitFor(async () => {
    const run = (await app.request('GET', `/api/runs/${body.id}`)).body;
    return run.status !== 'running' && run;
  });
}

test('sends each caller line with the earlier lines and the secret header', async (t) => {
  const agent = await startAgent(t, () => bye);
  const app = await startApp(t, {
    calls: [{
      id: 'c1',
      title: 'Two lines',
      turns: [
        { speaker: 'agent', text: 'Hello' },
        { speaker: 'caller', text: 'Where is my order?', expected: { intent: 'order_status', tool: 'ask' } },
        { speaker: 'agent', text: 'On its way' },
        { speaker: 'caller', text: 'Bye', expected: bye },
      ],
    }],
  });
  const { id } = await connect(app, agent.url, { headerValue: 'Bearer top-secret' });
  const run = await runToEnd(app, id, 'prompt 7');

  assert.deepEqual([run.status, run.passed, run.failed, run.errored, run.total], ['done', 1, 1, 0, 2]);
  assert.equal(run.agentName, 'My agent');
  assert.equal(run.agentVersion, 'prompt 7');
  const common = { callId: 'c1', sessionId: `run-${run.id}-c1`, dryRun: true };
  assert.deepEqual(agent.requests.map((request) => request.body), [
    { ...common, text: 'Where is my order?', history: [{ speaker: 'agent', text: 'Hello' }] },
    {
      ...common,
      text: 'Bye',
      history: [
        { speaker: 'agent', text: 'Hello' },
        { speaker: 'caller', text: 'Where is my order?' },
        { speaker: 'agent', text: 'On its way' },
      ],
    },
  ]);
  assert.equal(agent.requests[0].method, 'POST');
  assert.equal(agent.requests[0].headers.authorization, 'Bearer top-secret');
});

test('the secret is never sent back, and can be kept, changed and removed', async (t) => {
  const agent = await startAgent(t, () => bye);
  const app = await startApp(t, { calls: byeCalls(1) });
  const details = { name: 'My agent', url: agent.url, headerName: 'X-Api-Key' };
  const added = await connect(app, agent.url, { ...details, headerValue: 'top-secret' });
  const keyAfter = async (change) => {
    const saved = await app.request('PUT', `/api/agents/${added.id}`, { ...details, ...change });
    const list = await app.request('GET', '/api/agents');
    assert.ok(!/top-secret|new-secret/.test(JSON.stringify([added, saved.body, list.body])));
    await app.request('POST', `/api/agents/${added.id}/test`);
    return [list.body[0].hasSecret, agent.requests.at(-1).headers['x-api-key']];
  };
  assert.deepEqual(await keyAfter({}), [true, 'top-secret']);
  assert.deepEqual(await keyAfter({ headerValue: 'new-secret' }), [true, 'new-secret']);
  assert.deepEqual(await keyAfter({ headerValue: '' }), [false, undefined]);
});

test('a bad answer is recorded on its line and the run goes on', async (t) => {
  const replies = {
    c1: { status: 500, body: 'oops' },
    c2: { body: 'not json' },
    c3: { body: { intent: 5 } },
    c4: { status: 302, body: '', headers: { Location: 'http://127.0.0.1:1/' } },
  };
  const agent = await startAgent(t, ({ body }) => replies[body.callId] || bye);
  const app = await startApp(t, { calls: byeCalls(8) });
  const run = await runToEnd(app, (await connect(app, agent.url)).id);

  assert.deepEqual([run.status, run.passed, run.failed, run.errored], ['done', 4, 0, 4]);
  assert.deepEqual(run.results.slice(0, 5).map((result) => result.error), [
    'The agent answered with HTTP status 500',
    'The agent\'s answer was not JSON',
    '"intent" in the agent\'s answer must be text or null',
    'The agent answered with HTTP status 302',
    null,
  ]);
  assert.equal(run.results[0].actual, null);
});

test('a slow agent times out', async (t) => {
  const agent = await startAgent(t, () => ({ body: bye, delay: 5000 }));
  const app = await startApp(t, { calls: byeCalls(1) });
  const { id } = await connect(app, agent.url, { timeoutSeconds: 1 });
  const { body } = await app.request('POST', `/api/agents/${id}/test`);
  assert.equal(body.ok, false);
  assert.match(body.error, /^No answer within 1 second/);
});

test('a very long answer is refused', async (t) => {
  const agent = await startAgent(t, () => ({ body: JSON.stringify({ intent: 'x'.repeat(300 * 1024) }) }));
  const app = await startApp(t, { calls: byeCalls(1) });
  const { id } = await connect(app, agent.url);
  const { body } = await app.request('POST', `/api/agents/${id}/test`);
  assert.deepEqual([body.ok, body.error], [false, 'The agent\'s answer was too long']);
});

test('a run stops early when the agent is down', async (t) => {
  const app = await startApp(t, { calls: byeCalls(40) });
  const run = await runToEnd(app, (await connect(app, 'http://127.0.0.1:9/')).id);
  assert.equal(run.status, 'failed');
  assert.match(run.error, /^Stopped after 5 errors in a row\. The last one was: Could not reach the agent/);
  assert.ok(run.completed < 40);

  const compared = await app.request('GET', `/api/compare?base=${run.id}&candidate=${run.id}`);
  assert.equal(compared.status, 409);
});

test('a run shows its progress and can be cancelled', async (t) => {
  const agent = await startAgent(t, ({ body }) => ({ body: bye, delay: body.callId === 'c1' ? 0 : 60_000 }));
  const app = await startApp(t, { calls: byeCalls(6) });
  const { id } = await connect(app, agent.url);
  const { body: started } = await app.request('POST', '/api/runs', { agentId: id });
  assert.deepEqual([started.status, started.total], ['running', 6]);

  await waitFor(async () => (await app.request('GET', `/api/runs/${started.id}`)).body.completed === 1);
  assert.equal((await app.request('POST', '/api/runs', { agentId: id })).status, 409);
  assert.equal((await app.request('DELETE', `/api/runs/${started.id}`)).status, 409);

  const { body: cancelled } = await app.request('POST', `/api/runs/${started.id}/cancel`);
  assert.deepEqual([cancelled.status, cancelled.results], ['cancelled', []]);
  assert.equal((await app.request('POST', `/api/runs/${started.id}/cancel`)).status, 409);
  assert.equal((await app.request('DELETE', `/api/runs/${started.id}`)).status, 204);
});

test('four calls are played at the same time, and never more', async (t) => {
  let playing = 0;
  let most = 0;
  const agent = await startAgent(t, () => {
    playing += 1;
    most = Math.max(most, playing);
    setTimeout(() => { playing -= 1; }, 80);
    return { body: bye, delay: 100 };
  });
  const app = await startApp(t, { calls: byeCalls(12) });
  const run = await runToEnd(app, (await connect(app, agent.url)).id);
  assert.equal(run.passed, 12);
  assert.equal(most, 4);
});

test('a run that the server left unfinished is marked after a restart', async (t) => {
  const { db } = await startApp(t);
  db.prepare(`INSERT INTO runs (agent_name, agent_version, created_at, status, total, passed)
    VALUES ('My agent', '', '2026-01-01', 'running', 5, 0)`).run();
  createRunner(db);
  assert.equal(listRuns(db)[0].status, 'failed');
  assert.match(listRuns(db)[0].error, /server stopped/);
});

test('wrong agent details are refused', async (t) => {
  const app = await startApp(t, { calls: byeCalls(1) });
  const good = { name: 'A', url: 'https://example.com/agent' };
  const bad = [
    {}, { ...good, name: ' ' }, { ...good, url: 'ftp://example.com' }, { ...good, url: 'nope' },
    { ...good, url: 'https://me:pass@example.com' }, { ...good, headerName: 'Content-Length' },
    { ...good, headerName: 'bad name' }, { ...good, headerName: 5 }, { ...good, headerValue: 'a\r\nb: c' },
    { ...good, timeoutSeconds: 0 }, { ...good, timeoutSeconds: 999 },
  ];
  for (const body of bad) {
    assert.equal((await app.request('POST', '/api/agents', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await app.request('POST', '/api/agents', good)).status, 201);
  assert.equal((await app.request('POST', '/api/agents', { ...good, name: 'a' })).status, 409);
  assert.equal((await app.request('POST', '/api/runs', { agentId: 99 })).status, 404);
});

test('the example agent server works and scores the same as the built-in agent', async (t) => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'examples', 'agent-server.js')], {
    env: { ...process.env, PORT: '0', AGENT_KEY: 'test-key', AGENT_VERSION: '1.1.0' },
  });
  t.after(() => child.kill());
  const url = await new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => resolve(String(data).match(/http:\S+/)[0]));
    child.on('exit', () => reject(new Error('The example agent stopped')));
  });

  const app = await startApp(t);
  const { id } = await connect(app, url, { headerValue: 'Bearer wrong' });
  const refused = await app.request('POST', `/api/agents/${id}/test`);
  assert.equal(refused.body.error, 'The agent answered with HTTP status 401');

  await app.request('PUT', `/api/agents/${id}`, { name: 'Example', url, headerValue: 'Bearer test-key' });
  const run = await runToEnd(app, id, '1.1.0');
  assert.equal(`${run.passed} of ${run.total}`, '17 of 19');
});
