'use strict';

const path = require('node:path');
const express = require('express');
const access = require('./access');
const accounts = require('./accounts');
const { listAgents, getAgent } = require('./agents');
const { listCalls, getCall, getTurn, listNames, saveLabel, getLabel, deleteLabel } = require('./calls');
const { saveCall, importCalls, exportCalls, deleteCall } = require('./edit-calls');
const agents = require('./connected-agents');
const { builtInAgent, connectedAgent, listRuns, getRun, deleteRun } = require('./runs');
const { compareRuns } = require('./compare');
const check = require('./validate');

const { HttpError, parseId } = check;
const { requireUser, requireAdmin } = access;

function createApp({ db, runner, isLocal = true, trustProxy = false, builtInAgents = true }) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);

  app.use(access.setSecurityHeaders);
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    lastModified: false,
    etag: false,
  }));

  app.get('/api/health', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  });

  app.use('/api', access.blockOtherSites, access.findUser(db, { isLocal }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const signInLimit = access.createSignInLimit();

  app.get('/api/session', (req, res) => {
    res.json({ signInRequired: req.signInRequired, user: req.signInRequired ? req.user : null });
  });

  app.post('/api/session', express.json({ limit: '5kb' }), async (req, res) => {
    const { name, password } = req.body || {};
    if (typeof name !== 'string' || typeof password !== 'string' || password.length > 200) {
      throw new HttpError(400, 'Enter your name and password');
    }
    const trimmedName = name.trim();
    signInLimit.addTry(req, trimmedName);
    const user = await accounts.checkSignIn(db, trimmedName, password);
    if (!user) throw new HttpError(401, 'Wrong name or password');
    signInLimit.takeBack(req, trimmedName);
    const { token, expiresAt } = accounts.startSession(db, user.id);
    res.cookie(access.COOKIE, token, { ...access.cookieOptions(req), expires: expiresAt });
    res.json(user);
  });

  app.delete('/api/session', (req, res) => {
    if (req.sessionToken) accounts.endSession(db, req.sessionToken);
    res.clearCookie(access.COOKIE, access.cookieOptions(req));
    res.status(204).end();
  });

  // Everything below needs a signed-in user, unless there are no accounts yet.
  app.use('/api', requireUser);
  app.use('/api/import', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/catalog', (req, res) => {
    res.json({ ...listNames(db), verdicts: check.VERDICTS, agents: builtInAgents ? listAgents() : [] });
  });

  function findCall(id) {
    const call = getCall(db, id);
    if (!call) throw new HttpError(404, `Call ${id} not found`);
    return call;
  }

  app.get('/api/calls', (req, res) => {
    res.json(listCalls(db, req.query.tag));
  });

  app.get('/api/calls/:id', (req, res) => {
    res.json(findCall(req.params.id));
  });

  app.post('/api/calls', (req, res) => {
    const call = check.parseCall(req.body);
    if (call.id && getCall(db, call.id)) throw new HttpError(409, `Call ${call.id} already exists`);
    res.status(201).json(saveCall(db, call));
  });

  app.put('/api/calls/:id', (req, res) => {
    findCall(req.params.id);
    res.json(saveCall(db, check.parseCall({ ...req.body, id: req.params.id })));
  });

  app.delete('/api/calls/:id', requireAdmin, (req, res) => {
    findCall(req.params.id);
    deleteCall(db, req.params.id);
    res.status(204).end();
  });

  app.post('/api/import/calls', (req, res) => {
    res.json(importCalls(db, check.parseCalls(req.body)));
  });

  app.get('/api/export/calls', (req, res) => {
    res.attachment('calls.json').type('json').send(`${JSON.stringify(exportCalls(db), null, 2)}\n`);
  });

  app.put('/api/turns/:id/labels', (req, res) => {
    const turn = getTurn(db, req.params.id);
    if (!turn) throw new HttpError(404, `Turn ${req.params.id} not found`);
    if (turn.speaker !== 'caller') throw new HttpError(400, 'Only caller turns can be labelled');
    const reviewer = req.user.name || req.body?.reviewer;
    res.json(saveLabel(db, turn.id, check.parseLabel({ ...req.body, reviewer })));
  });

  app.delete('/api/labels/:id', (req, res) => {
    const label = getLabel(db, parseId(req.params.id, 'Label id'));
    if (!label) throw new HttpError(404, `Label ${req.params.id} not found`);
    if (!req.user.isAdmin && label.reviewer !== req.user.name) {
      throw new HttpError(403, 'You can only remove your own labels');
    }
    deleteLabel(db, label.id);
    res.status(204).end();
  });

  function findAgent(value) {
    const row = agents.findAgentRow(db, parseId(value, 'Agent id'));
    if (!row) throw new HttpError(404, `Agent ${value} not found`);
    return row;
  }

  function checkAgentName(name, exceptId) {
    if (agents.isNameTaken(db, name, exceptId)) throw new HttpError(409, `There is already an agent named ${name}`);
  }

  app.get('/api/agents', (req, res) => {
    res.json(agents.listConnectedAgents(db));
  });

  app.post('/api/agents', requireAdmin, (req, res) => {
    const agent = check.parseAgent(req.body);
    checkAgentName(agent.name);
    res.status(201).json(agents.addAgent(db, agent));
  });

  app.put('/api/agents/:id', requireAdmin, (req, res) => {
    const { id } = findAgent(req.params.id);
    const agent = check.parseAgent(req.body);
    checkAgentName(agent.name, id);
    res.json(agents.updateAgent(db, id, agent));
  });

  app.delete('/api/agents/:id', requireAdmin, (req, res) => {
    agents.deleteAgent(db, findAgent(req.params.id).id);
    res.status(204).end();
  });

  app.post('/api/agents/:id/test', requireAdmin, async (req, res) => {
    const row = findAgent(req.params.id);
    const text = 'Hello, can you help me?';
    try {
      const answer = await agents.askAgent(row, {
        callId: 'connection-test', sessionId: 'connection-test', text, history: [],
      });
      res.json({ ok: true, text, answer });
    } catch (err) {
      if (!(err instanceof agents.AgentError)) throw err;
      res.json({ ok: false, text, error: err.message });
    }
  });

  function findRun(value, name) {
    const run = getRun(db, parseId(value, name));
    if (!run) throw new HttpError(404, `Run ${value} not found`);
    return run;
  }

  function findRunner({ agentId, agentVersion, versionLabel } = {}) {
    if (agentId !== undefined) return connectedAgent(findAgent(agentId), check.parseVersionLabel(versionLabel));
    const rules = builtInAgents && getAgent(agentVersion);
    if (rules) return builtInAgent(rules);
    const versions = builtInAgents ? listAgents().map(({ version }) => version).join(', ') : 'none, the built-in agents are off';
    throw new HttpError(400, `Send the agentId of a connected agent, or an agentVersion from: ${versions}`);
  }

  app.get('/api/runs', (req, res) => {
    res.json(listRuns(db));
  });

  app.post('/api/runs', async (req, res) => {
    const agent = findRunner(req.body);
    const { runId, finished } = runner.start(agent, req.user.name);
    if (agent.id === null) await finished;
    res.status(201).json(getRun(db, runId));
  });

  app.get('/api/runs/:id', (req, res) => {
    res.json(findRun(req.params.id, 'Run id'));
  });

  app.post('/api/runs/:id/cancel', async (req, res) => {
    const run = findRun(req.params.id, 'Run id');
    if (!await runner.cancel(run.id)) throw new HttpError(409, 'This run is already over');
    res.json(getRun(db, run.id));
  });

  app.delete('/api/runs/:id', requireAdmin, (req, res) => {
    const run = findRun(req.params.id, 'Run id');
    if (run.status === 'running') throw new HttpError(409, 'Cancel the run before deleting it');
    deleteRun(db, run.id);
    res.status(204).end();
  });

  app.get('/api/compare', (req, res) => {
    const base = findRun(req.query.base, 'base');
    const candidate = findRun(req.query.candidate, 'candidate');
    const unfinished = [base, candidate].find((run) => run.status !== 'done');
    if (unfinished) throw new HttpError(409, `Run ${unfinished.id} did not finish, so it cannot be compared`);
    res.json(compareRuns(base, candidate));
  });

  app.put('/api/session/password', async (req, res) => {
    if (!req.user.id) throw new HttpError(400, 'There is no account to change');
    const { currentPassword, newPassword } = req.body || {};
    const password = check.parsePassword(newPassword);
    signInLimit.addTry(req, req.user.name);
    if (!await accounts.checkSignIn(db, req.user.name, String(currentPassword ?? '').slice(0, 200))) {
      throw new HttpError(400, 'Your current password is wrong');
    }
    signInLimit.takeBack(req, req.user.name);
    await accounts.setPassword(db, req.user.id, password);
    // setPassword signs this person out everywhere, so start a new session here.
    const { token, expiresAt } = accounts.startSession(db, req.user.id);
    res.cookie(access.COOKIE, token, { ...access.cookieOptions(req), expires: expiresAt });
    res.status(204).end();
  });

  app.use('/api/users', requireAdmin);

  function findAccount(value) {
    const user = accounts.getUser(db, parseId(value, 'User id'));
    if (!user) throw new HttpError(404, `User ${value} not found`);
    return user;
  }

  app.get('/api/users', (req, res) => {
    res.json(accounts.listUsers(db));
  });

  app.post('/api/users', async (req, res) => {
    const details = check.parseUser(req.body);
    // The first account turns sign-in on, so it has to be one that can manage the app.
    const isFirst = !accounts.hasUsers(db);
    const user = await accounts.addUser(db, { ...details, isAdmin: isFirst || details.isAdmin });
    if (!user) throw new HttpError(409, `There is already an account named ${details.name}`);
    res.status(201).json(user);
  });

  app.put('/api/users/:id/password', async (req, res) => {
    const user = findAccount(req.params.id);
    await accounts.setPassword(db, user.id, check.parsePassword(req.body?.password));
    res.status(204).end();
  });

  app.delete('/api/users/:id', (req, res) => {
    const user = findAccount(req.params.id);
    if (user.isAdmin && accounts.countAdmins(db) === 1) {
      throw new HttpError(409, 'This is the only admin. Add another admin first.');
    }
    accounts.deleteUser(db, user.id);
    res.status(204).end();
  });

  app.use('/api', (req) => {
    throw new HttpError(404, `No route for ${req.method} ${req.originalUrl}`);
  });

  // Express treats a function with four arguments as the error handler.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  return app;
}

module.exports = { createApp };
