// Verifies that owner-created email accounts start unapproved, then can be
// approved and granted mark/create independently against the shared server.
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
  body: { username: 'vaibhavaiwebsite@gmail.com', password: 'admin123@Ji' },
});
if (owner.status !== 200) {
  console.error('owner login failed', owner.status, owner.data);
  process.exit(1);
}

const email = `staff${Date.now().toString().slice(-5)}@example.com`;
const created = await call('POST', '/api/users', {
  cookie: owner.cookie,
  body: { username: email, password: 'staff-pass-1' },
});
console.log('owner creates staff email/password:', created.status);

const wrongPass = await call('POST', '/api/login', { body: { username: email, password: 'wrong-pass' } });
console.log('wrong password refused ->', wrongPass.status);
const staff = await call('POST', '/api/login', { body: { username: email, password: 'staff-pass-1' } });
console.log('staff password login:', staff.status);

const pendingList = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('unapproved: list blocked ->', pendingList.status);
const me = (await call('GET', '/api/users', { cookie: owner.cookie })).data.users.find(
  (user) => user.username === email
);

const approved = await call('PATCH', `/api/users/${me.id}`, {
  cookie: owner.cookie,
  body: { approved: true },
});
console.log('owner approves staff:', approved.status, '| approved:', approved.data.user?.approved);
console.log('approved staff sees shared orders:', (await call('GET', '/api/orders', { cookie: staff.cookie })).status);

const order = await call('POST', '/api/orders', {
  cookie: owner.cookie,
  body: { color: 'Blue', customer: 'Permission check', lines: [{ shape: 'Oval', size: '8x6', pcs: 2 }] },
});
const orderId = order.data.order.id;

const cannotCreate = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('approved but no create permission:', cannotCreate.status);

const cannotMark = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: email },
});
console.log('approved but no mark permission:', cannotMark.status);

const grantMark = await call('PATCH', `/api/users/${me.id}`, {
  cookie: owner.cookie,
  body: { canMark: true },
});
console.log('owner grants mark only:', grantMark.status, '| canMark:', grantMark.data.user?.canMark, '| canCreate:', grantMark.data.user?.canCreate);
const mark = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: email },
});
console.log('mark permission works:', mark.status);
const createStillBlocked = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('mark alone cannot create:', createStillBlocked.status);

const grantCreate = await call('PATCH', `/api/users/${me.id}`, {
  cookie: owner.cookie,
  body: { canCreate: true },
});
console.log('owner grants create separately:', grantCreate.status);
const create = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('create permission works:', create.status);
