import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, save, nextId, nextOrderNo, nowIso } from './db.js';
import { STAGE_COUNT } from './stages.js';
import { HttpError } from './httpError.js';
import {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  attachUser,
  requireUser,
  requireOwner,
  requireUploader,
  requireMarker,
  requireEditor,
  publicUser,
} from './auth.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_BODY = 256 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// ---------- real-time broadcast (Server-Sent Events) ----------
// Connected browsers share one order list. When one browser mutates data,
// every other connected browser is pushed an update so all screens stay in sync.
const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- orders ----------

const usernameOf = (id) => db.users.find((u) => u.id === id)?.username ?? 'unknown';

function toOrder(o) {
  const lineSize = (l) => l.size ?? o.size ?? '';
  return {
    id: o.id,
    orderNo: o.order_no,
    customer: o.customer,
    color: o.color,
    size: o.size,
    sizes: [...new Set(o.lines.map(lineSize).filter(Boolean))],
    notes: o.notes,
    urgent: !!o.urgent,
    stage: o.stage,
    totalPcs: o.lines.reduce((sum, l) => sum + l.pcs, 0),
    createdBy: usernameOf(o.created_by),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    lines: o.lines.map((l) => ({
      shape: l.shape,
      size: lineSize(l),
      pcs: l.pcs,
      fancy: l.fancy ?? null,
    })),
    events: o.events.map((e) => ({
      stage: e.stage,
      at: e.created_at,
      by: usernameOf(e.user_id),
      pcs: Number.isInteger(e.pcs) ? e.pcs : null,
      worker: e.worker ?? usernameOf(e.user_id),
    })),
  };
}

function loadOrders({ q, stage } = {}) {
  const needle = q ? q.toLowerCase() : '';
  return db.orders
    .filter((o) => {
      if (stage === 'urgent' && !o.urgent) return false;
      if (stage === 'open' && o.stage >= STAGE_COUNT) return false;
      if (Number.isInteger(stage) && o.stage !== stage) return false;
      if (!needle) return true;
      return [o.order_no, o.customer, o.color, o.size, ...o.lines.map((l) => `${l.shape} ${l.size ?? ''}`)]
        .some((field) => String(field).toLowerCase().includes(needle));
    })
    // Urgent orders float to the top, then newest first.
    .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || b.id - a.id)
    .map(toOrder);
}

function getOrder(id) {
  const order = db.orders.find((o) => o.id === id);
  return order ? toOrder(order) : null;
}

function readFancy(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const strokes = Array.isArray(raw.strokes) ? raw.strokes : [];
  const clean = strokes
    .filter((s) => Array.isArray(s))
    .map((s) =>
      s
        .filter((p) => Array.isArray(p) && p.length === 2)
        .map(([x, y]) => [Math.round(Number(x)), Math.round(Number(y))])
        .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= 300 && y <= 300)
    )
    .filter((s) => s.length >= 2);
  if (clean.length === 0) return null;
  // Keep the payload small: a fair sketch is a few hundred points.
  const points = clean.reduce((n, s) => n + s.length, 0);
  if (points > 3000) throw new HttpError(400, 'That drawing has too many points; try a simpler sketch.');
  return { size: String(raw.size ?? '').trim().slice(0, 40), strokes: clean };
}

function readOrderInput(body) {
  const color = String(body?.color ?? '').trim();
  const orderSize = String(body?.size ?? '').trim();
  const customer = String(body?.customer ?? '').trim().slice(0, 120);
  const notes = String(body?.notes ?? '').trim().slice(0, 1000);
  const rawLines = Array.isArray(body?.lines) ? body.lines : [];
  const lines = rawLines
    .map((l) => ({
      shape: String(l?.shape ?? '').trim().slice(0, 40),
      // Each line carries its own size, so one order can hold several sizes.
      size: String(l?.size ?? orderSize).trim().slice(0, 40),
      pcs: Number(l?.pcs),
      fancy: readFancy(l?.fancy),
    }))
    .filter((l) => l.shape || l.size || l.pcs);

  if (!color) throw new HttpError(400, 'Stone color is required.');
  if (lines.length === 0) throw new HttpError(400, 'Add at least one shape with its size and piece count.');
  for (const l of lines) {
    if (!l.shape) throw new HttpError(400, 'Every line needs a shape.');
    if (!l.size) throw new HttpError(400, `Size is required for "${l.shape}".`);
    if (!Number.isInteger(l.pcs) || l.pcs < 1) {
      throw new HttpError(400, `Piece count for "${l.shape}" must be a whole number of 1 or more.`);
    }
  }
  // `size` keeps the first line's size for older clients that expect one.
  return {
    color: color.slice(0, 60),
    size: lines[0].size,
    customer,
    notes,
    urgent: body?.urgent === true,
    lines,
  };
}

