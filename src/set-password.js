'use strict';

const readline = require('node:readline/promises');
const { readConfig } = require('./config');
const { openDatabase } = require('./db');
const { listUsers, addUser, setPassword } = require('./accounts');
const { parseUser } = require('./validate');

async function main() {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  const password = await input.question('New password (shown while you type): ');
  input.close();

  const details = parseUser({ name: process.argv[2] || 'admin', password, isAdmin: true });
  const db = openDatabase(readConfig().dbFile);
  const user = listUsers(db).find(({ name }) => name.toLowerCase() === details.name.toLowerCase());
  if (user) await setPassword(db, user.id, details.password);
  else await addUser(db, details);
  db.close();
  console.log(user ? `Changed the password of ${user.name}` : `Added the admin ${details.name}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
