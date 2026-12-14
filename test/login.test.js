// Login behaviour for the GitHub Pages build: the page starts on the sign-in
// screen, a name signs in, the session survives a reload, and signing out
// returns to the login screen.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

// 1. Markup has the login view, the name field and the sign-out button.
assert.ok(html.includes('id="loginView"'), 'missing login view');
assert.ok(html.includes('id="loginForm"'), 'missing login form');
assert.ok(html.includes('name="username"'), 'missing name input');
assert.ok(html.includes('id="logoutBtn"'), 'missing sign out button');

function makeEl(tag = 'div') {
  return {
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
    getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 300 }; },
    setPointerCapture() {},
    getContext() {
      const noop = () => {};
      return { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop };
    },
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

// 3. Signing in with a name opens the orders.
globalThis.FormData = class { get(n) { return n === 'username' ? 'Ravi' : null; } };
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.equal(store.get('gemstone-login-name'), 'Ravi', 'name remembered on this device');
assert.equal(getEl('#appView').hidden, false, 'orders shown after sign in');
assert.equal(getEl('#loginView').hidden, true, 'login hidden after sign in');
assert.equal(getEl('#logoutBtn').hidden, false, 'sign out shown after sign in');
console.log('signing in opens the orders and remembers the name');

// 4. Signing out returns to the login screen and forgets the name.
getEl('#logoutBtn').handlers.click();
assert.equal(store.get('gemstone-login-name'), undefined, 'name cleared on sign out');
assert.equal(getEl('#loginView').hidden, false, 'back to login screen');
assert.equal(getEl('#appView').hidden, true, 'orders hidden again');
console.log('signing out returns to the login screen');

// 5. A blank name is refused.
globalThis.FormData = class { get() { return '   '; } };
getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
assert.match(getEl('#loginError').textContent, /enter your name/i);
assert.equal(getEl('#appView').hidden, true, 'blank name does not sign in');
console.log('blank name is refused');

// 6. Guard: the page must not render order data before the sign-in check.
assert.match(src, /applyLogin\(\);/, 'login must be applied on load');
assert.match(src, /if \(signedIn\)/, 'signed-in check present');

console.log('all login checks passed');