// ---------- route handlers ----------

const routes = [];
function route(method, pattern, ...handlers) {
  const keys = [];
  const source = pattern
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      keys.push(seg.slice(1));
      return '([^/]+)';
    })
    .join('/');
  routes.push({ method, regex: new RegExp(`^${source}$`), keys, handlers });
}

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  attachUser(req);

  if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
    return serveStatic(url.pathname, res);
  }

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.regex.exec(url.pathname);
    if (!match) continue;
    const params = Object.fromEntries(r.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));
    const ctx = { req, res, url, params, body: req.method === 'GET' ? {} : await readJsonBody(req) };
    for (const handler of r.handlers) await handler(ctx);
    return;
  }
  sendJson(res, 404, { error: 'Not found.' });
}

function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = path.join(publicDir, rel);
  // Refuse anything that escapes public/ (e.g. /../data.db).
  if (!filePath.startsWith(publicDir + path.sep)) return sendJson(res, 404, { error: 'Not found.' });
  fs.readFile(filePath, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found.' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

// auth
route('POST', '/api/login', async ({ req, res, body }) => {
  const username = String(body?.username ?? '').trim();
  const password = String(body?.password ?? '');
  const user = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) {
    return sendJson(res, 401, { error: 'Wrong email or password.' });
  }
  const { token, maxAgeSeconds } = await createSession(user.id);
  broadcast('session-changed', { userId: user.id, action: 'login' });
  sendJson(res, 200, { user: publicUser(user) }, {
    'Set-Cookie': `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`,
  });
});

route('POST', '/api/logout', async ({ req, res }) => {
  await destroySession(req.cookies?.session);
  broadcast('session-changed', { userId: req.user?.id, action: 'logout' });
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
});

route('GET', '/api/me', ({ req, res }) => {
  sendJson(res, 200, { user: req.user ? publicUser(req.user) : null, stageCount: STAGE_COUNT });
});

// SSE stream: authenticated clients stay connected and receive push updates
// whenever any browser mutates orders or staff permissions.
route('GET', '/api/events', requireUser, ({ res }) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  sseClients.add(res);
  const timer = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(timer);
      sseClients.delete(res);
    }
  }, 30000);
  const cleanup = () => {
    clearInterval(timer);
    sseClients.delete(res);
  };
  res.on('close', cleanup);
  res.on('error', cleanup);
});

// staff (owner only)
route('GET', '/api/users', requireOwner, ({ res }) => {
  const rows = [...db.users].sort(
    (a, b) => (a.role === b.role ? a.username.localeCompare(b.username) : a.role === 'owner' ? -1 : 1)
  );
  sendJson(res, 200, { users: rows.map(publicUser) });
});

route('POST', '/api/users', requireOwner, async ({ res, body }) => {
  const username = String(body?.username ?? '').trim();
  const password = String(body?.password ?? '');
  if (username.length < 2) throw new HttpError(400, 'Email must be at least 2 characters.');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new HttpError(409, 'That email is already registered.');
  }
  // The owner creates and approves the login in one step. New staff start
  // view-only; the owner grants each permission.
  db.users.push({
    id: nextId('users'),
    username,
    password_hash: hashPassword(password),
    role: 'staff',
    approved: true,
    can_mark: !!body?.canMark,
    can_upload: !!(body?.canCreate ?? body?.canUpload),
    created_at: nowIso(),
  });
  await save();
  broadcast('users-changed', null);
  sendJson(res, 201, { ok: true });
});

// The owner approves staff and grants create and mark permissions independently.
route('PATCH', '/api/users/:id', requireOwner, async ({ res, params, body }) => {
  const id = Number(params.id);
  const target = db.users.find((u) => u.id === id);
  if (!target) throw new HttpError(404, 'User not found.');
  if (target.role === 'owner') throw new HttpError(400, 'The owner already has every permission.');

  const updates = [];
  if (body?.approved !== undefined) updates.push(['approved', !!body.approved]);
  if (body?.canMark !== undefined) updates.push(['can_mark', !!body.canMark]);
  if (body?.canCreate !== undefined) updates.push(['can_upload', !!body.canCreate]);
  else if (body?.canUpload !== undefined) updates.push(['can_upload', !!body.canUpload]);
  if (updates.length === 0) throw new HttpError(400, 'Nothing to update.');

  for (const [column, value] of updates) target[column] = value;
  await save();
  broadcast('users-changed', null);
  sendJson(res, 200, { user: publicUser(target) });
});

