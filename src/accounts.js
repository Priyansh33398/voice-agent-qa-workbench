'use strict';

const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 2 ** 14, r: 8, p: 5 };
const SESSION_DAYS = 7;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32, SCRYPT);
  return `${salt.toString('base64')}.${hash.toString('base64')}`;
}

async function isRightPassword(password, saved) {
  const [salt, hash] = saved.split('.').map((part) => Buffer.from(part, 'base64'));
  return timingSafeEqual(await scryptAsync(password, salt, 32, SCRYPT), hash);
}

function formatUser(row) {
  return { id: row.id, name: row.name, isAdmin: row.is_admin === 1, createdAt: row.created_at };
}

function hasUsers(db) {
  return Boolean(db.prepare('SELECT 1 FROM users LIMIT 1').get());
}

function listUsers(db) {
  return db.prepare('SELECT * FROM users ORDER BY name').all().map(formatUser);
}

function getUser(db, id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return row ? formatUser(row) : null;
}

async function addUser(db, { name, password, isAdmin }) {
  const row = db.prepare(`
    INSERT INTO users (name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (name) DO NOTHING
    RETURNING *
  `).get(name, await hashPassword(password), Number(isAdmin), new Date().toISOString());
  return row ? formatUser(row) : null;
}

function countAdmins(db) {
  return db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_admin = 1').get().count;
}

function deleteUser(db, id) {
  return db.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
}

// A new password signs that person out everywhere.
async function setPassword(db, userId, password) {
  const hash = await hashPassword(password);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  })();
}

// A wrong name takes as long as a wrong password, so nobody can find out which
// names exist by timing the answer.
const unusedHash = hashPassword(randomBytes(16).toString('hex'));

async function checkSignIn(db, name, password) {
  const row = db.prepare('SELECT * FROM users WHERE name = ?').get(name);
  const isRight = await isRightPassword(password, row ? row.password_hash : await unusedHash);
  return row && isRight ? formatUser(row) : null;
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function startSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(hashToken(token), userId, expiresAt.toISOString());
  return { token, expiresAt };
}

function getSessionUser(db, token) {
  const row = db.prepare(`
    SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(hashToken(token), new Date().toISOString());
  return row ? formatUser(row) : null;
}

function endSession(db, token) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

module.exports = {
  hasUsers, listUsers, getUser, addUser, countAdmins, deleteUser, setPassword, checkSignIn,
  startSession, getSessionUser, endSession,
};
