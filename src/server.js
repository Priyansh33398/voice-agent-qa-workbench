'use strict';

const path = require('node:path');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 4170);
const dbFile = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'workbench.db');

// There is no sign-in, so this listens on this computer only.
const server = createApp(openDatabase(dbFile)).listen(port, '127.0.0.1', (err) => {
  if (err) {
    console.error(`Could not start on port ${port}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Voice Agent QA Workbench: http://localhost:${server.address().port}`);
});
