// Checks the shared-list requirement against the running server: two separate
// accounts see the same orders, each sees who made what and when, and they can
// work on each other's orders.
const base = 'http://localhost:3000';

async function call(method, url, { cookie, body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    data: await res.json().catch(() => ({})),
    cookie: (res.headers.get('set-cookie') ?? '').split(';')[0],
  };
}

const owner = await call('POST', '/api/login', { body: { username: 'vaibhavaiwebsite@gmail.com', password: 'admin123@Ji' } });
console.log('owner password login:', owner.status);

// Second account: staff with mark + create, the way the owner would grant it.
const staffUser = `shared${Date.now().toString().slice(-5)}`;
await call('POST', '/api/users', {
  cookie: owner.cookie,
  body: { username: staffUser, password: 'staff-pass-1', canMark: true, canCreate: true },
});
// New staff must be approved by the owner before they can use the site.
const staffRow = (await call('GET', '/api/users', { cookie: owner.cookie })).data.users.find(
  (u) => u.username === staffUser
);
await call('PATCH', `/api/users/${staffRow.id}`, { cookie: owner.cookie, body: { approved: true } });
const staff = await call('POST', '/api/login', { body: { username: staffUser, password: 'staff-pass-1' } });
const staffSeesAfterApprove = await call('GET', '/api/orders', { cookie: staff.cookie });
console.log('approved staff can read the shared list:', staffSeesAfterApprove.status === 200);
console.log('staff password login:', staff.status, '| approved:', staff.data.user?.approved);

// Staff creates an order; the owner must see it.
const made = await call('POST', '/api/orders', {
  cookie: staff.cookie,
  body: { color: 'Green', customer: 'Shared test', lines: [{ shape: 'Oval', size: '7x5', pcs: 4 }] },
});
console.log('staff creates order:', made.status, made.data.order?.orderNo, 'by', made.data.order?.createdBy);
const id = made.data.order.id;

const ownerList = await call('GET', '/api/orders', { cookie: owner.cookie });
const ownerSees = ownerList.data.orders.find((o) => o.id === id);
console.log('owner sees the staff order:', Boolean(ownerSees), '| written by', ownerSees?.createdBy, 'on', ownerSees?.createdAt);

// The owner marks a stage; staff must see the tick, with owner name and pcs.
const advanced = await call('POST', `/api/orders/${id}/advance`, {
  cookie: owner.cookie,
  body: { pcs: 4, worker: 'owner' },
});
console.log('owner marks a stage:', advanced.status);

const staffList = await call('GET', '/api/orders', { cookie: staff.cookie });
const staffSees = staffList.data.orders.find((o) => o.id === id);
const lastEvent = staffSees.events.at(-1);
console.log('staff sees the same order:', Boolean(staffSees), '| stage', staffSees.stage);
console.log('who did the tick:', lastEvent.worker, '| pcs', lastEvent.pcs, '| when', lastEvent.at);

// Staff marks the next stage on the owner's order: shared work, not blocked.
const staffMarks = await call('POST', `/api/orders/${id}/advance`, {
  cookie: staff.cookie,
  body: { pcs: 4, worker: staffUser },
});
console.log('staff marks the next stage:', staffMarks.status, '-> stage', staffMarks.data.order?.stage);

const finalView = await call('GET', '/api/orders', { cookie: owner.cookie });
const final = finalView.data.orders.find((o) => o.id === id);
console.log('full history:', final.events.map((e) => `${e.stage}:${e.worker}`).join(' â†’ '));
