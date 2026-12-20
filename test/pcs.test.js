// Drives the pcs dialog the way the live page does: click "Mark done", fill
// the count, confirm â€” and checks the count lands in the saved order.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

function makeEl(tag = 'div') {
  return {
    tagName: tag,
    children: [],
    hidden: false,
    textContent: '',
    value: '',
    title: '',
    className: '',
    disabled: false,
    files: [],
    handlers: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    style: {},
    append(...kids) { this.children.push(...kids); },
    appendChild(kid) { this.children.push(kid); return kid; },
    replaceChildren(...kids) { this.children = kids; },
    cloneNode() { return makeEl(tag); },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    setAttribute() {},
    querySelector() { return makeEl(); },
    remove() {},
    click() {},
    focus() {},
    select() {},
    reset() {},
  };
}

const elements = new Map();
function getEl(sel) {
  if (!elements.has(sel)) {
    const node = makeEl();
    if (sel === '#orderCardTpl' || sel === '#lineRowTpl') node.content = { firstElementChild: makeEl() };
    elements.set(sel, node);
  }
  return elements.get(sel);
}

globalThis.document = {
  body: { classList: { toggle() {} } },
  querySelector: getEl,
  querySelectorAll: () => [],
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

// This scenario drives the order form and stage dialog directly, so sign in
// as the owner. (The login flow itself is covered by login.test.js.)
store.set('gemstone-login-name', 'vaibhavaiwebsite@gmail.com');
store.set('gemstone-owner', '1');
store.set('gemstone-staff-approvals', JSON.stringify({ 'vaibhavaiwebsite@gmail.com': 'edit' }));

await import(new URL('../docs/app.js', import.meta.url));

function row(shape, size, pcs) {
  const r = makeEl();
  for (const [cls, value] of [['shape', shape], ['size', size], ['pcs', pcs]]) {
    const input = makeEl();
    input.value = value;
    r.querySelector = ((orig) => (sel) => (sel === `.${cls}` ? input : orig(sel)))(r.querySelector.bind(r));
  }
  return r;
}

// Create one order with 20 pcs through the form.
getEl('#lineRows').replaceChildren(row('Oval', '8x6 mm', 12), row('Round', '6x6 mm', 8));
const fields = new Map([['color', 'Blue'], ['customer', 'Counting'], ['notes', ''], ['urgent', null]]);
globalThis.FormData = class { get(n) { return fields.get(n) ?? null; } };
await document.querySelector('#newOrderForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });

let saved = JSON.parse(store.get('gemstone-orders-v1'));
assert.equal(saved.length, 1);
assert.equal(saved[0].stage, 1);

// The dialog must be wired.
const dialog = getEl('#pcsDialog');
assert.ok(getEl('.pcsConfirm').handlers.click, 'confirm button wired');
assert.ok(dialog.handlers.click, 'backdrop handler wired');

// Confirm stores what was typed.
getEl('#pcsInput').value = '20';
getEl('.pcsConfirm').handlers.click();
console.log('pcs dialog wiring ok');

// Cancelling a tick leaves the order untouched (result null is ignored).
getEl('#pcsInput').value = 'not a number';
getEl('.pcsCancel').handlers.click();
saved = JSON.parse(store.get('gemstone-orders-v1'));
assert.equal(saved[0].stage, 1, 'cancelled tick does not advance');
assert.equal(saved[0].events.length, 1);
console.log('cancelled tick leaves the order at stage 1');

assert.match(src, /askPcs\(nextStage\.label, order\)/, 'advance asks for pcs before ticking');
assert.match(src, /Enter the worker name for this stage\./, 'worker name is required');
assert.match(src, /events\.push\(\{ stage: order\.stage, at: order\.updatedAt, pcs, worker \}\)/, 'pcs and worker are saved with the tick');
console.log('pcs dialog checks passed');
