import crypto from 'node:crypto';
import { db, save } from './db.js';
import { HttpError } from './httpError.js';

const SESSION_DAYS = 7;
const SCRYPT_KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  db.sessions = db.sessions.filter((s) => s.expires_at > Date.now());
  db.sessions.push({ token, user_id: userId, expires_at: expiresAt });
  save();
  return { token, maxAgeSeconds: SESSION_DAYS * 24 * 60 * 60 };
}

export function destroySession(token) {
  if (!token) return;
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.token !== token);
  if (db.sessions.length !== before) save();
}

function parseCookies(header) {
  const cookies = {};
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (name) cookies[name] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return cookies;
}

// Attaches req.cookies and req.user when the session cookie is valid.
export function attachUser(req) {
  req.cookies = parseCookies(req.headers.cookie);
  const token = req.cookies.session;
  if (token) {
    const session = db.sessions.find((s) => s.token === token);
    const user = session ? db.users.find((u) => u.id === session.user_id) : null;
    if (session && user && session.expires_at > Date.now()) {
      req.user = user;
    } else if (session) {
      destroySession(token);
    }
  }
}

// Route guards, passed as handlers before the route's own handler.
export function requireUser({ req }) {
  if (!req.user) throw new HttpError(401, 'Please sign in.');
}

export function requireOwner(ctx) {
  requireUser(ctx);
  if (ctx.req.user.role !== 'owner') throw new HttpError(403, 'Only the owner can do that.');
}

export function requireUploader(ctx) {
  requireUser(ctx);
  const { user } = ctx.req;
  if (user.role !== 'owner' && !user.can_upload) {
    throw new HttpError(403, 'You do not have upload permission. Ask the owner to grant it.');
  }
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    canUpload: user.role === 'owner' || !!user.can_upload,
  };
}
