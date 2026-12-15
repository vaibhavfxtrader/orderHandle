import fs from 'node:fs';
import path from 'node:path';
import { STAGE_COUNT } from './stages.js';
import { hashPassword } from './auth.js';

// A tiny JSON-file store. A shop's dataset is small (hundreds of orders), so the
// whole document is rewritten atomically on each change. Node 18 has no built-in
// SQLite, and this keeps the app free of npm dependencies.
// Set DATA_DIR to put the file on a mounted disk (e.g. a Render disk).
export const dbPath =
  process.env.DB_PATH ??
  path.join(process.env.DATA_DIR ?? process.cwd(), 'data.json');

const emptyDb = { users: [], sessions: [], orders: [], nextIds: { users: 1, orders: 1 } };

function load() {
  try {
    const raw = fs.readFileSync(dbPath, 'utf8');
    return { ...structuredClone(emptyDb), ...JSON.parse(raw) };
  } catch (err) {
    if (err.code === 'ENOENT') return structuredClone(emptyDb);
    throw new Error(`Could not read ${dbPath}: ${err.message}`);
  }
}

// Read once at startup. Run `npm run seed` before `npm start` on first use.
export const db = load();

// Raw cutting was inserted as stage 2. Files written before that used the old
// five-step numbering, so shift those orders once and record the new layout.
if ((db.stageLayout ?? 5) !== STAGE_COUNT) {
  db.orders = db.orders.map((order) =>
    order.stage <= 1
      ? order
      : {
          ...order,
          stage: Math.min(order.stage + 1, STAGE_COUNT),
          events: order.events.map((ev) => ({
            ...ev,
            stage: ev.stage === 1 ? 1 : Math.min(ev.stage + 1, STAGE_COUNT),
          })),
        }
  );
  db.stageLayout = STAGE_COUNT;
}

// Staff accounts created before owner approval existed were already allowed to
// use the site, so treat them as approved once. New staff start unapproved.
if (!db.approvalLayout) {
  db.users = db.users.map((u) => (u.role === 'staff' ? { approved: true, ...u } : u));
  db.approvalLayout = 1;
}

export function save() {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const tmp = `${dbPath}.tmp`;
  const data = JSON.stringify(db, null, 2);
  fs.writeFileSync(tmp, data);
  // Windows (and OneDrive sync) can briefly lock the target file, making rename
  // fail with EPERM/EBUSY. Retry a few times, then fall back to writing in place.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmp, dbPath);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      const until = Date.now() + 40 * (attempt + 1);
      while (Date.now() < until); // short spin: save is called synchronously
    }
  }
  fs.writeFileSync(dbPath, data);
  fs.rmSync(tmp, { force: true });
}

export function nextId(collection) {
  const id = db.nextIds[collection] ?? 1;
  db.nextIds[collection] = id + 1;
  return id;
}

export function nextOrderNo() {
  const n = (db.nextIds.orders ?? 1) - 1;
  return `ORD-${String(Math.max(n, 1)).padStart(4, '0')}`;
}

export function nowIso() {
  return new Date().toISOString();
}

// The owner signs in with their email. These defaults are the live owner
// account; OWNER_USER / OWNER_PASS can still override them on a host.
export const OWNER_EMAIL = (process.env.OWNER_USER ?? 'vaibhavaiwebsite@gmail.com').trim();
export const OWNER_DEFAULT_PASS = process.env.OWNER_PASS ?? 'admin123@Ji';

// Creates the owner account from the owner email/password when the database has
// no owner yet. Safe to call on every boot: it does nothing once one exists.
export function ensureOwner() {
  if (db.users.some((u) => u.role === 'owner')) return false;
  const username = OWNER_EMAIL;
  const password = OWNER_DEFAULT_PASS;
  if (password.length < 6) return false;
  db.users.push({
    id: nextId('users'),
    username,
    password_hash: hashPassword(password),
    role: 'owner',
    can_mark: true,
    can_upload: true,
    created_at: nowIso(),
  });
  save();
  console.log(`Owner account created: ${username}`);
  return true;
}
