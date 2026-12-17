import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const publicHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const publicApp = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.match(publicHtml, /id="permBtn"[^>]*>Staff &amp; permissions/);
assert.match(publicHtml, /id="addStaffForm"/);
assert.match(publicHtml, /name="username" type="email"/);
assert.match(publicHtml, /name="password" type="password"/);
assert.match(publicApp, /api\('\/api\/users',\s*\{\s*method: 'POST'/);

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
await save();

server = createApp();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
base = `http://127.0.0.1:${server.address().port}`;

{
  const login = await call('POST', '/api/login', { body: { username: 'boss', password: 'owner-pass' } });
  assert.equal(login.status, 200);
  ownerCookie = login.setCookie.split(';')[0];
}


test('new staff are view-only until the owner grants permissions', async () => {
  const created = await call('POST', '/api/users', {
    cookie: ownerCookie,
    body: { username: 'cut1', password: 'staff-pass' },
  });
  assert.equal(created.status, 201);

  const staffLogin = await call('POST', '/api/login', { body: { username: 'cut1', password: 'staff-pass' } });
  assert.equal(staffLogin.status, 200);
  staffCookie = staffLogin.setCookie.split(';')[0];

  // The owner created the login, so it is approved right away and the staff
  // member can sign in and see orders — but starts view-only.
  assert.equal(staffLogin.data.user.approved, true);
  assert.equal(staffLogin.data.user.canMark, false);
  assert.equal(staffLogin.data.user.canCreate, false);
  assert.equal((await call('GET', '/api/orders', { cookie: staffCookie })).status, 200);
  const approvedMe = await call('GET', '/api/me', { cookie: staffCookie });
  assert.equal(approvedMe.status, 200);
  assert.equal(approvedMe.data.user.approved, true);

  // View-only: cannot create, cannot mark.
  const denied = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: { color: 'Blue', lines: [{ shape: 'Oval', size: '8x6', pcs: 3 }] },
  });
  assert.equal(denied.status, 403);
  assert.match(denied.data.error, /upload permission/i);

  const order = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Blue', lines: [{ shape: 'Oval', size: '8x6', pcs: 3 }] },
  });
  const cannotMark = await call('POST', `/api/orders/${order.data.order.id}/advance`, {
    cookie: staffCookie,
    body: { pcs: 3, worker: 'cut1' },
  });
  assert.equal(cannotMark.status, 403);
  assert.match(cannotMark.data.error, /view permission/i);

  // The owner grants mark and create separately.
  const { data: users } = await call('GET', '/api/users', { cookie: ownerCookie });
  const staff = users.users.find((u) => u.username === 'cut1');
  assert.ok(staff, 'staff member is listed');
  assert.equal(staff.approved, true);
  assert.equal(staff.canMark, false);
  assert.equal(staff.canCreate, false);

  const markOnly = await call('PATCH', `/api/users/${staff.id}`, {
    cookie: ownerCookie,
    body: { canMark: true },
  });
  assert.equal(markOnly.status, 200);
  assert.equal(markOnly.data.user.canMark, true);
  assert.equal(markOnly.data.user.canCreate, false, 'mark permission does not grant creating');

  const marked = await call('POST', `/api/orders/${order.data.order.id}/advance`, {
    cookie: staffCookie,
    body: { pcs: 3, worker: 'cut1' },
  });
  assert.equal(marked.status, 200);
  assert.equal(marked.data.order.stage, 2);

  const stillCannotCreate = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
  });
  assert.equal(stillCannotCreate.status, 403);

  const grantCreate = await call('PATCH', `/api/users/${staff.id}`, {
    cookie: ownerCookie,
    body: { canCreate: true },
  });
  assert.equal(grantCreate.status, 200);
  assert.equal(grantCreate.data.user.canCreate, true);

  const canNowCreate = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
  });
  assert.equal(canNowCreate.status, 201);

  const { data: me } = await call('GET', '/api/me', { cookie: staffCookie });
  assert.equal(me.user.canMark, true);
  assert.equal(me.user.canCreate, true);
});

