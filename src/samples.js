'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SAMPLES_FILE = path.join(__dirname, '..', 'fixtures', 'calls.json');

function readSampleCalls() {
  return JSON.parse(fs.readFileSync(SAMPLES_FILE, 'utf8'));
}

module.exports = { readSampleCalls };
