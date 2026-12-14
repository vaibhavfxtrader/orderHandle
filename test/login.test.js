// Login behaviour for the GitHub Pages build: the page starts on the sign-in
// screen, name + password signs in, staff need the owner's approval on this
// device before orders open, the session survives a reload, and signing out
// returns to the login screen.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

// 1. Markup has the login view, name + password, owner flag and sign-out button.
assert.ok(html.includes('id="loginView"'), 'missing login view');
assert.ok(html.includes('id="loginForm"'), 'missing login form');
assert.ok(html.includes('name="username"'), 'missing name input');
assert.ok(html.includes('name="password"'), 'missing password input');
assert.ok(html.includes('name="isOwner"'), 'missing owner toggle');
assert.ok(html.includes('id="pendingView"'), 'missing pending approval view');
assert.ok(html.includes('id="logoutBtn"'), 'missing sign out button');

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
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    style: {},
    append(...kids) { node.children.push(...kids); },
    appendChild(kid) { node.children.push(kid); return kid; },
    replaceChildren(...kids) { node.children = kids; },
    cloneNode() { return makeEl(tag); },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    setAttribute() {},
    querySelector() { return makeEl(); },
    remove() {},
    click() {},
    focus() {},
    select() {},
    reset() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 300 }; },
    setPointerCapture() {},
    getContext() {
      const noop = () => {};
      return { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop };
    },
  };
  return node;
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

globalThis.document = { querySelector: getEl, querySelectorAll: () => [], createElement: makeEl };
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { scrollTo() {} };
globalThis.confirm = () => true;
globalThis.alert = () => {};

await import(new URL('../docs/app.js', import.meta.url));

// 2. Signed out: login visible, orders hidden, no sign-out button.
assert.equal(getEl('#loginView').hidden, false, 'login view should show when signed out');
assert.equal(getEl('#appView').hidden, true, 'orders should be hidden when signed out');
assert.equal(getEl('#logoutBtn').hidden, true, 'sign out hidden when signed out');
console.log('starts on the sign-in screen');

// 3. Staff signing in with name + password still wait for owner approval.
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Ravi' : n === 'password' ? 'ravi-pass' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(store.get('gemstone-login-name'), 'Ravi', 'name remembered on this device');
assert.equal(getEl('#pendingView').hidden, false, 'unapproved staff see the waiting screen');
assert.equal(getEl('#appView').hidden, true, 'orders stay hidden until the owner approves');
assert.equal(getEl('#pendingLogoutBtn').hidden, false, 'pending screen has sign out');
console.log('staff sign in waits for owner approval');

// 4. The owner signs in on this device and approves Ravi in Staff & permissions.
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Owner' : n === 'password' ? 'owner-pass' : n === 'isOwner' ? 'on' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(store.get('gemstone-owner'), '1', 'owner remembered on this device');
assert.equal(getEl('#appView').hidden, false, 'owner opens the orders');
assert.equal(getEl('#ownerBtn').hidden, false, 'owner sees the staff button');
console.log('owner sign in opens the orders');

// The owner approves Ravi using the staff checkbox in the menu.
getEl('#ownerBtn').handlers.click();
assert.equal(getEl('#staffMenu').hidden, false, 'staff menu opens for the owner');
const staffList = getEl('#staffList');
const raviRow = staffList.children.find((row) => row.children.some((c) => c.textContent === 'Ravi'));
const raviBox = raviRow?.children?.[0];
assert.ok(raviBox, 'Ravi appears in the staff list');
assert.equal(raviBox.checked, false, 'Ravi starts unapproved');
raviBox.checked = true;
raviBox.handlers.change();
assert.equal(JSON.parse(store.get('gemstone-staff-approvals')).Ravi, true, 'approval saved on device');
console.log('owner approves a staff member');
getEl('#logoutBtn').handlers.click();

// 5. Now the approved staff member signs in: orders open.
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Ravi' : n === 'password' ? 'ravi-pass' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(getEl('#appView').hidden, false, 'approved staff open the orders');
assert.equal(getEl('#pendingView').hidden, true, 'no waiting screen for approved staff');
assert.equal(getEl('#loginView').hidden, true, 'login hidden after sign in');
assert.equal(getEl('#logoutBtn').hidden, false, 'sign out shown after sign in');
assert.equal(getEl('#ownerBtn').hidden, true, 'staff do not see the staff button');
console.log('approved staff sign in opens the orders');

// 6. Signing out returns to the login screen and forgets the name.
getEl('#logoutBtn').handlers.click();
assert.equal(store.get('gemstone-login-name'), undefined, 'name cleared on sign out');
assert.equal(getEl('#loginView').hidden, false, 'back to login screen');
assert.equal(getEl('#appView').hidden, true, 'orders hidden again');
console.log('signing out returns to the login screen');

// 7. A blank name is refused.
globalThis.FormData = class { get() { return '   '; } };
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.match(getEl('#loginError').textContent, /enter your name/i);
assert.equal(getEl('#appView').hidden, true, 'blank name does not sign in');
console.log('blank name is refused');

// 8. A missing password is refused.
globalThis.FormData = class { get(n) { return n === 'username' ? 'Ravi' : null; } };
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.match(getEl('#loginError').textContent, /enter your password/i);
assert.equal(getEl('#appView').hidden, true, 'no password does not sign in');
console.log('missing password is refused');

// 9. Guard: the page must not render order data before the sign-in check.
assert.match(src, /applyLogin\(\);/, 'login must be applied on load');
assert.match(src, /if \(signedIn\)/, 'signed-in check present');

console.log('all login checks passed');