test('owner separately grants marking and order creation', async () => {
  const created = await call('POST', '/api/users', {
    cookie: ownerCookie,
    body: { username: 'mode1', password: 'mode-pass' },
  });
  assert.equal(created.status, 201);
  const login = await call('POST', '/api/login', { body: { username: 'mode1', password: 'mode-pass' } });
  assert.equal(login.status, 200);
  const cookie = login.setCookie.split(';')[0];
  const id = (await call('GET', '/api/users', { cookie: ownerCookie })).data.users.find(
    (u) => u.username === 'mode1'
  ).id;

  // Approved by creation: can read the shared list, but is view-only.
  assert.equal(login.data.user.approved, true);
  assert.equal(login.data.user.canMark, false);
  assert.equal(login.data.user.canCreate, false);
  assert.equal((await call('GET', '/api/orders', { cookie })).status, 200);
  const viewCreate = await call('POST', '/api/orders', {
    cookie,
    body: { color: 'Red', lines: [{ shape: 'Oval', size: '6x4', pcs: 1 }] },
  });
  assert.equal(viewCreate.status, 403);

  const order = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Blue', lines: [{ shape: 'Oval', size: '8x6', pcs: 2 }] },
  });
  const viewMark = await call('POST', `/api/orders/${order.data.order.id}/advance`, {
    cookie,
    body: { pcs: 2, worker: 'mode1' },
  });
  assert.equal(viewMark.status, 403);

  // Grant marking only: can tick the shared order, but still cannot create.
  const markOnly = await call('PATCH', `/api/users/${id}`, {
    cookie: ownerCookie,
    body: { canMark: true },
  });
  assert.equal(markOnly.status, 200);
  assert.equal(markOnly.data.user.canMark, true);
  assert.equal(markOnly.data.user.canCreate, false);
  const mark = await call('POST', `/api/orders/${order.data.order.id}/advance`, {
    cookie,
    body: { pcs: 2, worker: 'mode1' },
  });
  assert.equal(mark.status, 200);
  const stillCannotCreate = await call('POST', '/api/orders', {
    cookie,
    body: { color: 'Red', lines: [{ shape: 'Oval', size: '6x4', pcs: 1 }] },
  });
  assert.equal(stillCannotCreate.status, 403);

  // Grant create independently while retaining mark permission.
  const grantCreate = await call('PATCH', `/api/users/${id}`, {
    cookie: ownerCookie,
    body: { canCreate: true },
  });
  assert.equal(grantCreate.status, 200);
  assert.equal(grantCreate.data.user.canMark, true);
  assert.equal(grantCreate.data.user.canCreate, true);
  const editCreate = await call('POST', '/api/orders', {
    cookie,
    body: { color: 'Red', lines: [{ shape: 'Oval', size: '6x4', pcs: 1 }] },
  });
  assert.equal(editCreate.status, 201);

  // The owner can still switch the account off with Approved.
  const off = await call('PATCH', `/api/users/${id}`, { cookie: ownerCookie, body: { approved: false } });
  assert.equal(off.status, 200);
  assert.equal(off.data.user.approved, false);
  assert.equal((await call('GET', '/api/orders', { cookie })).status, 403);
});

test('owner creates a staff login with order-creation permission in one step', async () => {
  const created = await call('POST', '/api/users', {
    cookie: ownerCookie,
    body: { username: 'adder1', password: 'adder-pass', canCreate: true },
  });
  assert.equal(created.status, 201);
  const login = await call('POST', '/api/login', { body: { username: 'adder1', password: 'adder-pass' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.approved, true);
  assert.equal(login.data.user.canCreate, true);
  assert.equal(login.data.user.canMark, false);
  const cookie = login.setCookie.split(';')[0];

  const order = await call('POST', '/api/orders', {
    cookie,
    body: { color: 'Teal', lines: [{ shape: 'Round', size: '6x6', pcs: 4 }] },
  });
  assert.equal(order.status, 201);
  assert.equal(order.data.order.createdBy, 'adder1');
});

test('only the owner can manage staff', async () => {
  const asStaff = await call('GET', '/api/users', { cookie: staffCookie });
  assert.equal(asStaff.status, 403);
  const anon = await call('GET', '/api/users');
  assert.equal(anon.status, 401);
});

test('order requires color and at least one shape line with a size', async () => {
  const noColor = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { lines: [{ shape: 'Oval', size: '8x6', pcs: 3 }] },
  });
  assert.equal(noColor.status, 400);
  assert.match(noColor.data.error, /color/i);

  const noLines = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', lines: [] },
  });
  assert.equal(noLines.status, 400);

  const noSize = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', lines: [{ shape: 'Oval', pcs: 3 }] },
  });
  assert.equal(noSize.status, 400);
  assert.match(noSize.data.error, /size is required for "Oval"/i);

  const badPcs = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', lines: [{ shape: 'Oval', size: '8x6', pcs: 0 }] },
  });
  assert.equal(badPcs.status, 400);
});

