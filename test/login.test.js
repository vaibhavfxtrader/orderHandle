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

// The owner sets Ravi's mode in the staff menu: View, Edit or Not approved.
getEl('#ownerBtn').handlers.click();
assert.equal(getEl('#staffMenu').hidden, false, 'staff menu opens for the owner');
const staffList = getEl('#staffList');
const raviRow = staffList.children.find((row) => row.children.some((c) => c.textContent === 'Ravi'));
const modeSelect = raviRow?.children?.[1];
assert.ok(modeSelect, 'Ravi appears in the staff list with a mode selector');
assert.equal(modeSelect.value, 'pending', 'a new name starts not approved');
const options = modeSelect.children.map((o) => o.value);
assert.deepEqual(options, ['pending', 'view', 'edit'], 'pending, view and edit are the choices');
modeSelect.value = 'view';
modeSelect.handlers.change();
assert.equal(JSON.parse(store.get('gemstone-staff-approvals')).Ravi, 'view', 'view mode saved on device');
console.log('owner sets a staff member to view mode');
getEl('#logoutBtn').handlers.click();

// 5. Now the approved staff member signs in: orders open, but view mode cannot edit.
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Ravi' : n === 'password' ? 'ravi-pass' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(getEl('#appView').hidden, false, 'approved staff open the orders');
assert.equal(getEl('#newOrderBtn').hidden, true, 'view-mode staff do not get the new order button');
assert.equal(getEl('#pendingView').hidden, true, 'no waiting screen for approved staff');
assert.equal(getEl('#loginView').hidden, true, 'login hidden after sign in');
assert.equal(getEl('#logoutBtn').hidden, false, 'sign out shown after sign in');
assert.equal(getEl('#ownerBtn').hidden, true, 'staff do not see the staff button');
assert.match(getEl('#whoNote').textContent, /view mode/);
console.log('approved view-mode staff sign in opens the orders read-only');

// 5b. The owner switches Ravi to edit mode: now adding orders is allowed.
getEl('#logoutBtn').handlers.click();
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Owner' : n === 'password' ? 'owner-pass' : n === 'isOwner' ? 'on' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
const editSelect = getEl('#staffList').children
  .find((row) => row.children.some((c) => c.textContent === 'Ravi'))
  .children[1];
editSelect.value = 'edit';
editSelect.handlers.change();
assert.equal(JSON.parse(store.get('gemstone-staff-approvals')).Ravi, 'edit', 'edit mode saved on device');
getEl('#logoutBtn').handlers.click();
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Ravi' : n === 'password' ? 'ravi-pass' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(getEl('#newOrderBtn').hidden, false, 'edit-mode staff get the new order button');
assert.match(getEl('#whoNote').textContent, /edit mode/);
console.log('edit-mode staff can add orders');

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

// 9. The first sign-in sets that name's password on the device; a wrong one is refused.
getEl('#logoutBtn').handlers.click();
globalThis.FormData = class {
  get(n) {
    return n === 'username' ? 'Ravi' : n === 'password' ? 'wrong-pass' : null;
  }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.match(getEl('#loginError').textContent, /wrong password/i);
assert.equal(getEl('#appView').hidden, true, 'wrong password does not sign in');
assert.equal(store.get('gemstone-login-name'), undefined, 'wrong password leaves you signed out');
console.log('wrong password is refused');

// The stored password is a digest, never the plain text.
const passwords = store.get('gemstone-staff-passwords');
assert.ok(passwords && !passwords.includes('ravi-pass'), 'password stored as a digest');

// Correct password signs in again.
globalThis.FormData = class {
  get(n) { return n === 'username' ? 'Ravi' : n === 'password' ? 'ravi-pass' : null; }
};
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(getEl('#appView').hidden, false, 'correct password signs in');
console.log('correct password signs in');

// 10. Guard: the page must not render order data before the sign-in check,
// and the new-order form refuses to open without a signed-in edit account.
getEl('#logoutBtn').handlers.click();
assert.match(src, /applyLogin\(\);/, 'login must be applied on load');
assert.match(src, /if \(signedIn\)/, 'signed-in check present');
assert.match(src, /view === 'new' && !canEditNow\(\)/, 'new-order view is gated on edit rights');
getEl('#newOrderBtn').handlers.click();
assert.equal(getEl('#newView').hidden, true, 'order form does not open while signed out');
console.log('order form is blocked without sign-in');

console.log('all login checks passed');
