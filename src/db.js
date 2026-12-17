import fs from 'node:fs';
import path from 'node:path';
import { STAGE_COUNT } from './stages.js';
import { hashPassword } from './auth.js';

// A tiny JSON-file store (used when Supabase is not configured). On a host the
// data can live on a mounted disk via DATA_DIR. When SUPABASE_URL +
// SUPABASE_SERVICE_ROLE_KEY are set, the same document is stored in Supabase
// (Postgres) so every device on any host shares one live dataset.
export const dbPath =
  process.env.DB_PATH ??
  path.join(process.env.DATA_DIR ?? process.cwd(), 'data.json');

const emptyDb = { users: [], sessions: [], orders: [], nextIds: { users: 1, orders: 1 } };

function loadLocal() {
  try {
    const raw = fs.readFileSync(dbPath, 'utf8');
    return { ...structuredClone(emptyDb), ...JSON.parse(raw) };
  } catch (err) {
    if (err.code === 'ENOENT') return structuredClone(emptyDb);
    throw new Error(`Could not read ${dbPath}: ${err.message}`);
  }
}

// Read once at startup for the local backend. (With Supabase, init() replaces
// the contents from the database before the server starts serving.)
export const db = loadLocal();

// Supabase client (created lazily in init() only when credentials are present).
let supabase = null;

