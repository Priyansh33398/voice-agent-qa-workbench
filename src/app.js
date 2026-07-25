'use strict';

const path = require('node:path');
const express = require('express');
const { INTENTS, TOOLS, VERDICTS } = require('./catalog');
const { listAgents, getAgent } = require('./agents');
const { listCalls, getCall, getTurn, saveLabel, deleteLabel } = require('./calls');
const { runAgent, listRuns, getRun, compareRuns } = require('./regression');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseId(value, name) {
  if (!/^[1-9]\d{0,14}$/.test(String(value))) {
    throw new HttpError(400, `${name} must be a positive whole number`);
  }
  return Number(value);
}

function findRun(db, value, name) {
  const run = getRun(db, parseId(value, name));
  if (!run) throw new HttpError(404, `Run ${value} not found`);
  return run;
}

function parseLabel(body) {
  const { reviewer, verdict, correctedIntent = null, correctedTool = null, note = '' } = body || {};
  if (typeof reviewer !== 'string' || !reviewer.trim() || reviewer.trim().length > 60) {
    throw new HttpError(400, 'reviewer is required and can be up to 60 characters');
  }
  if (!VERDICTS.includes(verdict)) {
    throw new HttpError(400, `verdict must be one of: ${VERDICTS.join(', ')}`);
  }
  if (correctedIntent !== null && !INTENTS.includes(correctedIntent)) {
    throw new HttpError(400, 'correctedIntent is not a known intent');
  }
  // "none" records that the right action was to call no tool at all.
  if (correctedTool !== null && correctedTool !== 'none' && !TOOLS.includes(correctedTool)) {
    throw new HttpError(400, 'correctedTool is not a known tool');
  }
  if (verdict !== 'disagree' && (correctedIntent !== null || correctedTool !== null)) {
    throw new HttpError(400, 'Corrections are only allowed when the verdict is disagree');
  }
  if (typeof note !== 'string' || note.length > 1000) {
    throw new HttpError(400, 'note must be text of up to 1000 characters');
  }
  return { reviewer: reviewer.trim(), verdict, correctedIntent, correctedTool, note: note.trim() };
}

function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/api/catalog', (req, res) => {
    res.json({ intents: INTENTS, tools: TOOLS, verdicts: VERDICTS, agents: listAgents() });
  });

  app.get('/api/calls', (req, res) => res.json(listCalls(db, { tag: req.query.tag })));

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
    if (!deleteLabel(db, parseId(req.params.id, 'Label id'))) {
      throw new HttpError(404, `Label ${req.params.id} not found`);
    }
    res.status(204).end();
  });

  app.get('/api/runs', (req, res) => res.json(listRuns(db)));

  app.post('/api/runs', (req, res) => {
    const version = req.body && req.body.agentVersion;
    const agent = getAgent(version);
    if (!agent) {
      const known = listAgents().map((a) => a.version).join(', ');
      throw new HttpError(400, `agentVersion must be one of: ${known}`);
    }
    res.status(201).json(runAgent(db, agent));
  });

  app.get('/api/runs/:id', (req, res) => res.json(findRun(db, req.params.id, 'Run id')));

  app.get('/api/compare', (req, res) => {
    const base = findRun(db, req.query.base, 'base');
    const candidate = findRun(db, req.query.candidate, 'candidate');
    res.json(compareRuns(base, candidate));
  });

  app.use('/api', (req) => {
    throw new HttpError(404, `No route for ${req.method} ${req.originalUrl}`);
  });

  // Express needs all four arguments to treat this as the error handler.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  return app;
}

module.exports = { createApp };
