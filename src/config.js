'use strict';

const path = require('node:path');

const THIS_COMPUTER = ['127.0.0.1', 'localhost', '::1'];

function readConfig(env = process.env) {
  const port = Number(env.PORT || 4170);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a number from 0 to 65535, not "${env.PORT}"`);
  }
  const host = env.HOST || '127.0.0.1';
  return {
    port,
    host,
    isLocal: THIS_COMPUTER.includes(host),
    dbFile: env.DB_FILE || path.join(__dirname, '..', 'data', 'workbench.db'),
    adminName: env.ADMIN_NAME || 'admin',
    adminPassword: env.ADMIN_PASSWORD || '',
    trustProxy: ['1', 'true', 'on'].includes(String(env.TRUST_PROXY).toLowerCase()),
    sampleData: String(env.SAMPLE_DATA).toLowerCase() !== 'off',
  };
}

module.exports = { readConfig, THIS_COMPUTER };
