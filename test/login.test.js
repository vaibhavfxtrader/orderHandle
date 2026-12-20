// Login behaviour for the GitHub Pages build: it starts on sign-in only (no
// public account creation), signs in provisioned users, and lets the owner
// change/remove staff while staff permissions remain enforced. The sandbox uses
// localhost to explicitly exercise the legacy local-mode test adapter.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

const OWNER_EMAIL = 'vaibhavaiwebsite@gmail.com';
const OWNER_PASSWORD = 'test-owner-password';
const RAVI = 'ravi@example.com';

// 1. Markup has the login view, email + password and sign-out button, and no
// owner checkbox.
assert.ok(html.includes('id="loginView"'), 'missing login view');
assert.ok(html.includes('id="loginForm"'), 'missing login form');
assert.ok(html.includes('name="username"'), 'missing email input');
assert.ok(html.includes('type="email"'), 'email input should be type email');
assert.ok(html.includes('name="password"'), 'missing password input');
assert.ok(!html.includes('name="isOwner"'), 'owner checkbox should be removed');
assert.ok(html.includes('id="pendingView"'), 'missing pending approval view');
assert.ok(html.includes('id="logoutBtn"'), 'missing sign out button');
assert.ok(html.includes('id="addStaffForm"'), 'missing create staff login form');
assert.ok(/name="canCreate"[^>]*checked/.test(html), 'add-order permission should be ticked by default');
assert.ok(!html.includes('signupForm'), 'public account-creation form is absent');
assert.ok(!html.includes('showSignupBtn'), 'public account-creation button is absent');
assert.ok(!src.includes('auth.signUp'), 'the Pages app cannot create public Supabase accounts');
const pagesConfig = fs.readFileSync(new URL('../docs/config.js', import.meta.url), 'utf8');
const hasPagesUrl = /url:\s*"https:\/\/[^"]+\.supabase\.co"/.test(pagesConfig);
const hasAnonKey = /anonKey:\s*"[^"]+"/.test(pagesConfig);
assert.equal(hasPagesUrl, true, 'provided Supabase project URL is configured');
if (!hasAnonKey) assert.match(pagesConfig, /anonKey:\s*""/, 'missing anon key is explicit and never guessed');
assert.ok(html.includes('id="connectionNote"'), 'shared connection status is visible');
assert.ok(html.includes('id="legacyExportBtn"'), 'legacy device data can be exported for migration');
assert.match(src, /const backup = JSON\.parse\(await file\.text\(\)\);\s*const sourceOrders = Array\.isArray\(backup\) \? backup : backup\?\.orders;/, 'computer data.json import is supported');
assert.match(src, /for \(const incoming of missing\)/, 'orders from the backup are written to shared storage');
assert.match(src, /window\.supabase\?\.createClient/, 'missing Supabase client gives a useful setup failure');
assert.match(src, /Shared sign-in is not configured/, 'missing cloud config does not pretend login succeeded');
assert.match(src, /window\.supabase\.createClient\(CONFIG\.url, CONFIG\.anonKey, \{\s*auth: \{ persistSession: true, autoRefreshToken: true, detectSessionInUrl: true \}/, 'phone login persists and refreshes sessions');
assert.match(src, /IS_PAGES_PRODUCTION[\s\S]*?github\.io/, 'published Pages build is detected');
assert.match(src, /if \(!USE_SUPABASE && !CAN_USE_LOCAL_ACCOUNTS\)/, 'published sign-in never uses device-local passwords');
assert.match(src, /orders = CAN_USE_LOCAL_ACCOUNTS \? migrateStageLayout\(loadOrders\(\)\) : \[\]/, 'published orders do not silently fall back to localStorage');
assert.match(src, /const sourceOrders = Array\.isArray\(backup\) \? backup : backup\?\.orders/, 'import accepts the computer data.json order format');
assert.match(src, /createdAt: order\.createdAt \?\? order\.created_at/, 'import maps server order timestamps');


function makeEl(tag = 'div') {
  const node = {
    tagName: tag,
    children: [],
    hidden: false,
    disabled: false,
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
    querySelector(sel) {
      if (sel === 'button[type="submit"]') return getEl('#submitBtn');
      return makeEl();
    },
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

await import(new URL('../docs/app.js', import.meta.url));

function signIn(email, password) {
  globalThis.FormData = class {
    get(n) {
      if (n === 'username') return email;
      if (n === 'password') return password;
      return null;
    }
  };
  getEl('#loginForm').handlers.submit({ preventDefault() {}, target: makeEl('form') });
}

// 2. Signed out: login visible, orders hidden, no sign-out button.
assert.equal(getEl('#loginView').hidden, false, 'login view should show when signed out');
assert.equal(getEl('#appView').hidden, true, 'orders should be hidden when signed out');
assert.equal(getEl('#logoutBtn').hidden, true, 'sign out hidden when signed out');
console.log('starts on the sign-in screen');

// 3. The local adapter keeps legacy tests isolated from the published Pages
// origin; the actual shared Pages build is covered by the config guards below.
function digestPassword(password) {
  let hash = 5381;
  for (let i = 0; i < password.length; i++) hash = ((hash << 5) + hash + password.charCodeAt(i)) >>> 0;
  return `d1:${hash.toString(16)}`;
}
store.set('gemstone-owner-email', OWNER_EMAIL);
store.set('gemstone-staff-passwords', JSON.stringify({
  [OWNER_EMAIL]: digestPassword(OWNER_PASSWORD),
  [RAVI]: digestPassword('ravi-pass'),
}));
signIn(OWNER_EMAIL, OWNER_PASSWORD);
assert.equal(getEl('#appView').hidden, false, 'provisioned owner opens orders');
getEl('#logoutBtn').handlers.click();
signIn(RAVI, 'ravi-pass');
assert.equal(store.get('gemstone-login-name'), RAVI, 'email remembered on this device');
assert.equal(getEl('#pendingView').hidden, true, 'no waiting screen for staff');
assert.equal(getEl('#appView').hidden, false, 'orders open right away');
assert.equal(getEl('#newOrderBtn').hidden, true, 'view mode cannot add orders yet');
assert.match(getEl('#whoNote').textContent, /view mode/);
assert.equal(JSON.parse(store.get('gemstone-staff-approvals'))[RAVI], 'view', 'new email starts in view mode');
console.log('staff sign in needs no approval (view mode)');
// Published builds are guarded separately from this local test-only adapter.
assert.match(src, /IS_PAGES_PRODUCTION[\s\S]*?github\.io/, 'published Pages build is detected');
assert.match(src, /CAN_USE_LOCAL_ACCOUNTS = !IS_PAGES_PRODUCTION && window\.location\?\.hostname === 'localhost'/, 'local test accounts are restricted to localhost');
assert.match(src, /if \(!USE_SUPABASE && !CAN_USE_LOCAL_ACCOUNTS\)/, 'published sign-in never uses device-local passwords');
assert.match(src, /orders = CAN_USE_LOCAL_ACCOUNTS \? migrateStageLayout\(loadOrders\(\)\) : \[\]/, 'published orders do not silently fall back to localStorage');

// The owner password is fixed: a wrong one is refused.
getEl('#logoutBtn').handlers.click();
signIn(OWNER_EMAIL, 'not-the-password');
assert.match(getEl('#loginError').textContent, /wrong email or password/i);
assert.equal(getEl('#appView').hidden, true, 'wrong owner password does not sign in');
signIn(OWNER_EMAIL, OWNER_PASSWORD);
console.log('wrong owner password is refused');

// The owner sets Ravi's mode in the staff menu: View, Edit or Not approved.
getEl('#ownerBtn').handlers.click();
assert.equal(getEl('#staffMenu').hidden, false, 'staff menu opens for the owner');
const staffList = getEl('#staffList');
const raviRow = staffList.children.find((row) => row.children.some((c) => c.textContent === RAVI));
const modeSelect = raviRow?.children?.[1];
assert.ok(modeSelect, 'Ravi appears in the staff list with a mode selector');
assert.equal(modeSelect.value, 'view', 'a new email starts in view mode');
const options = modeSelect.children.map((o) => o.value);
assert.deepEqual(options, ['pending', 'view', 'edit'], 'pending, view and edit are the choices');
modeSelect.value = 'view';
modeSelect.handlers.change();
assert.equal(JSON.parse(store.get('gemstone-staff-approvals'))[RAVI], 'view', 'view mode saved on device');
console.log('owner sets a staff member to view mode');
getEl('#logoutBtn').handlers.click();

// 5. Now the approved staff member signs in: orders open, but view mode cannot edit.
signIn(RAVI, 'ravi-pass');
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
signIn(OWNER_EMAIL, OWNER_PASSWORD);
const editSelect = getEl('#staffList').children
  .find((row) => row.children.some((c) => c.textContent === RAVI))
  .children[1];
editSelect.value = 'edit';
editSelect.handlers.change();
assert.equal(JSON.parse(store.get('gemstone-staff-approvals'))[RAVI], 'edit', 'edit mode saved on device');
getEl('#logoutBtn').handlers.click();
signIn(RAVI, 'ravi-pass');
assert.equal(getEl('#newOrderBtn').hidden, false, 'edit-mode staff get the new order button');
assert.match(getEl('#whoNote').textContent, /edit mode/);
console.log('edit-mode staff can add orders');

// 5c. The owner creates a NEW staff login (email + password) with the add-order
// permission ticked; the staff member can sign in right away and add orders.
const PRIYA = 'priya@example.com';
function submitStaffForm(email, password, canCreate) {
  globalThis.FormData = class {
    get(n) {
      if (n === 'username') return email;
      if (n === 'password') return password;
      if (n === 'canCreate') return canCreate ? 'on' : null;
      return null;
    }
  };
  const form = makeEl('form');
  getEl('#addStaffForm').handlers.submit({ preventDefault() {}, target: form });
}
getEl('#logoutBtn').handlers.click();
signIn(OWNER_EMAIL, OWNER_PASSWORD);
submitStaffForm(PRIYA, 'priya-pass', true);
assert.equal(getEl('#staffError').textContent, '', 'no error creating staff login');
const priyaRow = getEl('#staffList').children.find((row) => row.children.some((c) => c.textContent === PRIYA));
assert.ok(priyaRow, 'new staff login is listed');
assert.equal(priyaRow.children[1].value, 'edit', 'add-order staff start with edit mode');
// A duplicate email is refused.
submitStaffForm(PRIYA, 'another-pass', true);
assert.match(getEl('#staffError').textContent, /already has a staff login/i);
assert.equal(JSON.parse(store.get('gemstone-staff-approvals'))[PRIYA], 'edit', 'existing permissions unchanged');
getEl('#logoutBtn').handlers.click();
signIn(PRIYA, 'priya-pass');
assert.equal(getEl('#appView').hidden, false, 'new staff sign in opens orders');
assert.equal(getEl('#pendingView').hidden, true, 'new staff do not wait for approval');
assert.equal(getEl('#newOrderBtn').hidden, false, 'new staff can add orders');
assert.match(getEl('#whoNote').textContent, /edit mode/);
assert.equal(getEl('#ownerBtn').hidden, true, 'staff do not see the staff button');
console.log('owner creates staff login; staff sign in and can add orders');

// 5d. The owner removes a staff member: they are signed out and cannot open orders.
getEl('#logoutBtn').handlers.click();
signIn(OWNER_EMAIL, OWNER_PASSWORD);
getEl('#ownerBtn').handlers.click();
const removeRow = getEl('#staffList').children.find((row) => row.children.some((c) => c.textContent === PRIYA));
const removeBtn = removeRow?.children?.find((c) => c.className === 'link removeStaff');
assert.ok(removeBtn, 'each staff row has a Remove button');
removeBtn.handlers.click();
assert.ok(!(PRIYA in JSON.parse(store.get('gemstone-staff-approvals'))), 'staff removed from the list');
// The password digest stays, so the removed email cannot sign in with its old password.
assert.ok(PRIYA in JSON.parse(store.get('gemstone-staff-passwords')), 'removed password digest kept');
assert.ok(!getEl('#staffList').children.some((row) => row.children.some((c) => c.textContent === PRIYA)), 'row gone from the list');
// Re-adding a removed email is refused (use a different email).
submitStaffForm(PRIYA, 'new-pass', true);
assert.match(getEl('#staffError').textContent, /removed earlier/i);
getEl('#logoutBtn').handlers.click();
// The removed staff member cannot sign in with the old password...
signIn(PRIYA, 'wrong-pass');
assert.equal(getEl('#appView').hidden, true, 'removed staff do not open orders');
// ...and even the right old password leaves them on the removed screen.
signIn(PRIYA, 'priya-pass');
assert.equal(getEl('#appView').hidden, true, 'removed staff stay out with the right old password');
assert.equal(getEl('#pendingView').hidden, false, 'removed staff see the account-not-active screen');
assert.match(getEl('#pendingNote').textContent, /removed/i);
getEl('#pendingLogoutBtn').handlers.click();
console.log('owner removes staff; removed staff cannot sign in');

// 6. Signing out returns to the login screen and forgets the session.
getEl('#logoutBtn').handlers.click();
assert.equal(store.get('gemstone-login-name'), undefined, 'session cleared on sign out');
assert.equal(getEl('#loginView').hidden, false, 'back to login screen');
assert.equal(getEl('#appView').hidden, true, 'orders hidden again');
console.log('signing out returns to the login screen');

// 7. A blank email is refused, and so is a malformed one.
signIn('   ', 'some-pass');
assert.match(getEl('#loginError').textContent, /enter your email/i);
assert.equal(getEl('#appView').hidden, true, 'blank email does not sign in');
signIn('ravi', 'some-pass');
assert.match(getEl('#loginError').textContent, /valid email/i);
assert.equal(getEl('#appView').hidden, true, 'malformed email does not sign in');
console.log('blank and malformed email are refused');

// 8. A missing password is refused.
signIn(RAVI, '');
assert.match(getEl('#loginError').textContent, /enter your password/i);
assert.equal(getEl('#appView').hidden, true, 'no password does not sign in');
console.log('missing password is refused');

// 9. A wrong password is refused; the stored password is a digest, not plain text.
signIn(RAVI, 'wrong-pass');
assert.match(getEl('#loginError').textContent, /wrong email or password/i);
assert.equal(getEl('#appView').hidden, true, 'wrong password does not sign in');
const passwords = store.get('gemstone-staff-passwords');
assert.ok(passwords && !passwords.includes('ravi-pass'), 'password stored as a digest');
assert.equal(getEl('#loginForm').children.length, 0, 'no signup controls appear in the sign-in form');
console.log('wrong password is refused');

// Correct password signs in again.
signIn(RAVI, 'ravi-pass');
assert.equal(getEl('#appView').hidden, false, 'correct password signs in');
console.log('correct password signs in');

// 10. Guard: the page must not render order data before the sign-in check,
// and the new-order form refuses to open without a signed-in edit account.
getEl('#logoutBtn').handlers.click();
assert.match(src, /applyLogin\(\);/, 'login must be applied on load');
assert.match(src, /if \(signedIn\)/, 'signed-in check present');
assert.match(src, /view === 'new' && !canAddNow\(\)/, 'new-order view is gated on create permission');
getEl('#newOrderBtn').handlers.click();
assert.equal(getEl('#newView').hidden, true, 'order form does not open while signed out');
console.log('order form is blocked without sign-in');

console.log('all login checks passed');
