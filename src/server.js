'use strict';

// Start here. Opens the database, builds the app, and starts listening.

const path = require('node:path');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT || 4170);
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'workbench.db');

const db = openDatabase(DB_FILE);
const app = createApp(db);

// There is no sign-in, so this only accepts requests from this computer.
app.listen(PORT, '127.0.0.1', (err) => {
  if (err) {
    console.error(`Could not start on port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Voice Agent QA Workbench: http://localhost:${PORT}`);
});