function applyMigrations(store) {
  // Raw cutting was inserted as stage 2. Files written before that used the old
  // five-step numbering, so shift those orders once and record the new layout.
  if ((store.stageLayout ?? 5) !== STAGE_COUNT) {
    store.orders = store.orders.map((order) =>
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
    store.stageLayout = STAGE_COUNT;
  }
  // Staff accounts created before owner approval existed were already allowed to
  // use the site, so treat them as approved once. New staff start unapproved.
  if (!store.approvalLayout) {
    store.users = store.users.map((u) => (u.role === 'staff' ? { approved: true, ...u } : u));
    store.approvalLayout = 1;
  }
}

applyMigrations(db);

export function save() {
  if (supabase) return saveSupabase();
  writeLocal();
}

// Local backend: rewrite the whole document atomically on each change (as before).
function writeLocal() {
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

function maxId(rows) {
  return rows.reduce((m, r) => Math.max(m, r.id ?? 0), 0);
}

async function loadFromSupabase() {
  const [users, orders, sessions, meta] = await Promise.all([
    supabase.from('users').select('*'),
    supabase.from('orders').select('*'),
    supabase.from('sessions').select('*'),
    supabase.from('meta').select('key, value'),
  ]);
  if (users.error) throw new Error(`Supabase users: ${users.error.message}`);
  if (orders.error) throw new Error(`Supabase orders: ${orders.error.message}`);
  if (sessions.error) throw new Error(`Supabase sessions: ${sessions.error.message}`);
  if (meta.error) throw new Error(`Supabase meta: ${meta.error.message}`);

  const metaMap = Object.fromEntries((meta.data ?? []).map((r) => [r.key, r.value]));
  db.users = (users.data ?? []).map((u) => ({
    id: u.id,
    username: u.username,
    password_hash: u.password_hash,
    role: u.role,
    can_mark: !!u.can_mark,
    can_upload: !!u.can_upload,
    approved: u.approved ?? true,
    created_at: u.created_at,
    ...(u.removed ? { removed: true } : {}),
  }));
  db.orders = (orders.data ?? []).map((o) => ({
    id: o.id,
    order_no: o.order_no,
    customer: o.customer ?? '',
    color: o.color,
    size: o.size ?? '',
    notes: o.notes ?? '',
    urgent: !!o.urgent,
    stage: o.stage,
    created_by: o.created_by,
    created_at: o.created_at,
    updated_at: o.updated_at,
    lines: o.lines ?? [],
    events: o.events ?? [],
  }));
  db.sessions = (sessions.data ?? []).map((s) => ({
    token: s.token,
    user_id: s.user_id,
    expires_at: Number(s.expires_at),
  }));
  db.stageLayout = metaMap.stageLayout ?? STAGE_COUNT;
  db.approvalLayout = metaMap.approvalLayout ?? 1;
  db.nextIds = { users: maxId(db.users) + 1, orders: maxId(db.orders) + 1, events: 1 };
}

async function persistSupabase() {
  await supabase.from('meta').upsert(
    [
      { key: 'stageLayout', value: db.stageLayout ?? STAGE_COUNT },
      { key: 'approvalLayout', value: db.approvalLayout ?? 1 },
    ],
    { onConflict: 'key' }
  );

  const userRows = db.users.map((u) => ({
    id: u.id,
    username: u.username,
    password_hash: u.password_hash,
    role: u.role,
    can_mark: !!u.can_mark,
    can_upload: !!u.can_upload,
    approved: u.approved !== false,
    created_at: u.created_at,
    removed: !!u.removed,
  }));
  if (userRows.length) {
    const { error } = await supabase.from('users').upsert(userRows, { onConflict: 'id' });
    if (error) throw new Error(`Supabase users: ${error.message}`);
  }
  const userIds = new Set(db.users.map((u) => u.id));
  const { data: existingUsers } = await supabase.from('users').select('id');
  const staleUsers = (existingUsers ?? []).filter((u) => !userIds.has(u.id)).map((u) => u.id);
  if (staleUsers.length) {
    const { error } = await supabase.from('users').delete().in('id', staleUsers);
    if (error) throw new Error(`Supabase users delete: ${error.message}`);
  }

  const orderRows = db.orders.map((o) => ({
    id: o.id,
    order_no: o.order_no,
    customer: o.customer,
    color: o.color,
    size: o.size,
    notes: o.notes,
    urgent: !!o.urgent,
    stage: o.stage,
    created_by: o.created_by,
    created_at: o.created_at,
    updated_at: o.updated_at,
    lines: o.lines,
    events: o.events,
  }));
  if (orderRows.length) {
    const { error } = await supabase.from('orders').upsert(orderRows, { onConflict: 'id' });
    if (error) throw new Error(`Supabase orders: ${error.message}`);
  }
  const orderIds = new Set(db.orders.map((o) => o.id));
  const { data: existingOrders } = await supabase.from('orders').select('id');
  const staleOrders = (existingOrders ?? []).filter((o) => !orderIds.has(o.id)).map((o) => o.id);
  if (staleOrders.length) {
    const { error } = await supabase.from('orders').delete().in('id', staleOrders);
    if (error) throw new Error(`Supabase orders delete: ${error.message}`);
  }

  const sessionRows = db.sessions.map((s) => ({
    token: s.token,
    user_id: s.user_id,
    expires_at: s.expires_at,
  }));
  if (sessionRows.length) {
    const { error } = await supabase.from('sessions').upsert(sessionRows, { onConflict: 'token' });
    if (error) throw new Error(`Supabase sessions: ${error.message}`);
  }
  const tokens = new Set(db.sessions.map((s) => s.token));
  const { data: existingSessions } = await supabase.from('sessions').select('token');
  const staleSessions = (existingSessions ?? []).filter((s) => !tokens.has(s.token)).map((s) => s.token);
  if (staleSessions.length) {
    const { error } = await supabase.from('sessions').delete().in('token', staleSessions);
    if (error) throw new Error(`Supabase sessions delete: ${error.message}`);
  }
}

async function saveSupabase() {
  await persistSupabase();
}

// Load the dataset from Supabase when credentials are present. Returns true if
// Supabase is in use. Safe to call before the server starts serving.
export async function init() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  const { createClient } = await import('@supabase/supabase-js');
  supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  await loadFromSupabase();
  applyMigrations(db);
  await save(); // persist any migration/meta so the cloud copy matches memory
  return true;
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
export async function ensureOwner() {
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
  await save();
  console.log(`Owner account created: ${username}`);
  return true;
}
