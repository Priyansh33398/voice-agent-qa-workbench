'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');
const { addUser } = require('../src/accounts');
const { startApp, createBrowser, oneLineCall } = require('../testing/helpers');

const ADMIN = { name: 'Admin', password: 'correct horse battery' };
const ASHA = { name: 'Asha', password: 'a long enough password' };
const LONG = 'another long password';
const calls = [oneLineCall('Bye', { intent: 'goodbye' })];

async function startTeamApp(t, options = {}) {
  const app = await startApp(t, { calls, isLocal: false, ...options });
  await Promise.all([addUser(app.db, { ...ADMIN, isAdmin: true }), addUser(app.db, { ...ASHA, isAdmin: false })]);
  const signIn = async (account) => {
    const request = createBrowser(app.url);
    const { status, body } = await request('POST', '/api/session', account);
    assert.equal(status, 200, JSON.stringify(body));
    return request;
  };
  const [admin, asha] = await Promise.all([signIn(ADMIN), signIn(ASHA)]);
  return { ...app, signIn, admin, asha };
}

test('nothing can be read or changed without signing in', async (t) => {
  const { request } = await startTeamApp(t);
  const routes = [
    ['GET', '/api/catalog'], ['GET', '/api/calls'], ['GET', '/api/calls/c1'], ['POST', '/api/calls'],
    ['PUT', '/api/calls/c1'], ['DELETE', '/api/calls/c1'], ['POST', '/api/import/calls'], ['GET', '/api/export/calls'],
    ['PUT', '/api/turns/c1.1/labels'], ['DELETE', '/api/labels/1'], ['GET', '/api/agents'], ['POST', '/api/agents'],
    ['PUT', '/api/agents/1'], ['DELETE', '/api/agents/1'], ['POST', '/api/agents/1/test'], ['GET', '/api/runs'],
    ['POST', '/api/runs'], ['GET', '/api/runs/1'], ['POST', '/api/runs/1/cancel'], ['DELETE', '/api/runs/1'],
    ['GET', '/api/compare?base=1&candidate=1'], ['GET', '/api/users'], ['POST', '/api/users'],
    ['PUT', '/api/users/1/password'], ['DELETE', '/api/users/1'], ['PUT', '/api/session/password'],
  ];
  for (const [method, url] of routes) {
    assert.equal((await request(method, url, method === 'GET' ? undefined : {})).status, 401, `${method} ${url}`);
  }
  assert.deepEqual((await request('GET', '/api/session')).body, { signInRequired: true, user: null });
  assert.equal((await request('GET', '/api/health')).status, 200);
});

test('a public address needs sign-in even before there is an account', async (t) => {
  const { request } = await startApp(t, { calls, isLocal: false });
  assert.equal((await request('GET', '/api/calls')).status, 401);
});

test('wrong passwords are refused, and guessing is stopped', async (t) => {
  const { url, signIn } = await startTeamApp(t);
  const request = createBrowser(url);
  const tryPassword = (name) => request('POST', '/api/session', { name, password: 'wrong' });
  const wrongPassword = await tryPassword('Admin');
  const wrongName = await tryPassword('Nobody');
  assert.deepEqual([wrongPassword.status, wrongPassword.body], [wrongName.status, wrongName.body]);

  // All at the same time, which must not get around the limit of 10.
  const results = await Promise.all(Array.from({ length: 15 }, () => tryPassword('ADMIN')));
  const count = (status) => results.filter((result) => result.status === status).length;
  assert.deepEqual([count(401), count(429)], [9, 6]);
  assert.equal((await request('POST', '/api/session', ADMIN)).status, 429);
  await signIn(ASHA); // Other people are not locked out.

  for (const body of [{}, { name: 'Admin' }, { name: ['Admin'], password: 'x' }]) {
    assert.equal((await request('POST', '/api/session', body)).status, 400);
  }
});

test('the cookie is protected, and only a hash of it is saved', async (t) => {
  const { url, db } = await startTeamApp(t, { trustProxy: true });
  const { headers } = await createBrowser(url)('POST', '/api/session', ADMIN, { 'X-Forwarded-Proto': 'https' });
  const cookie = headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(cookie.includes(flag), cookie);
  const token = cookie.match(/workbench_session=([^;]+)/)[1];
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sessions').all()).includes(token));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes(ADMIN.password));
});

test('access ends after signing out, and when the session is too old', async (t) => {
  const { asha, admin, db } = await startTeamApp(t);
  assert.equal((await asha('DELETE', '/api/session')).status, 204);
  assert.equal((await asha('GET', '/api/calls')).status, 401);
  assert.equal((await admin('GET', '/api/calls')).status, 200);
  db.prepare("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'").run();
  assert.equal((await admin('GET', '/api/calls')).status, 401);
});

test('a reviewer can review, edit and run, but not manage', async (t) => {
  const { asha, admin } = await startTeamApp(t);
  assert.equal((await asha('POST', '/api/calls', { ...calls[0], id: 'c2' })).status, 201);
  const run = await asha('POST', '/api/runs', { agentVersion: '1.1.0' });
  assert.deepEqual([run.status, run.body.startedBy], [201, 'Asha']);

  const agent = { name: 'A', url: 'http://127.0.0.1:9/' };
  for (const [method, url, body] of [
    ['DELETE', '/api/calls/c1'], ['DELETE', `/api/runs/${run.body.id}`], ['POST', '/api/agents', agent],
    ['PUT', '/api/agents/1', agent], ['DELETE', '/api/agents/1'], ['POST', '/api/agents/1/test', {}],
    ['GET', '/api/users'], ['POST', '/api/users', { name: 'Eve', password: LONG, isAdmin: true }],
    ['PUT', '/api/users/1/password', { password: LONG }], ['DELETE', '/api/users/1'],
  ]) {
    assert.equal((await asha(method, url, body)).status, 403, `${method} ${url}`);
  }
  assert.equal((await admin('DELETE', '/api/calls/c1')).status, 204);
});