test('one order can hold several sizes, each with its own shape and pcs', async () => {
  const created = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: {
      color: 'Blue',
      customer: 'Multi',
      lines: [
        { shape: 'Oval', size: '8x6 mm', pcs: 12 },
        { shape: 'Round', size: '6x6 mm', pcs: 8 },
        { shape: 'Pear', size: '10x7 mm', pcs: 5 },
      ],
    },
  });
  assert.equal(created.status, 201);
  const order = created.data.order;
  assert.deepEqual(order.lines, [
    { shape: 'Oval', size: '8x6 mm', pcs: 12, fancy: null },
    { shape: 'Round', size: '6x6 mm', pcs: 8, fancy: null },
    { shape: 'Pear', size: '10x7 mm', pcs: 5, fancy: null },
  ]);
  assert.deepEqual(order.sizes, ['8x6 mm', '6x6 mm', '10x7 mm']);
  assert.equal(order.totalPcs, 25);

  // Searching a size finds that order.
  const bySize = await call('GET', '/api/orders?q=10x7', { cookie: ownerCookie });
  assert.ok(bySize.data.orders.some((o) => o.id === order.id));
});

test('urgent orders are flagged, sorted first and filterable', async () => {
  const normal = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Blue', customer: 'Normal Co', lines: [{ shape: 'Oval', size: '8x6', pcs: 2 }] },
  });
  assert.equal(normal.status, 201);
  assert.equal(normal.data.order.urgent, false);
  assert.equal(normal.data.order.customer, 'Normal Co');

  const urgent = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Red', customer: 'Urgent Co', urgent: true, lines: [{ shape: 'Pear', size: '9x6', pcs: 2 }] },
  });
  assert.equal(urgent.status, 201);
  assert.equal(urgent.data.order.urgent, true);

  // Urgent floats to the top of the default list.
  const all = await call('GET', '/api/orders', { cookie: ownerCookie });
  assert.equal(all.data.orders[0].id, urgent.data.order.id);

  const only = await call('GET', '/api/orders?stage=urgent', { cookie: ownerCookie });
  assert.ok(only.data.orders.length >= 1);
  assert.ok(only.data.orders.every((o) => o.urgent === true));
});

test('a fancy shape drawing is kept with its line and size', async () => {
  const strokes = [[[10, 10], [50, 20], [80, 60]], [[20, 90], [40, 70]]];
  const created = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: {
      color: 'Blue',
      customer: 'Fancy',
      lines: [
        { shape: 'Freeform', size: '12x9 mm', pcs: 1, fancy: { size: '12x9 mm', strokes } },
        { shape: 'Oval', size: '8x6 mm', pcs: 2 },
      ],
    },
  });
  assert.equal(created.status, 201);
  const [drawn, plain] = created.data.order.lines;
  assert.deepEqual(drawn.fancy, { size: '12x9 mm', strokes });
  assert.equal(plain.fancy, null, 'lines without a drawing stay null');

  // Out-of-range points are dropped; a drawing left with none is discarded.
  const cleaned = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: {
      color: 'Red',
      lines: [{ shape: 'Odd', size: '5x5', pcs: 1, fancy: { size: '5x5', strokes: [[[-5, 9], [400, 9]]] } }],
    },
  });
  assert.equal(cleaned.status, 201);
  assert.equal(cleaned.data.order.lines[0].fancy, null, 'offscreen strokes are discarded');
});

