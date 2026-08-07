'use strict';

const { hasUsers, getSessionUser } = require('./accounts');
const { THIS_COMPUTER } = require('./config');
const { HttpError } = require('./validate');

const COOKIE = 'workbench_session';

function readCookie(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=');
  }
  return null;
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' };
}

function setSecurityHeaders(req, res, next) {
  const frames = process.env.SPACE_ID ? 'https://huggingface.co' : "'none'";
  res.set({
    'Content-Security-Policy': `default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors ${frames}`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  next();
}

function blockOtherSites(req, res, next) {
  const from = req.get('Sec-Fetch-Site');
  const isSafe = ['GET', 'HEAD'].includes(req.method) || !from || ['same-origin', 'none'].includes(from);
  if (!isSafe) throw new HttpError(403, 'This request came from another website');
  next();
}

function findUser(db, { isLocal }) {
  return (req, res, next) => {
    req.signInRequired = !isLocal || hasUsers(db);
    req.sessionToken = readCookie(req);
    if (req.signInRequired) {
      req.user = req.sessionToken ? getSessionUser(db, req.sessionToken) : null;
      return next();
    }
    // Without accounts, only accept a browser on this computer. A forwarded request
    // means a web server or tunnel is passing on visitors from somewhere else.
    const hostname = (req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
    const isForwarded = req.headers['x-forwarded-for'] || req.headers.forwarded;
    if (!THIS_COMPUTER.includes(hostname) || isForwarded) {
      throw new HttpError(403, 'Add an account before opening this app from another address');
    }
    req.user = { id: null, name: null, isAdmin: true };
    return next();
  };
}

function requireUser(req, res, next) {
  if (!req.user) throw new HttpError(401, 'Sign in first');
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) throw new HttpError(403, 'Only an admin can do this');
  next();
}

// Slows down password guessing. A try is counted before the password is checked, so
// sending many at the same time does not help. A right password takes it back.
function createSignInLimit({ perName = 10, perAddress = 50, minutes = 15 } = {}) {
  let tries = new Map();
  let startedAt = Date.now();

  function keysFor(req, name) {
    return [[`${req.ip} ${String(name).toLowerCase()}`, perName], [req.ip, perAddress]];
  }
  function count(req, name, change) {
    for (const [key] of keysFor(req, name)) tries.set(key, Math.max(0, (tries.get(key) || 0) + change));
  }
  return {
    addTry(req, name) {
      if (Date.now() - startedAt > minutes * 60 * 1000) {
        tries = new Map();
        startedAt = Date.now();
      }
      if (keysFor(req, name).some(([key, limit]) => (tries.get(key) || 0) >= limit)) {
        throw new HttpError(429, `Too many wrong passwords. Try again in ${minutes} minutes.`);
      }
      count(req, name, 1);
    },
    takeBack(req, name) {
      count(req, name, -1);
    },
  };
}

module.exports = {
  COOKIE, cookieOptions, setSecurityHeaders, blockOtherSites, findUser, requireUser, requireAdmin, createSignInLimit,
};