test('people label under their own name and only remove their own labels', async (t) => {
  const { asha, admin } = await startTeamApp(t);
  const label = await asha('PUT', '/api/turns/c1.1/labels', { reviewer: 'Admin', verdict: 'agree' });
  assert.equal(label.body.reviewer, 'Asha');
  const other = await admin('PUT', '/api/turns/c1.1/labels', { verdict: 'unsure' });
  assert.equal((await asha('DELETE', `/api/labels/${other.body.id}`)).status, 403);
  assert.equal((await asha('DELETE', `/api/labels/${label.body.id}`)).status, 204);
  assert.equal((await admin('DELETE', `/api/labels/${other.body.id}`)).status, 204);
});

test('changing a password signs out the other devices only', async (t) => {
  const { asha, signIn, url } = await startTeamApp(t);
  const phone = await signIn(ASHA);
  const change = (currentPassword, newPassword) => (
    asha('PUT', '/api/session/password', { currentPassword, newPassword })
  );
  assert.equal((await change('wrong', LONG)).status, 400);
  assert.equal((await change(ASHA.password, 'short')).status, 400);
  assert.equal((await change(ASHA.password, LONG)).status, 204);
  assert.equal((await asha('GET', '/api/calls')).status, 200);
  assert.equal((await phone('GET', '/api/calls')).status, 401);
  assert.equal((await createBrowser(url)('POST', '/api/session', ASHA)).status, 401);
});

test('an admin manages accounts, but cannot remove the last admin', async (t) => {
  const { admin, asha } = await startTeamApp(t);
  assert.equal((await admin('POST', '/api/users', { name: 'asha', password: LONG })).status, 409);
  assert.equal((await admin('POST', '/api/users', { name: 'Ben', password: 'short' })).status, 400);
  const ben = await admin('POST', '/api/users', { name: 'Ben', password: LONG, isAdmin: true });
  assert.deepEqual([ben.status, ben.body.isAdmin], [201, true]);

  const { body: users } = await admin('GET', '/api/users');
  assert.deepEqual(users.map((user) => Object.keys(user)), Array(3).fill(['id', 'name', 'isAdmin', 'createdAt']));
  const idOf = (name) => users.find((user) => user.name === name).id;

  assert.equal((await admin('PUT', `/api/users/${idOf('Asha')}/password`, { password: LONG })).status, 204);
  assert.equal((await asha('GET', '/api/calls')).status, 401);
  assert.equal((await admin('DELETE', `/api/users/${idOf('Ben')}`)).status, 204);
  assert.equal((await admin('DELETE', `/api/users/${idOf('Admin')}`)).status, 409);
});

test('without accounts it works on this computer, until the first account is added', async (t) => {
  const { request } = await startApp(t, { calls });
  assert.deepEqual((await request('GET', '/api/session')).body, { signInRequired: false, user: null });
  assert.equal((await request('GET', '/api/calls')).status, 200);
  const first = await request('POST', '/api/users', { name: 'Asha', password: LONG });
  assert.equal(first.body.isAdmin, true);
  assert.equal((await request('GET', '/api/calls')).status, 401);
});

// fetch() does not allow changing the Host header, so this uses http directly.
function getStatus(url, headers) {
  return new Promise((resolve, reject) => {
    http.get(`${url}/api/calls`, { headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
}

test('without accounts, other addresses and other websites are refused', async (t) => {
  const { url, request } = await startApp(t, { calls });
  const { port } = new URL(url);
  assert.equal(await getStatus(url, { Host: `localhost:${port}` }), 200);
  assert.equal(await getStatus(url, { Host: `[::1]:${port}` }), 200);
  assert.equal(await getStatus(url, { Host: `evil.example:${port}` }), 403);
  assert.equal(await getStatus(url, { Host: 'localhost', 'X-Forwarded-For': '203.0.113.5' }), 403);

  const body = { agentVersion: '1.1.0' };
  assert.equal((await request('POST', '/api/runs', body, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await request('POST', '/api/runs', body, { 'Sec-Fetch-Site': 'same-origin' })).status, 201);
});

test('pages are sent with security headers', async (t) => {
  const { url } = await startApp(t, { calls });
  const { headers } = await fetch(url);
  assert.match(headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-powered-by'), null);
});

test('the server refuses to start in public without a good password', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const start = (env) => spawnSync(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], {
    env: { ...process.env, HOST: '0.0.0.0', DB_FILE: path.join(dir, 'test.db'), ADMIN_PASSWORD: '', ...env },
    encoding: 'utf8',
    timeout: 20_000,
  });
  const none = start({});
  assert.equal(none.status, 1);
  assert.match(none.stderr, /Set ADMIN_PASSWORD/);
  const short = start({ ADMIN_PASSWORD: 'short' });
  assert.equal(short.status, 1);
  assert.match(short.stderr, /12 to 200 characters/);
  assert.match(start({ PORT: 'abc' }).stderr, /PORT must be a number/);
});
