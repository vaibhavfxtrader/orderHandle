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
  if (!isApproved(req.user)) {
    throw new HttpError(403, 'Your account is waiting for the owner to approve it.');
  }
}

export function requireOwner(ctx) {
  requireUser(ctx);
  if (ctx.req.user.role !== 'owner') throw new HttpError(403, 'Only the owner can do that.');
}

// Staff start with view only. The owner grants each of these separately.
export function canMark(user) {
  return user.role === 'owner' || !!user.can_mark;
}
// Edit means unticking the last stage, so only the owner can take back a tick.
export function canEdit(user) {
  return user.role === 'owner';
}
export function canCreate(user) {
  return user.role === 'owner' || !!user.can_upload;
}

export function requireMarker(ctx) {
  requireUser(ctx);
  if (!canMark(ctx.req.user)) {
    throw new HttpError(403, 'You only have view permission. Ask the owner to allow marking stages.');
  }
}

export function requireEditor(ctx) {
  requireUser(ctx);
  if (!canEdit(ctx.req.user)) {
    throw new HttpError(403, 'You cannot edit orders. Only the owner can untick a stage.');
  }
}

export function requireUploader(ctx) {
  requireUser(ctx);
  if (!canCreate(ctx.req.user)) {
    throw new HttpError(403, 'You do not have upload permission. Ask the owner to grant it.');
  }
}

// Staff must be approved by the owner before they can use the site at all.
export function isApproved(user) {
  return user.role === 'owner' || user.approved !== false;
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    approved: isApproved(user),
    // One simple mode for the owner to choose in the staff table.
    mode: user.role === 'owner' ? 'edit' : canMark(user) || canCreate(user) ? 'edit' : 'view',
    canMark: canMark(user),
    canEdit: canEdit(user),
    canCreate: canCreate(user),
    // Older name kept so existing clients keep working.
    canUpload: canCreate(user),
  };
}