route('DELETE', '/api/users/:id', requireOwner, async ({ res, params }) => {
  const id = Number(params.id);
  const target = db.users.find((u) => u.id === id);
  if (!target) throw new HttpError(404, 'User not found.');
  if (target.role === 'owner') throw new HttpError(400, 'The owner cannot be removed.');
  // Removing a staff member must not drop the history of what they did.
  const hasWork = db.orders.some(
    (o) => o.created_by === id || o.events.some((e) => e.user_id === id)
  );
  if (hasWork) {
    target.can_upload = false;
    target.removed = true;
    await save();
    broadcast('users-changed', null);
    return sendJson(res, 200, { ok: true, archived: true });
  }
  db.users = db.users.filter((u) => u.id !== id);
  db.sessions = db.sessions.filter((s) => s.user_id !== id);
  await save();
  broadcast('users-changed', null);
  sendJson(res, 200, { ok: true });
});

// orders
route('GET', '/api/orders', requireUser, ({ res, url }) => {
  const q = (url.searchParams.get('q') ?? '').trim();
  let stage;
  const rawStage = url.searchParams.get('stage');
  if (rawStage === 'open') stage = 'open';
  else if (rawStage === 'urgent') stage = 'urgent';
  else if (rawStage !== null && rawStage !== '') {
    const n = Number(rawStage);
    if (Number.isInteger(n) && n >= 0 && n <= STAGE_COUNT) stage = n;
  }
  sendJson(res, 200, { orders: loadOrders({ q, stage }) });
});

route('POST', '/api/orders', requireUploader, async ({ res, req, body }) => {
  const value = readOrderInput(body);
  const id = nextId('orders');
  const now = nowIso();
  db.orders.push({
    id,
    order_no: nextOrderNo(),
    customer: value.customer,
    color: value.color,
    size: value.size,
    notes: value.notes,
    urgent: value.urgent,
    stage: 1,
    created_by: req.user.id,
    created_at: now,
    updated_at: now,
    lines: value.lines,
    events: [{ stage: 1, user_id: req.user.id, created_at: now }],
  });
  await save();
  broadcast('order-created', getOrder(id));
  sendJson(res, 201, { order: getOrder(id) });
});

// Tick the next stage: stages complete one at a time, in order.
route('POST', '/api/orders/:id/advance', requireMarker, async ({ res, params, req, body }) => {
  const id = Number(params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) throw new HttpError(404, 'Order not found.');
  if (order.stage >= STAGE_COUNT) throw new HttpError(400, 'All stages are already complete.');
  // Pieces that came out of this stage. Required: it is how waste is spotted.
  const pcs = Number(body?.pcs);
  const worker = String(body?.worker ?? '').trim().slice(0, 80);
  if (!Number.isInteger(pcs) || pcs < 0) {
    throw new HttpError(400, 'Enter how many pcs came out of this stage.');
  }
  if (!worker) throw new HttpError(400, 'Enter the worker name for this stage.');
  const now = nowIso();
  order.stage += 1;
  order.updated_at = now;
  order.events.push({ stage: order.stage, user_id: req.user.id, created_at: now, pcs, worker });
  await save();
  broadcast('order-updated', getOrder(id));
  sendJson(res, 200, { order: getOrder(id) });
});

// Untick the last completed stage (a correction; owner only).
route('POST', '/api/orders/:id/revert', requireEditor, async ({ res, params }) => {
  const id = Number(params.id);
  const order = db.orders.find((o) => o.id === id);
  if (!order) throw new HttpError(404, 'Order not found.');
  if (order.stage <= 1) throw new HttpError(400, 'The first stage cannot be unticked; the order exists.');
  const removed = order.stage;
  order.stage -= 1;
  order.updated_at = nowIso();
  const lastIndex = order.events.map((e) => e.stage).lastIndexOf(removed);
  if (lastIndex >= 0) order.events.splice(lastIndex, 1);
  await save();
  broadcast('order-updated', getOrder(id));
  sendJson(res, 200, { order: getOrder(id) });
});

route('DELETE', '/api/orders/:id', requireOwner, async ({ res, params }) => {
  const id = Number(params.id);
  const before = db.orders.length;
  db.orders = db.orders.filter((o) => o.id !== id);
  if (db.orders.length === before) throw new HttpError(404, 'Order not found.');
  await save();
  broadcast('order-deleted', { id });
  sendJson(res, 200, { ok: true });
});

// ---------- server ----------

export function createApp() {
  return createServer(async (req, res) => {
    try {
      await handleRequest(req, res);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong on the server.' });
    }
  });
}
