// Verifies the owner-granted permission flow against the running local server:
// staff must sign in with a password, start unapproved, and the owner sets
// their mode: View (read only) or Edit (create orders and mark stages).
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

const u = `staff${Date.now().toString().slice(-5)}`;
const created = await call('POST', '/api/users', {
  cookie: owner.cookie,
  body: { username: u, password: 'staff-pass-1' },
});
console.log('create staff (unapproved):', created.status);

const wrongPass = await call('POST', '/api/login', { body: { username: u, password: 'wrong-pass' } });
console.log('wrong password refused ->', wrongPass.status);

const staff = await call('POST', '/api/login', { body: { username: u, password: 'staff-pass-1' } });
console.log('staff password login:', staff.status);

// New staff are unapproved: the owner must approve the account first.
const pendingList = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('unapproved: list blocked ->', pendingList.status);
const me = (await call('GET', '/api/users', { cookie: owner.cookie })).data.users.find(
  (x) => x.username === u
);

// View mode: approved, can see orders, cannot create or mark.
const view = await call('PATCH', `/api/users/${me.id}`, { cookie: owner.cookie, body: { mode: 'view' } });
console.log('owner sets view mode:', view.status, '| approved:', view.data.user?.approved, '| mode:', view.data.user?.mode);
const viewList = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('view mode: list allowed ->', viewList.status);

const order = await call('POST', '/api/orders', {
  cookie: owner.cookie,
  body: { color: 'Blue', customer: 'Perm test', lines: [{ shape: 'Oval', size: '8x6', pcs: 2 }] },
});
const orderId = order.data.order.id;

const viewCreate = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('view mode: create blocked ->', viewCreate.status);

const viewMark = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: u },
});
console.log('view mode: mark blocked  ->', viewMark.status);

// Edit mode: can create orders and mark stages.
const edit = await call('PATCH', `/api/users/${me.id}`, { cookie: owner.cookie, body: { mode: 'edit' } });
console.log('owner sets edit mode:', edit.status, '| mode:', edit.data.user?.mode);

const editMark = await call('POST', `/api/orders/${orderId}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 2, worker: u },
});
console.log('edit mode: staff can mark ->', editMark.status, 'stage', editMark.data.order?.stage);

const editCreate = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Red', lines: [{ shape: 'Pear', size: '5x5', pcs: 1 }] },
});
console.log('edit mode: staff can create ->', editCreate.status);

// Owner can still take the account back to view mode.
const backToView = await call('PATCH', `/api/users/${me.id}`, { cookie: owner.cookie, body: { mode: 'view' } });
console.log('owner back to view mode:', backToView.status, '| mode:', backToView.data.user?.mode);