test('stages tick one at a time with a pcs count, up to ready', async () => {
  const created = await call('POST', '/api/orders', {
    cookie: staffCookie,
    body: {
      color: 'Blue',
      customer: 'Ravi',
      lines: [
        { shape: 'Oval', size: '8x6 mm', pcs: 12 },
        { shape: 'Round', size: '8x6 mm', pcs: 8 },
      ],
    },
  });
  assert.equal(created.status, 201);
  const order = created.data.order;
  assert.equal(order.stage, 1);
  assert.match(order.orderNo, /^ORD-\d{4}$/);
  assert.equal(order.totalPcs, 20);
  assert.deepEqual(order.lines, [
    { shape: 'Oval', size: '8x6 mm', pcs: 12, fancy: null },
    { shape: 'Round', size: '8x6 mm', pcs: 8, fancy: null },
  ]);

  // A tick must say how many pcs came out.
  const noPcs = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie });
  assert.equal(noPcs.status, 400);
  assert.match(noPcs.data.error, /pcs/i);
  const noWorker = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie, body: { pcs: 20 } });
  assert.equal(noWorker.status, 400);
  assert.match(noWorker.data.error, /worker name/i);
  const badPcs = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie, body: { pcs: -1, worker: 'Asha' } });
  assert.equal(badPcs.status, 400);

  // Pieces fall off along the way: 20 cut, 18 MM, 18 israil, 17 gridle, 17 ready.
  const counts = [20, 18, 18, 17, 17];
  for (let expected = 2; expected <= 6; expected++) {
    const pcs = counts[expected - 2];
    const worker = `Worker ${expected}`;
    const ticked = await call('POST', `/api/orders/${order.id}/advance`, {
      cookie: staffCookie,
      body: { pcs, worker },
    });
    assert.equal(ticked.status, 200);
    assert.equal(ticked.data.order.stage, expected);
    assert.deepEqual(
      ticked.data.order.events.map((e) => e.stage),
      Array.from({ length: expected }, (_, i) => i + 1)
    );
    assert.equal(ticked.data.order.events.at(-1).pcs, pcs, `stage ${expected} stores its pcs`);
    assert.equal(ticked.data.order.events.at(-1).worker, worker, `stage ${expected} stores its worker`);
  }

  const finished = await call('GET', '/api/orders', { cookie: ownerCookie });
  const finalEvents = finished.data.orders.find((o) => o.id === order.id).events;
  assert.deepEqual(finalEvents.map((e) => e.pcs), [null, 20, 18, 18, 17, 17]);
  assert.deepEqual(finalEvents.map((e) => e.worker), ['cut1', 'Worker 2', 'Worker 3', 'Worker 4', 'Worker 5', 'Worker 6']);

  const overflow = await call('POST', `/api/orders/${order.id}/advance`, { cookie: staffCookie });
  assert.equal(overflow.status, 400);

  // Staff cannot untick; the owner can.
  const staffRevert = await call('POST', `/api/orders/${order.id}/revert`, { cookie: staffCookie });
  assert.equal(staffRevert.status, 403);
  const ownerRevert = await call('POST', `/api/orders/${order.id}/revert`, { cookie: ownerCookie });
  assert.equal(ownerRevert.status, 200);
  assert.equal(ownerRevert.data.order.stage, 5);
  assert.equal(ownerRevert.data.order.events.length, 5);
});

test('search and stage filter', async () => {
  const created = await call('POST', '/api/orders', {
    cookie: ownerCookie,
    body: { color: 'Green', lines: [{ shape: 'Pear', size: '10x8 mm', pcs: 4 }] },
  });
  assert.equal(created.status, 201);

  const byShape = await call('GET', '/api/orders?q=pear', { cookie: ownerCookie });
  assert.ok(byShape.data.orders.some((o) => o.id === created.data.order.id));

  const byColor = await call('GET', '/api/orders?q=green', { cookie: ownerCookie });
  const greenIds = byColor.data.orders.map((o) => o.id);
  assert.ok(greenIds.every((id) => ['Green', 'green'].includes(db.orders.find((o) => o.id === id).color)));
  assert.ok(greenIds.includes(created.data.order.id));

  const none = await call('GET', '/api/orders?q=zzzz-no-match', { cookie: ownerCookie });
  assert.equal(none.data.orders.length, 0);

  const open = await call('GET', '/api/orders?stage=open', { cookie: ownerCookie });
  assert.ok(open.data.orders.every((o) => o.stage < 6));

  const stage1 = await call('GET', '/api/orders?stage=1', { cookie: ownerCookie });
  assert.ok(stage1.data.orders.some((o) => o.id === created.data.order.id));
  assert.ok(stage1.data.orders.every((o) => o.stage === 1));

  const done = await call('GET', '/api/orders?stage=6', { cookie: ownerCookie });
  assert.ok(done.data.orders.every((o) => o.stage === 6));
});

test('old five-stage orders are shifted up when Raw cutting is added', async () => {
  const { db: store } = await import('../src/db.js');
  // Simulate a file written before Raw cutting existed.
  store.stageLayout = 5;
  const legacy = {
    id: 999,
    order_no: 'ORD-9999',
    customer: 'Legacy',
    color: 'Blue',
    size: '8x6',
    notes: '',
    urgent: false,
    stage: 2, // meant "MM done" under the old numbering
    created_by: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    lines: [{ shape: 'Oval', size: '8x6', pcs: 1 }],
    events: [
      { stage: 1, user_id: 1, created_at: new Date().toISOString() },
      { stage: 2, user_id: 1, created_at: new Date().toISOString() },
    ],
  };
  store.orders.push(legacy);
  const { save } = await import('../src/db.js');
  await save();

  // Reload the file the way a fresh start would.
  const fresh = (await import(`../src/db.js?reload=${Date.now()}`)).db;
  const migrated = fresh.orders.find((o) => o.id === 999);
  assert.ok(migrated, 'legacy order still present');
  assert.equal(migrated.stage, 3, 'stage 2 (old MM done) becomes stage 3');
  assert.deepEqual(migrated.events.map((e) => e.stage), [1, 3]);
  assert.equal(fresh.stageLayout, 6);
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
