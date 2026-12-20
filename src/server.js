'use strict';

const { readConfig } = require('./config');
const { openDatabase } = require('./db');
const { createRunner } = require('./runs');
const { createApp } = require('./app');
const { readSampleCalls } = require('./samples');
const { hasUsers, addUser } = require('./accounts');
const { parseUser } = require('./validate');

async function main() {
  const config = readConfig();
  const db = openDatabase(config.dbFile, config.sampleData ? readSampleCalls() : []);

  if (config.adminPassword && !hasUsers(db)) {
    const admin = parseUser({ name: config.adminName, password: config.adminPassword, isAdmin: true });
    await addUser(db, admin);
    console.log(`Created the first account: ${admin.name}`);
  }
  if (!config.isLocal && !hasUsers(db)) {
    throw new Error('Set ADMIN_PASSWORD (12 characters or more) to create the first account before using HOST');
  }

  const runner = createRunner(db);
  const app = createApp({
    db,
    runner,
    isLocal: config.isLocal,
    trustProxy: config.trustProxy,
    builtInAgents: config.sampleData,
  });
  const server = app.listen(config.port, config.host, (err) => {
    if (err) {
      console.error(`Could not start on port ${config.port}: ${err.message}`);
      process.exit(1);
    }
    const name = config.isLocal ? 'localhost' : config.host;
    console.log(`Voice Agent QA Workbench: http://${name}:${server.address().port}`);
    if (!config.isLocal && !config.trustProxy) {
      console.log('Passwords are only safe over HTTPS. Put this behind an HTTPS proxy and set TRUST_PROXY=1.');
    }
  });

  let isStopping = false;
  async function stop() {
    if (isStopping) return;
    isStopping = true;
    setTimeout(() => process.exit(1), 8000).unref();
    await runner.stopAll();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(`Could not start: ${err.message}`);
  process.exit(1);
});
