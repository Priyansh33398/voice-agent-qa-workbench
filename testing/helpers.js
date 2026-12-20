'use strict';

const http = require('node:http');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');
const { createRunner, builtInAgent, getRun } = require('../src/runs');
const { getAgent } = require('../src/agents');

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function startApp(t, { calls, ...options } = {}) {
  const db = openDatabase(':memory:', calls);
  const runner = createRunner(db);
  const { server, url } = await listen(createApp({ db, runner, ...options }));
  t.after(async () => {
    await runner.stopAll();
    server.close();
    server.closeAllConnections();
    db.close();
  });
  return { db, runner, url, request: createBrowser(url) };
}

function createBrowser(url) {
  let cookie = '';
  return async function request(method, path, body, headers = {}) {
    const res = await fetch(url + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };
}

async function startAgent(t, answer) {
  const requests = [];
  const { server, url } = await listen(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = { method: req.method, headers: req.headers, body: JSON.parse(Buffer.concat(chunks)) };
    requests.push(request);
    const reply = answer(request);
    const { status = 200, body, delay = 0, headers = {} } = 'intent' in reply ? { body: reply } : reply;
    setTimeout(() => {
      res.writeHead(status, headers);
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    }, delay).unref();
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url, requests };
}

async function runBuiltIn(db, version) {
  const { runId, finished } = createRunner(db).start(builtInAgent(getAgent(version)));
  await finished;
  return getRun(db, runId);
}

async function waitFor(check) {
  for (let tries = 0; tries < 1000; tries += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  throw new Error('Waited too long');
}

function oneLineCall(text, expected, id = 'c1') {
  return { id, title: 'Test call', turns: [{ speaker: 'caller', text, expected }] };
}

module.exports = { startApp, createBrowser, startAgent, runBuiltIn, waitFor, oneLineCall };
