// Two-client shared-data verification on a throwaway data file (or Supabase if
// SUPABASE_URL is set). Exits non-zero on failure.
//   Local:  node scripts/two-client-check.mjs
//   Supabase: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/two-client-check.mjs
import os from 'node:os';
import path from 'node:path';
process.env.DB_PATH = process.env.DB_PATH ?? path.join(os.tmpdir(), 'two-client-check.json');

const { createApp } = await import('../src/app.js');
const { init, ensureOwner } = await import('../src/db.js');
const { once } = await import('node:events');

await init();
await ensureOwner();

const server = createApp();
server.listen(0);
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, url, { cookie, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] };
}

let pass = true;
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) pass = false; };

const owner = await call('POST', '/api/login', { body: { username: 'vaibhavaiwebsite@gmail.com', password: 'admin123@Ji' } });
ok('owner logs in', owner.status === 200);

const staffUser = 'sharedstaff' + Date.now().toString().slice(-5);
await call('POST', '/api/users', { cookie: owner.cookie, body: { username: staffUser, password: 'staff-pass-1', canMark: true, canCreate: true } });
const row = (await call('GET', '/api/users', { cookie: owner.cookie })).data.users.find((u) => u.username === staffUser);
await call('PATCH', `/api/users/${row.id}`, { cookie: owner.cookie, body: { approved: true } });
const staff = await call('POST', '/api/login', { body: { username: staffUser, password: 'staff-pass-1' } });
ok('staff logs in and approved', staff.status === 200 && staff.data.user.approved);

const made = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Green', customer: 'Shared check', lines: [{ shape: 'Oval', size: '7x5', pcs: 4 }] },
});
ok('staff creates order', made.status === 201);

const ownerList = (await call('GET', '/api/orders', { cookie: owner.cookie })).data.orders;
ok('owner sees staff order immediately', ownerList.some((o) => o.id === made.data.order.id));
ok('owner sees who/when', ownerList.find((o) => o.id === made.data.order.id)?.createdBy === staffUser);

// SSE: a client connected before the create should receive order-created.
const res = await fetch(base + '/api/events', { headers: { Cookie: owner.cookie } });
ok('SSE stream opens', res.status === 200);
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buf = '';
const created = (await call('POST', '/api/orders', {
  cookie: owner.cookie,
  body: { color: 'Red', customer: 'SSE push', lines: [{ shape: 'Pear', size: '5x5', pcs: 2 }] },
})).data.order;
let received = false;
const deadline = Date.now() + 3000;
while (Date.now() < deadline && !received) {
  const remaining = deadline - Date.now();
  const timeout = setTimeout(() => reader.cancel(), remaining);
  try {
    const { value, done } = await reader.read();
    clearTimeout(timeout);
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    if (buf.includes('event: order-created') && buf.includes(String(created.id))) received = true;
  } catch {
    break;
  }
}
reader.cancel().catch(() => {});
ok('SSE pushes order-created to another browser', received);

server.close();
if (!process.env.SUPABASE_URL) {
  const fs = await import('node:fs');
  for (const suffix of ['', '.tmp']) fs.rmSync(process.env.DB_PATH + suffix, { force: true });
}
process.exit(pass ? 0 : 1);
