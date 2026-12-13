import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dbFile = path.join(os.tmpdir(), `orderhandle-test-${process.pid}.json`);
for (const suffix of ['', '.tmp']) fs.rmSync(dbFile + suffix, { force: true });
process.env.DB_PATH = dbFile;

let server;
let base;
let ownerCookie;
let staffCookie;

async function call(method, url, { cookie, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') };
}

// Setup runs at module load rather than in a before() hook: Node 18.13's test
// runner silently skips file-level hooks.
const { createApp } = await import('../src/app.js');
const { db, save, nextId, nowIso } = await import('../src/db.js');
const { hashPassword } = await import('../src/auth.js');

db.users.push({
  id: nextId('users'),
  username: 'boss',
  password_hash: hashPassword('owner-pass'),
  role: 'owner',
  can_upload: true,
  created_at: nowIso(),
});
save();

server = createApp();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
base = `http://127.0.0.1:${server.address().port}`;

{
  const login = await call('POST', '/api/login', { body: { username: 'boss', password: 'owner-pass' } });
  assert.equal(login.status, 200);
  ownerCookie = login.setCookie.split(';')[0];
}


test('default staff cannot upload; owner can grant permission', async () => {
  const created = await call('POST', '/api/users', {
    cookie: ownerCookie,
    body: { username: 'cut1', password: 'staff-pass', canUpload: false },
  });
  assert.equal(created.status, 201);

  const staffLogin = await call('POST', '/api/login', { body: { username: 'cut1', password: 'staff-pass' } });
  assert.equal(staffLogin.status, 200);
  staffCookie = staffLogin.setCookie.split(';')[0];

  const denied = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: { color: 'Blue', size: '8x6', lines: [{ shape: 'Oval', pcs: 3 }] },
  });
  assert.equal(denied.status, 403);

  const { data: users } = await call('GET', '/api/users', { cookie: ownerCookie });
  const staff = users.users.find((u) => u.username === 'cut1');
  const granted = await call('PATCH', `/api/users/${staff.id}`, { cookie: ownerCookie, body: { canUpload: true } });
  assert.equal(granted.status, 200);
  assert.equal(granted.data.user.canUpload, true);

  const { data: me } = await call('GET', '/api/me', { cookie: staffCookie });
  assert.equal(me.user.canUpload, true);
});

test('only the owner can manage staff', async () => {
  const asStaff = await call('GET', '/api/users', { cookie: staffCookie });
  assert.equal(asStaff.status, 403);
  const anon = await call('GET', '/api/users');
  assert.equal(anon.status, 401);
});

test('order requires color, size and at least one shape line', async () => {
  const noColor = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { size: '8x6', lines: [{ shape: 'Oval', pcs: 3 }] },
  });
  assert.equal(noColor.status, 400);
  assert.match(noColor.data.error, /color/i);

  const noLines = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', size: '8x6', lines: [] },
  });
  assert.equal(noLines.status, 400);

  const badPcs = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', size: '8x6', lines: [{ shape: 'Oval', pcs: 0 }] },
  });
  assert.equal(badPcs.status, 400);
});

test('stages tick one at a time, in order, up to stone ready', async () => {
  const created = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: {
      color: 'Blue',
      size: '8x6 mm',
      customer: 'Ravi',
      lines: [{ shape: 'Oval', pcs: 12 }, { shape: 'Round', pcs: 8 }],
    },
  });
  assert.equal(created.status, 201);
  const order = created.data.order;
  assert.equal(order.stage, 1);
  assert.match(order.orderNo, /^ORD-\d{4}$/);
  assert.equal(order.totalPcs, 20);
  assert.deepEqual(order.lines, [{ shape: 'Oval', pcs: 12 }, { shape: 'Round', pcs: 8 }]);

  for (let expected = 2; expected <= 5; expected++) {
    const ticked = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie });
    assert.equal(ticked.status, 200);
    assert.equal(ticked.data.order.stage, expected);
    assert.deepEqual(
      ticked.data.order.events.map((e) => e.stage),
      Array.from({ length: expected }, (_, i) => i + 1)
    );
  }

  const overflow = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie });
  assert.equal(overflow.status, 400);

  // Staff cannot untick; the owner can.
  const staffRevert = await call('POST', `/api/orders/${order.id}/revert`, { cookie: staffCookie });
  assert.equal(staffRevert.status, 403);
  const ownerRevert = await call('POST', `/api/orders/${order.id}/revert`, { cookie: ownerCookie });
  assert.equal(ownerRevert.status, 200);
  assert.equal(ownerRevert.data.order.stage, 4);
  assert.equal(ownerRevert.data.order.events.length, 4);
});

test('search and stage filter', async () => {
  const created = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Green', size: '10x8 mm', lines: [{ shape: 'Pear', pcs: 4 }] },
  });
  assert.equal(created.status, 201);

  const byShape = await call('GET', '/api/orders?q=pear', { cookie: ownerCookie });
  assert.deepEqual(byShape.data.orders.map((o) => o.id), [created.data.order.id]);

  const byColor = await call('GET', '/api/orders?q=green', { cookie: ownerCookie });
  assert.deepEqual(byColor.data.orders.map((o) => o.id), [created.data.order.id]);

  const none = await call('GET', '/api/orders?q=zzzz-no-match', { cookie: ownerCookie });
  assert.equal(none.data.orders.length, 0);

  const open = await call('GET', '/api/orders?stage=open', { cookie: ownerCookie });
  assert.ok(open.data.orders.every((o) => o.stage < 5));

  const stage1 = await call('GET', '/api/orders?stage=1', { cookie: ownerCookie });
  assert.ok(stage1.data.orders.some((o) => o.id === created.data.order.id));
  assert.ok(stage1.data.orders.every((o) => o.stage === 1));

  const done = await call('GET', '/api/orders?stage=5', { cookie: ownerCookie });
  assert.ok(done.data.orders.every((o) => o.stage === 5));
});

test('data survives a restart (written to disk)', async () => {
  const raw = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  assert.ok(raw.orders.length >= 1);
  assert.ok(raw.users.some((u) => u.username === 'boss'));
  assert.ok(raw.users.find((u) => u.username === 'boss').password_hash.includes(':'));
  assert.ok(!JSON.stringify(raw).includes('owner-pass'));
});

test('anonymous requests are rejected', async () => {
  assert.equal((await call('GET', '/api/orders')).status, 401);
});

// Last test: shut the server down so nothing keeps the process alive.
test('zzz shutdown', async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ['', '.tmp']) fs.rmSync(dbFile + suffix, { force: true });
});
