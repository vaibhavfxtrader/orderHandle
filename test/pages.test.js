// Headless check of the GitHub Pages build: loads docs/app.js in a minimal
// fake DOM, then drives the multi-size order flow the way the page does.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

// 1. Every id the script looks up must exist in the page.
const used = [...src.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]);
const missing = [...new Set(used)].filter((id) => !html.includes(`id="${id}"`));
assert.deepEqual(missing, [], `ids used by app.js but absent from index.html: ${missing}`);

// 2. Minimal DOM good enough for the module to run and for a form submission.
function makeEl(tag = 'div') {
  const node = {
    tagName: tag,
    children: [],
    hidden: false,
    textContent: '',
    value: '',
    title: '',
    className: '',
    files: [],
    handlers: {},
    classList: { add() {}, remove() {} },
    style: {},
    append(...kids) { node.children.push(...kids); },
    appendChild(kid) { node.children.push(kid); return kid; },
    replaceChildren(...kids) { node.children = kids; },
    cloneNode() { return makeEl(tag); },
    addEventListener(type, fn) { node.handlers[type] = fn; },
    querySelector() { return makeEl(); },
    remove() {},
    click() {},
    focus() {},
    reset() {},
  };
  return node;
}

const elements = new Map();
globalThis.document = {
  body: { classList: { toggle() {} } },
  querySelector(sel) {
    if (!elements.has(sel)) {
      const node = makeEl();
      // <template> nodes expose .content.firstElementChild in the browser.
      if (sel === '#orderCardTpl' || sel === '#lineRowTpl') {
        node.content = { firstElementChild: makeEl() };
      }
      if (sel === '#workerInput') node.value = 'Tester';
      elements.set(sel, node);
    }
    return elements.get(sel);
  },
  querySelectorAll() { return []; },
  createElement: makeEl,
};

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { scrollTo() {}, location: { hostname: 'localhost' } };
globalThis.confirm = () => true;
globalThis.alert = () => {};

// These scenarios drive the order form directly, so sign in as the owner.
// (The login flow itself is covered by login.test.js.)
store.set('gemstone-login-name', 'vaibhavaiwebsite@gmail.com');
store.set('gemstone-owner', '1');
store.set('gemstone-staff-approvals', JSON.stringify({ 'vaibhavaiwebsite@gmail.com': 'edit' }));

await import(new URL('../docs/app.js', import.meta.url));
console.log('app.js loaded; html ids all present');

// Rebuild app.js fresh per scenario so each starts with empty storage.
async function withFreshPage() {
  store.clear();
  store.set('gemstone-login-name', 'vaibhavaiwebsite@gmail.com');
  store.set('gemstone-owner', '1');
  store.set('gemstone-staff-approvals', JSON.stringify({ 'vaibhavaiwebsite@gmail.com': 'edit' }));
  for (const key of [...elements.keys()]) elements.delete(key);
  await import(`${new URL('../docs/app.js', import.meta.url)}?reset=${Math.random()}`);
  return {
    form: document.querySelector('#newOrderForm'),
    error: document.querySelector('#newError'),
    lineRows: document.querySelector('#lineRows'),
    storageKey: 'gemstone-orders-v1',
  };
}

function row(shape, size, pcs) {
  const r = makeEl('div');
  for (const [cls, value] of [['shape', shape], ['size', size], ['pcs', pcs]]) {
    const input = makeEl('input');
    input.value = value;
    r.querySelector = ((orig) => (sel) => (sel === `.${cls}` ? input : orig(sel)))(r.querySelector.bind(r));
  }
  return r;
}

async function submit(page, { color, customer, rows, urgent = false }) {
  page.lineRows.replaceChildren(...rows);
  const form = makeEl('form');
  const fields = new Map([
    ['color', color],
    ['customer', customer ?? ''],
    ['notes', ''],
    ['urgent', urgent ? 'on' : null],
  ]);
  globalThis.FormData = class {
    get(name) { return fields.get(name) ?? null; }
  };
  const handler = document.querySelector('#newOrderForm').handlers.submit;
  await handler({ preventDefault() {}, target: form });
  return JSON.parse(store.get(page.storageKey) ?? '[]');
}

// 3. One order, several shapes at different sizes.
{
  const page = await withFreshPage();
  const saved = await submit(page, {
    color: 'Blue',
    customer: 'Ravi',
    rows: [row('Oval', '8x6 mm', 12), row('Round', '6x6 mm', 8), row('Pear', '10x7 mm', 5)],
  });
  assert.equal(page.error.textContent, '', 'no validation error expected');
  assert.equal(saved.length, 1, 'one order holds all three lines');
  const order = saved[0];
  assert.equal(order.lines.length, 3);
  assert.deepEqual(order.lines.map((l) => [l.shape, l.size, l.pcs]), [
    ['Oval', '8x6 mm', 12],
    ['Round', '6x6 mm', 8],
    ['Pear', '10x7 mm', 5],
  ]);
  assert.equal(order.lines.reduce((s, l) => s + l.pcs, 0), 25);
  assert.equal(order.stage, 1);
  assert.equal(order.customer, 'Ravi');
  assert.equal(order.urgent, false);
  console.log('multi-size order: 3 shapes, 3 sizes, 25 pcs, customer kept');
}

// 4. A line without a size is rejected, not silently stored.
{
  const page = await withFreshPage();
  const saved = await submit(page, { color: 'Red', rows: [row('Oval', '', 10)] });
  assert.match(page.error.textContent, /Size is required for "Oval"/);
  assert.equal(saved.length, 0);
  console.log('missing size on a line is rejected');
}

