'use strict';

// All the API routes. Each one checks the request, calls one function from
// calls.js, runs.js or compare.js, and sends back the result as JSON.

const path = require('node:path');
const express = require('express');
const { INTENTS, TOOLS, VERDICTS } = require('./catalog');
const { listAgents, getAgent } = require('./agents');
const { listCalls, getCall, getTurn, saveLabel, deleteLabel } = require('./calls');
const { runAgent, listRuns, getRun } = require('./runs');
const { compareRuns } = require('./compare');
const { HttpError, parseId, parseLabel } = require('./validate');

function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  function findRun(value, name) {
    const run = getRun(db, parseId(value, name));
    if (!run) throw new HttpError(404, `Run ${value} not found`);
    return run;
  }

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/catalog', (req, res) => {
    res.json({ intents: INTENTS, tools: TOOLS, verdicts: VERDICTS, agents: listAgents() });
  });

  // Calls and labels

  app.get('/api/calls', (req, res) => {
    res.json(listCalls(db, req.query.tag));
  });

  app.get('/api/calls/:id', (req, res) => {
    const call = getCall(db, req.params.id);
    if (!call) throw new HttpError(404, `Call ${req.params.id} not found`);
    res.json(call);
  });

  app.put('/api/turns/:id/labels', (req, res) => {
    const turn = getTurn(db, req.params.id);
    if (!turn) throw new HttpError(404, `Turn ${req.params.id} not found`);
    if (turn.speaker !== 'caller') throw new HttpError(400, 'Only caller turns can be labelled');
    res.json(saveLabel(db, turn.id, parseLabel(req.body)));
  });

  app.delete('/api/labels/:id', (req, res) => {
    const wasDeleted = deleteLabel(db, parseId(req.params.id, 'Label id'));
    if (!wasDeleted) throw new HttpError(404, `Label ${req.params.id} not found`);
    res.status(204).end();
  });

  // Runs

  app.get('/api/runs', (req, res) => {
    res.json(listRuns(db));
  });

  app.post('/api/runs', (req, res) => {
    const agent = getAgent(req.body && req.body.agentVersion);
    if (!agent) {
      const versions = listAgents().map(({ version }) => version).join(', ');
      throw new HttpError(400, `agentVersion must be one of: ${versions}`);
    }
    res.status(201).json(runAgent(db, agent));
  });

  app.get('/api/runs/:id', (req, res) => {
    res.json(findRun(req.params.id, 'Run id'));
  });

  app.get('/api/compare', (req, res) => {
    const base = findRun(req.query.base, 'base');
    const candidate = findRun(req.query.candidate, 'candidate');
    res.json(compareRuns(base, candidate));
  });

  // Errors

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
