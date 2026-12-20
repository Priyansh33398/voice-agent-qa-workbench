'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { readConfig } = require('./config');

async function main() {
  const { dbFile } = readConfig();
  const target = path.resolve(process.argv[2] || `backup-${new Date().toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(target)) throw new Error(`${target} already exists`);
  fs.mkdirSync(path.dirname(target), { recursive: true });

  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  await db.backup(target);
  db.close();
  console.log(`Saved a copy to ${target}`);
}

main().catch((err) => {
  console.error(`Backup failed: ${err.message}`);
  process.exit(1);
});