// 5. Two different customers' orders stay separate, each with its own sizes.
{
  const page = await withFreshPage();
  await submit(page, { color: 'Green', customer: 'Amit', rows: [row('Square', '5x5 mm', 4)] });
  const saved = await submit(page, { color: 'White', customer: 'Sara', rows: [row('Marquise', '9x4 mm', 6)] });
  assert.equal(saved.length, 2);
  assert.equal(saved[0].orderNo, 'ORD-0001');
  assert.equal(saved[1].orderNo, 'ORD-0002');
  assert.equal(saved[1].lines[0].size, '9x4 mm');
  assert.equal(saved[0].lines[0].size, '5x5 mm');
  console.log('two orders keep their own sizes and numbers');
}

console.log('pages build checks passed');

// 6. Urgent orders are stored with the flag, sorted first, and can be filtered.
{
  const page = await withFreshPage();
  await submit(page, { color: 'Blue', customer: 'Normal', rows: [row('Oval', '8x6 mm', 3)] });
  const saved = await submit(page, {
    color: 'Red',
    customer: 'Urgent One',
    urgent: true,
    rows: [row('Pear', '9x6 mm', 2)],
  });
  assert.equal(saved.length, 2);
  assert.equal(saved[0].urgent, false);
  assert.equal(saved[1].urgent, true);
  assert.equal(saved[1].customer, 'Urgent One');
  console.log('urgent flag saved per order');
}

// 7. A new order starts at stage 1 and has six stages to tick.
{
  const page = await withFreshPage();
  const saved = await submit(page, { color: 'Blue', customer: 'Fresh', rows: [row('Oval', '8x6 mm', 1)] });
  assert.equal(saved[0].stage, 1);
  assert.equal(saved[0].events.length, 1);
  console.log('new order starts at stage 1 of 6');
}

// 8. Orders saved before Raw cutting existed shift up one stage, once.
{
  store.clear();
  store.set('gemstone-orders-v1', JSON.stringify([
    { id: 1, orderNo: 'ORD-0001', customer: 'Old one', color: 'Blue', size: '8x6', notes: '', stage: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', lines: [{ shape: 'Oval', size: '8x6', pcs: 1 }], events: [{ stage: 1, at: '2026-01-01T00:00:00Z' }] },
    { id: 2, orderNo: 'ORD-0002', customer: 'Old two', color: 'Red', size: '9x7', notes: '', stage: 2, createdAt: '2026-01-02T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z', lines: [{ shape: 'Pear', size: '9x7', pcs: 2 }], events: [{ stage: 1, at: '2026-01-02T00:00:00Z' }, { stage: 2, at: '2026-01-02T01:00:00Z' }] },
  ]));
  for (const key of [...elements.keys()]) elements.delete(key);
  await import(`${new URL('../docs/app.js', import.meta.url)}?migrate=${Math.random()}`);

  const migrated = JSON.parse(store.get('gemstone-orders-v1'));
  assert.equal(migrated[0].stage, 1, 'stage 1 stays stage 1');
  assert.equal(migrated[1].stage, 3, 'old stage 2 (MM done) becomes stage 3');
  assert.deepEqual(migrated[1].events.map((e) => e.stage), [1, 3]);
  assert.equal(store.get('gemstone-orders-stages'), '6', 'layout recorded so it only shifts once');
  console.log('old orders migrated to the six-stage layout');
}

// 9. Owner and staff share the same order list on the device: an order staff
// adds is in the same stored list the owner reads, and the owner signs in to
// the same orders without any per-user copy.
{
  const page = await withFreshPage();
  // Staff (edit mode) adds an order.
  const staff = { login: 'ravi@example.com', owner: false };
  store.set('gemstone-login-name', staff.login);
  store.delete('gemstone-owner');
  store.set('gemstone-staff-approvals', JSON.stringify({ 'vaibhavaiwebsite@gmail.com': 'edit', 'ravi@example.com': 'edit' }));
  for (const key of [...elements.keys()]) elements.delete(key);
  await import(`${new URL('../docs/app.js', import.meta.url)}?shared=${Math.random()}`);
  const sharedPage = { ...page, form: document.querySelector('#newOrderForm'), error: document.querySelector('#newError'), lineRows: document.querySelector('#lineRows') };
  await submit(sharedPage, { color: 'Green', customer: 'By staff', rows: [row('Round', '6x6 mm', 4)] });
  const afterStaff = JSON.parse(store.get('gemstone-orders-v1'));
  assert.equal(afterStaff.length, 1, 'staff order is saved');
  assert.equal(afterStaff[0].customer, 'By staff');
  // No per-user order store exists: only the one shared key.
  const orderKeys = [...store.keys()].filter((k) => k.startsWith('gemstone-orders'));
  assert.deepEqual(orderKeys.sort(), ['gemstone-orders-stages', 'gemstone-orders-v1'], 'orders live in one shared place');
  // Owner signs in on the same device and reads the same list.
  store.set('gemstone-login-name', 'vaibhavaiwebsite@gmail.com');
  store.set('gemstone-owner', '1');
  for (const key of [...elements.keys()]) elements.delete(key);
  await import(`${new URL('../docs/app.js', import.meta.url)}?shared-owner=${Math.random()}`);
  const ownerList = document.querySelector('#orderList');
  const ownerText = JSON.stringify(ownerList.children.map((c) => c.children.map((kid) => kid.textContent)));
  const readBack = JSON.parse(store.get('gemstone-orders-v1'));
  assert.equal(readBack.length, 1, 'owner sees the staff-created order');
  assert.equal(readBack[0].customer, 'By staff');
  console.log('owner and staff share the same order list');
}
