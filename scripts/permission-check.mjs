// Verifies the owner-granted permission flow against the running local server:
// a new staff member is view-only, the owner grants mark and create separately,
// and each grant allows exactly its own action.
const base = 'http://localhost:3000';

async function call(method, url, { cookie, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] };
}

const owner = await call('POST', '/api/login', {
  body: { username: 'owner', password: 'admin-1234' },
});
if (owner.status !== 200) {
  console.error('owner login failed', owner.status, owner.data);
  process.exit(1);
}

const u = `staff${Date.now().toString().slice(-5)}`;
const created = await call('POST', '/api/users', {
  cookie: owner.cookie,
  body: { username: u, password: 'staff-pass-1' },
});
console.log('create staff (no permissions):', created.status);

const staff = await call('POST', '/api/login', { body: { username: u, password: 'staff-pass-1' } });
console.log('staff login:', staff.status);

// New staff are unapproved: the owner must approve the account first.
const pendingList = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('unapproved: list blocked ->', pendingList.status);
const pendingRow = (await call('GET', '/api/users', { cookie: owner.cookie })).data.users.find(
  (x) => x.username === u
);
const approved = await call('PATCH', `/api/users/${pendingRow.id}`, {
  cookie: owner.cookie,
  body: { approved: true },
});
console.log('owner approves:', approved.status, '| approved:', approved.data.user?.approved);
const approvedList = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('approved: list allowed ->', approvedList.status);

const order = await call('POST', '/api/orders', {
  cookie: owner.cookie,
  body: { color: 'Blue', customer: 'Perm test', lines: [{ shape: 'Oval', size: '8x6', pcs: 2 }] },
});
const orderId = order.data.order.id;

const viewOnlyCreate = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('view-only: create blocked ->', viewOnlyCreate.status);

const viewOnlyMark = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: u },
});
console.log('view-only: mark blocked  ->', viewOnlyMark.status);

const users = await call('GET', '/api/users', { cookie: owner.cookie });
const me = users.data.users.find((x) => x.username === u);

const grantMark = await call('PATCH', `/api/users/${me.id}`, { cookie: owner.cookie, body: { canMark: true } });
console.log('owner grants mark:', grantMark.status, grantMark.data.user);

const markNow = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: u },
});
console.log('staff can mark now ->', markNow.status, 'stage', markNow.data.order?.stage);

const createStillBlocked = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('mark does not allow create ->', createStillBlocked.status);

const grantCreate = await call('PATCH', `/api/users/${me.id}`, { cookie: owner.cookie, body: { canCreate: true } });
console.log('owner grants create:', grantCreate.status);

const createNow = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('staff can create now ->', createNow.status);
