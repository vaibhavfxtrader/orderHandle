const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'mm', label: 'MM' },
  { key: 'israil', label: 'Israil' },
  { key: 'girdle', label: 'Gridle' },
  { key: 'ready', label: 'Ready' },
];

const STORAGE_KEY = 'gemstone-orders-v1';
const LOGIN_KEY = 'gemstone-login-name';
// Staff approvals live on this device: the owner ticks who may open the orders.
const STAFF_KEY = 'gemstone-staff-approvals';
const OWNER_KEY = 'gemstone-owner';
// Passwords for accounts created on this device (a digest, never plain text).
const PASS_KEY = 'gemstone-staff-passwords';
// The owner's fixed account for the static Pages build. Signing in with these
// credentials gives the owner role; everyone else is staff until approved.
const OWNER_EMAIL = 'vaibhavaiwebsite@gmail.com';
const OWNER_PASSWORD = 'admin123@Ji';
// Orders saved before the Raw cutting stage used the old five-step numbering.
const STORAGE_LAYOUT_KEY = 'gemstone-orders-stages';

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

// ---------- storage ----------

function loadOrders() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Before Raw cutting was added, stage 2 meant "MM done". Shift those orders
// up one step so the tick track keeps pointing at the right work.
function migrateStageLayout(list) {
  if (localStorage.getItem(STORAGE_LAYOUT_KEY) === String(STAGES.length)) return list;
  const migrated = list.map((order) => {
    if (order.stage <= 1) return order;
    return {
      ...order,
      stage: Math.min(order.stage + 1, STAGES.length),
      events: order.events.map((ev) => ({ ...ev, stage: ev.stage === 1 ? 1 : Math.min(ev.stage + 1, STAGES.length) })),
    };
  });
  saveOrders(migrated);
  localStorage.setItem(STORAGE_LAYOUT_KEY, String(STAGES.length));
  return migrated;
}

let orders = migrateStageLayout(loadOrders());

// The order list is shared by owner and staff on this device: whenever it changes
// — here, in another tab, or when a different person signs in — every view redraws
// from the same stored list. No per-user copy of the orders exists.
function refreshOrders() {
  orders = migrateStageLayout(loadOrders());
  if (!$('#appView').hidden) renderOrders();
}
// Optional hooks: the app also runs in a minimal test sandbox without them.
if (typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key === STORAGE_KEY) refreshOrders();
  });
}
if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshOrders();
  });
}

// Resolves with the piece count for the stage, or null if cancelled.
// Defaults to the previous stage's count so only changes need typing.
let pcsResolve = null;
function askPcs(stageLabel, order) {
  const previous = [...order.events].reverse().find((ev) => Number.isInteger(ev.pcs));
  const suggestion = previous ? previous.pcs : totalPcs(order);
  $('#pcsTitle').textContent = `Moving to ${stageLabel}`;
  $('#pcsHint').textContent = `How many pcs came out at ${stageLabel}?`;
  $('#pcsInput').value = suggestion;
  $('#workerInput').value = localStorage.getItem('gemstone-worker-name') ?? '';
  $('#pcsError').textContent = '';
  $('#pcsDialog').hidden = false;
  $('#pcsInput').focus();
  $('#pcsInput').select?.();
  return new Promise((resolve) => {
    pcsResolve = resolve;
  });
}

function closePcsDialog(result) {
  if (!pcsResolve) return;
  const done = pcsResolve;
  pcsResolve = null;
  $('#pcsDialog').hidden = true;
  done(result);
}

function confirmPcs() {
  const value = $('#pcsInput').value.trim();
  const pcs = Number(value);
  if (value === '' || !Number.isInteger(pcs) || pcs < 0) {
    $('#pcsError').textContent = 'Enter a whole number of pcs (0 or more).';
    return;
  }
  const worker = $('#workerInput').value.trim();
  if (!worker) {
    $('#pcsError').textContent = 'Enter the worker name for this stage.';
    $('#workerInput').focus();
    return;
  }
  localStorage.setItem('gemstone-worker-name', worker.slice(0, 80));
  closePcsDialog({ pcs, worker: worker.slice(0, 80) });
}

$('.pcsConfirm').addEventListener('click', confirmPcs);
$('.pcsCancel').addEventListener('click', () => closePcsDialog(null));
document.querySelectorAll('.pcsStep').forEach((btn) =>
  btn.addEventListener('click', () => {
    const input = $('#pcsInput');
    const next = Math.max(0, (Number(input.value) || 0) + Number(btn.dataset.step));
    input.value = next;
  })
);
$('#pcsInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    confirmPcs();
  }
});
$('#pcsDialog').addEventListener('click', (e) => {
  if (e.target.id === 'pcsDialog') closePcsDialog(null);
});

function saveOrders(orders) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  localStorage.setItem(STORAGE_LAYOUT_KEY, String(STAGES.length));
}

function nextOrderNo() {
  const highest = orders.reduce((max, o) => Math.max(max, Number(String(o.orderNo).replace(/\D/g, '')) || 0), 0);
  return `ORD-${String(highest + 1).padStart(4, '0')}`;
}

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

const totalPcs = (order) => order.lines.reduce((sum, l) => sum + l.pcs, 0);

// Older orders stored one size for the whole order; newer ones keep size per line.
const lineSize = (order, line) => line.size ?? order.size ?? '';
const orderSizes = (order) => [...new Set(order.lines.map((l) => lineSize(order, l)).filter(Boolean))];

// ---------- views ----------

function show(view) {
  // Orders can only be added after a password sign-in with edit rights.
  if (view === 'new' && !canEditNow()) return;
  $('#appView').hidden = view !== 'app';
  $('#newView').hidden = view !== 'new';
  document.querySelectorAll('.tab').forEach((tab) => {
    const active = (tab.dataset.tab === 'new') === (view === 'new') && tab.dataset.tab !== 'more';
    tab.classList.toggle('active', active);
  });
  window.scrollTo({ top: 0, behavior: 'auto' });
  if (view === 'app') renderOrders();
}

// Phone bottom bar: Orders / New order / More.
document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    if (tab.dataset.tab === 'new') $('#newOrderBtn').click();
    else if (tab.dataset.tab === 'more') openSheet();
    else show('app');
  })
);

function openSheet() {
  $('#moreMenu').hidden = false;
  document.querySelector('[data-tab="more"]').setAttribute('aria-expanded', 'true');
}

function closeSheet() {
  $('#moreMenu').hidden = true;
  document.querySelector('[data-tab="more"]').setAttribute('aria-expanded', 'false');
}

document.querySelectorAll('[data-sheet]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const action = btn.dataset.sheet;
    if (action === 'export') $('#exportBtn').click();
    else if (action === 'import') $('#importFile').click();
    closeSheet();
  })
);

// Tapping the dimmed backdrop closes the sheet.
$('#moreMenu').addEventListener('click', (e) => {
  if (e.target.id === 'moreMenu') closeSheet();
});

// ---------- fancy shape drawer ----------
// dpp (device pixel ratio) scales the canvas so strokes stay crisp on phones.
const DRAW_SIZE = 300;
const drawState = { row: null, strokes: [], current: null };

function canvasCtx() {
  const canvas = $('#drawCanvas');
  canvas.width = DRAW_SIZE;
  canvas.height = DRAW_SIZE;
  return canvas.getContext('2d');
}

function redrawCanvas() {
  const ctx = canvasCtx();
  ctx.fillStyle = '#1e2923';
  ctx.fillRect(0, 0, DRAW_SIZE, DRAW_SIZE);
  // Faint guide cross, so the sketch has a centre to size against.
  ctx.strokeStyle = '#2c3b32';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(DRAW_SIZE / 2, 0);
  ctx.lineTo(DRAW_SIZE / 2, DRAW_SIZE);
  ctx.moveTo(0, DRAW_SIZE / 2);
  ctx.lineTo(DRAW_SIZE, DRAW_SIZE / 2);
  ctx.stroke();

  ctx.strokeStyle = '#39b87a';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of drawState.strokes) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(stroke[0][0], stroke[0][1]);
    for (const [x, y] of stroke.slice(1)) ctx.lineTo(x, y);
    ctx.stroke();
  }
}

function canvasPoint(event) {
  const canvas = $('#drawCanvas');
  const rect = canvas.getBoundingClientRect();
  const scaleX = DRAW_SIZE / (rect.width || DRAW_SIZE);
  const scaleY = DRAW_SIZE / (rect.height || DRAW_SIZE);
  return [
    Math.round((event.clientX - rect.left) * scaleX),
    Math.round((event.clientY - rect.top) * scaleY),
  ];
}

function openDrawer(row) {
  drawState.row = row;
  drawState.strokes = row.fancy && Array.isArray(row.fancy.strokes) ? row.fancy.strokes.map((s) => s.map((p) => [...p])) : [];
  drawState.current = null;
  $('#drawSize').value = row.fancy?.size ?? row.querySelector('.size').value ?? '';
  redrawCanvas();
  $('#drawDialog').hidden = false;
}

function closeDrawer() {
  drawState.row = null;
  drawState.strokes = [];
  drawState.current = null;
  $('#drawDialog').hidden = true;
}

function saveDrawing() {
  const row = drawState.row;
  if (!row) return;
  const strokes = drawState.strokes.filter((s) => s.length >= 2);
  const size = $('#drawSize').value.trim().slice(0, 40);
  if (strokes.length === 0) {
    row.fancy = null;
  } else {
    row.fancy = { size, strokes };
    // The drawing's size fills the line's size box when it is still empty.
    if (size && !row.querySelector('.size').value.trim()) row.querySelector('.size').value = size;
  }
  renderLineCanvas(row);
  closeDrawer();
}

function drawFancyPreview(canvas, strokes) {
  const size = 120;
  canvas.width = size;
  canvas.height = size;
  canvas.className = 'fancyCanvas';
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1e2923';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#39b87a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const k = size / DRAW_SIZE;
  for (const stroke of strokes) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(stroke[0][0] * k, stroke[0][1] * k);
    for (const [x, y] of stroke.slice(1)) ctx.lineTo(x * k, y * k);
    ctx.stroke();
  }
}

function renderLineCanvas(row) {
  const canvas = row.querySelector('.lineCanvas');
  if (!canvas) return;
  if (!row.fancy) {
    canvas.hidden = true;
    return;
  }
  canvas.hidden = false;
  canvas.width = 120;
  canvas.height = 120;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1e2923';
  ctx.fillRect(0, 0, 120, 120);
  ctx.strokeStyle = '#39b87a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const k = 120 / DRAW_SIZE;
  for (const stroke of row.fancy.strokes) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(stroke[0][0] * k, stroke[0][1] * k);
    for (const [x, y] of stroke.slice(1)) ctx.lineTo(x * k, y * k);
    ctx.stroke();
  }
}

let drawing = false;
const drawCanvasEl = $('#drawCanvas');
drawCanvasEl.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  drawing = true;
  drawState.current = [canvasPoint(e)];
  drawState.strokes.push(drawState.current);
  drawCanvasEl.setPointerCapture?.(e.pointerId);
});
drawCanvasEl.addEventListener('pointermove', (e) => {
  if (!drawing || !drawState.current) return;
  e.preventDefault();
  drawState.current.push(canvasPoint(e));
  redrawCanvas();
});
const endStroke = () => {
  if (!drawing) return;
  drawing = false;
  // Drop taps that made no line.
  if (drawState.current && drawState.current.length < 2) drawState.strokes.pop();
  drawState.current = null;
};
drawCanvasEl.addEventListener('pointerup', endStroke);
drawCanvasEl.addEventListener('pointerleave', endStroke);
drawCanvasEl.addEventListener('pointercancel', endStroke);

document.querySelectorAll('[data-draw]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const action = btn.dataset.draw;
    if (action === 'clear') {
      drawState.strokes = [];
      redrawCanvas();
    } else if (action === 'undo') {
      drawState.strokes.pop();
      redrawCanvas();
    } else if (action === 'save') {
      saveDrawing();
    } else if (action === 'cancel') {
      closeDrawer();
    }
  })
);
$('#drawDialog').addEventListener('click', (e) => {
  if (e.target.id === 'drawDialog') closeDrawer();
});

function currentUser() {
  return (localStorage.getItem(LOGIN_KEY) ?? '').trim();
}

// Small DJB2-style digest so the password is not stored as plain text.
// This is an on-device check only; the Node app hashes passwords properly.
function digestPassword(password) {
  let h = 5381;
  for (let i = 0; i < password.length; i++) h = ((h << 5) + h + password.charCodeAt(i)) >>> 0;
  return `d1:${h.toString(16)}`;
}

function loadPasswords() {
  try {
    const raw = JSON.parse(localStorage.getItem(PASS_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function savePasswords(passwords) {
  localStorage.setItem(PASS_KEY, JSON.stringify(passwords));
}

// First sign-in for an email on this device sets its password. After that the
// same password is required, so another person cannot use the email.
function checkPassword(email, password) {
  const passwords = loadPasswords();
  if (!(email in passwords)) {
    passwords[email] = digestPassword(password);
    savePasswords(passwords);
    return true;
  }
  return passwords[email] === digestPassword(password);
}

function isOwner() {
  return localStorage.getItem(OWNER_KEY) === '1';
}

// Any email typed in is matched without case or surrounding spaces.
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();
const isOwnerEmail = (email) => normalizeEmail(email) === OWNER_EMAIL; 

function loadStaff() {
  try {
    const raw = JSON.parse(localStorage.getItem(STAFF_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function saveStaff(staff) {
  localStorage.setItem(STAFF_KEY, JSON.stringify(staff));
}

// The owner picks a mode for each name on this device:
// 'view' (read only) or 'edit' (can create orders and tick stages).
function staffMode(name) {
  if (!name) return null;
  const value = loadStaff()[name];
  if (value === 'view' || value === 'edit') return value;
  return value === true ? 'edit' : null;
}

function isApproved(name) {
  return Boolean(name) && staffMode(name) !== null;
}

function canEditNow() {
  const user = currentUser();
  return Boolean(user) && (isOwner() || staffMode(user) === 'edit');
}

function setSignedIn(name, owner) {
  if (name) localStorage.setItem(LOGIN_KEY, name);
  else localStorage.removeItem(LOGIN_KEY);
  if (owner) localStorage.setItem(OWNER_KEY, '1');
  else localStorage.removeItem(OWNER_KEY);
}

// A new email that signs in on this device needs no approval: it is approved
// straight away, in view mode (read only). The owner can make it Edit or
// remove it in Staff & permissions.
function rememberName(name) {
  const staff = loadStaff();
  if (!(name in staff)) {
    staff[name] = 'view';
    saveStaff(staff);
  }
}

// Emails the owner removed keep their password digest but are not in the staff
// list, so a correct old password gets them only as far as the inactive screen.
const REMOVED_KEY = 'gemstone-staff-removed';
function loadRemoved() {
  try {
    const raw = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
function isRemoved(email) {
  return loadRemoved().includes(email);
}

function applyLogin() {
  const user = currentUser();
  const owner = Boolean(user) && isOwner();
  const approved = owner || isApproved(user);
  const signedIn = Boolean(user) && approved;
  document.body.classList.toggle('signed-in', signedIn);
  $('#loginView').hidden = Boolean(user);
  $('#pendingView').hidden = !(user && !approved);
  $('#appView').hidden = !signedIn;
  $('#newView').hidden = true;
  $('#logoutBtn').hidden = !user;
  $('#ownerBtn').hidden = !owner;
  // Only the owner and edit-mode staff can add orders.
  $('#newOrderBtn').hidden = !canEditNow();
  if (user && !approved) {
    $('#pendingNote').textContent = `${user} has been removed or switched off by the owner.`;
  }
  if (signedIn) {
    const mode = owner ? 'owner · full access' : staffMode(user) === 'edit' ? 'edit mode' : 'view mode';
    $('#whoNote').textContent = `${user} · ${mode}`;
  }
}

$('#loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  const email = normalizeEmail(form.get('username'));
  const password = String(form.get('password') ?? '');
  if (!email) {
    $('#loginError').textContent = 'Enter your email to sign in.';
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    $('#loginError').textContent = 'Enter a valid email address.';
    return;
  }
  if (!password) {
    $('#loginError').textContent = 'Enter your password to sign in.';
    return;
  }
  // The owner is recognised by their own email + password; there is no box to tick.
  const owner = isOwnerEmail(email);
  if (owner) {
    if (password !== OWNER_PASSWORD) {
      $('#loginError').textContent = 'Wrong email or password.';
      return;
    }
    const staff = loadStaff();
    staff[email] = 'edit';
    saveStaff(staff);
  } else if (isRemoved(email)) {
    // Removed by the owner: correct password signs in to the account-not-active screen.
    if (!checkPassword(email, password)) {
      $('#loginError').textContent = 'Wrong email or password.';
      return;
    }
  } else {
    if (!checkPassword(email, password)) {
      $('#loginError').textContent = 'Wrong email or password.';
      return;
    }
    rememberName(email);
  }
  setSignedIn(email, owner);
  $('#loginError').textContent = '';
  e.target.reset();
  applyLogin();
  refreshOrders();
});

$('#logoutBtn').addEventListener('click', () => {
  setSignedIn(null);
  applyLogin();
});

$('#pendingLogoutBtn').addEventListener('click', () => {
  setSignedIn(null);
  applyLogin();
});

// ---------- owner: create staff logins and grant permissions on this device ----------

// The owner creates a staff login: records the password (as a digest) and the
// permissions, so the staff member can sign in right away.
$('#addStaffForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  const email = normalizeEmail(form.get('username'));
  const password = String(form.get('password') ?? '');
  const err = $('#staffError');
  err.textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    err.textContent = 'Enter a valid email address.';
    return;
  }
  if (password.length < 6) {
    err.textContent = 'Password must be at least 6 characters.';
    return;
  }
  if (isOwnerEmail(email)) {
    err.textContent = 'That email is the owner account.';
    return;
  }
  const staff = loadStaff();
  if (email in staff && staff[email] !== 'pending') {
    err.textContent = 'That email already has a staff login. Change its permissions below.';
    return;
  }
  const passwords = loadPasswords();
  if (isRemoved(email)) {
    err.textContent = 'This email was removed earlier. Use a different email.';
    return;
  }
  passwords[email] = digestPassword(password);
  savePasswords(passwords);
  staff[email] = form.get('canCreate') === 'on' ? 'edit' : 'view';
  saveStaff(staff);
  e.target.reset();
  renderStaff();
  applyLogin();
});

function renderStaff() {
  const list = $('#staffList');
  list.replaceChildren();
  const staff = loadStaff();
  // The owner always has full access, so only staff emails are listed.
  const names = Object.keys(staff)
    .filter((name) => !isOwnerEmail(name))
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) {
    list.append(el('p', 'muted', 'No staff logins yet.'));
    return;
  }
  for (const name of names) {
    const row = el('div', 'staffRow');
    row.append(el('span', null, name));
    const select = el('select', 'modeSelect');
    for (const [value, label] of [
      ['pending', 'Not approved'],
      ['view', 'View'],
      ['edit', 'Edit'],
    ]) {
      const option = el('option', null, label);
      option.value = value;
      select.append(option);
    }
    select.value = staff[name] === true ? 'edit' : staff[name];
    select.addEventListener('change', () => {
      const next = loadStaff();
      next[name] = select.value;
      saveStaff(next);
      applyLogin();
    });
    row.append(select);
    const remove = el('button', 'link removeStaff', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      if (!confirm(`Remove staff ${name}? They will no longer be able to open the orders.`)) return;
      const next = loadStaff();
      // Keep the password digest so the removed email cannot sign in again with
      // its old password. The owner can re-add it with a new password.
      delete next[name];
      saveStaff(next);
      const removed = loadRemoved();
      if (!removed.includes(name)) removed.push(name);
      localStorage.setItem(REMOVED_KEY, JSON.stringify(removed));
      if (currentUser() === name) setSignedIn(null);
      renderStaff();
      applyLogin();
    });
    row.append(remove);
    list.append(row);
  }
}

$('#ownerBtn').addEventListener('click', () => {
  renderStaff();
  $('#staffMenu').hidden = false;
});

document.querySelectorAll('[data-staff]').forEach((btn) =>
  btn.addEventListener('click', () => {
    $('#staffMenu').hidden = true;
  })
);
$('#staffMenu').addEventListener('click', (e) => {
  if (e.target.id === 'staffMenu') $('#staffMenu').hidden = true;
});

let searchTimer;
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(renderOrders, 150);
});
$('#stageFilter').addEventListener('change', renderOrders);

function visibleOrders() {
  const needle = $('#search').value.trim().toLowerCase();
  const stage = $('#stageFilter').value;
  return orders
    .filter((o) => {
      if (stage === 'urgent' && !o.urgent) return false;
      if (stage === 'open' && o.stage >= STAGES.length) return false;
      if (stage && stage !== 'open' && stage !== 'urgent' && o.stage !== Number(stage)) return false;
      if (!needle) return true;
      return [o.customer, o.orderNo, o.color, o.size, ...o.lines.map((l) => `${l.shape} ${lineSize(o, l)}`)]
        .some((field) => String(field ?? '').toLowerCase().includes(needle));
    })
    // Urgent orders float to the top, then newest first.
    .sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || b.id - a.id);
}

function renderOrders() {
  const list = $('#orderList');
  const shown = visibleOrders();
  list.replaceChildren();
  $('#emptyState').hidden = shown.length > 0;
  $('#emptyState').textContent = orders.length === 0
    ? 'No orders yet. Use “+ New order” to upload the first one.'
    : 'No orders match.';
  for (const order of shown) list.append(renderOrder(order));

  const total = orders.reduce((sum, o) => sum + totalPcs(o), 0);
  $('#storageNote').textContent =
    `${orders.length} order${orders.length === 1 ? '' : 's'} · ${total} pcs · saved in this browser`;
}

function renderOrder(order) {
  const card = $('#orderCardTpl').content.firstElementChild.cloneNode(true);
  const complete = order.stage >= STAGES.length;

  card.querySelector('.orderName').textContent = order.customer || 'Unnamed customer';
  if (order.urgent) {
    card.classList.add('is-urgent');
    card.querySelector('.urgentFlag').hidden = false;
  }
  const badge = card.querySelector('.badge');
  badge.textContent = complete ? 'Ready' : `Stage ${order.stage} of ${STAGES.length}`;
  if (complete) badge.classList.add('done');

  card.querySelector('.meta').textContent =
    `${orderSizes(order).join(', ')} · ${totalPcs(order)} pcs · written ${fmtDate(order.createdAt)}`;

  // Colour sits alongside the shapes, styled the same way.
  const tags = card.querySelector('.tagList');
  tags.append(el('li', 'tag tag-color', order.color));
  for (const line of order.lines) {
    tags.append(el('li', 'tag', `${line.shape} · ${lineSize(order, line)} — ${line.pcs} pcs`));
  }

  // Drawn fancy shapes, shown under the chips with their size.
  const fancyList = card.querySelector('.fancyList');
  order.lines.forEach((line) => {
    if (!line.fancy || !Array.isArray(line.fancy.strokes) || line.fancy.strokes.length === 0) return;
    const figure = el('figure', 'fancyFigure');
    const canvas = el('canvas');
    drawFancyPreview(canvas, line.fancy.strokes);
    const caption = el('figcaption', 'muted', `${line.shape}${line.fancy.size ? ` · ${line.fancy.size}` : ''}`);
    figure.append(canvas, caption);
    fancyList.append(figure);
  });

  if (order.notes) {
    const notes = card.querySelector('.notes');
    notes.hidden = false;
    notes.textContent = order.notes;
  }

  const track = card.querySelector('.stageTrack');
  const eventsByStage = new Map(order.events.map((ev) => [ev.stage, ev]));
  STAGES.forEach((stage, i) => {
    const step = i + 1;
    const li = el('li');
    if (step <= order.stage) li.classList.add('done');
    else if (step === order.stage + 1) li.classList.add('next');
    li.append(el('span', 'tick', step <= order.stage ? '✓' : String(step)), el('span', null, stage.label));
    track.append(li);
    const ev = eventsByStage.get(step);
    if (ev) {
      li.title = `✓ ${fmtDate(ev.at)}${ev.worker ? ` · ${ev.worker}` : ''}`;
      // Pieces produced at that stage, and the worker name.
      if (Number.isInteger(ev.pcs)) li.append(el('span', 'tickPcs', `${ev.pcs} pcs`));
      if (ev.worker) li.append(el('span', 'tickWorker', ev.worker));
    }
  });

  const last = eventsByStage.get(order.stage);
  card.querySelector('.stageMeta').textContent = complete
    ? `All ${STAGES.length} stages complete${last ? ` · ${fmtDate(last.at)}` : ''}`
    : order.stage > 1 && last
      ? `Last tick: ${STAGES[order.stage - 1].label} — ${fmtDate(last.at)}`
      : 'Waiting for Cutting';

  const actions = card.querySelector('.orderActions');
  const canEditOrder = canEditNow();
  if (!complete && !canEditOrder) {
    actions.append(el('span', 'muted viewNote', 'View only'));
  }
  if (!complete && canEditOrder) {
    const advance = el('button', 'primary', `✓ Mark "${STAGES[order.stage].label}" done`);
    advance.addEventListener('click', async () => {
      const nextStage = STAGES[order.stage];
      const result = await askPcs(nextStage.label, order);
      if (result === null) return; // cancelled
      const { pcs, worker } = result;
      order.stage += 1;
      order.updatedAt = new Date().toISOString();
      order.events.push({ stage: order.stage, at: order.updatedAt, pcs, worker });
      saveOrders(orders);
      renderOrders();
    });
    const revert = el('button', 'ghost', 'Untick last');
    revert.hidden = order.stage <= 1;
    revert.addEventListener('click', () => {
      if (!confirm(`Untick stage ${order.stage}: "${STAGES[order.stage - 1].label}"?`)) return;
      const removed = order.stage;
      order.stage -= 1;
      order.updatedAt = new Date().toISOString();
      const idx = order.events.map((e) => e.stage).lastIndexOf(removed);
      if (idx >= 0) order.events.splice(idx, 1);
      saveOrders(orders);
      renderOrders();
    });
    actions.append(advance, revert);
  }

  if (isOwner()) {
    const del = el('button', 'danger', 'Delete');
    del.addEventListener('click', () => {
      if (!confirm(`Delete ${order.orderNo} permanently?`)) return;
      orders = orders.filter((o) => o.id !== order.id);
      saveOrders(orders);
      renderOrders();
    });
    actions.append(del);
  }
  return card;
}

// ---------- new order ----------

function addLineRow(shape = '', size = '', pcs = '') {
  const row = $('#lineRowTpl').content.firstElementChild.cloneNode(true);
  row.querySelector('.shape').value = shape;
  row.querySelector('.size').value = size;
  row.querySelector('.pcs').value = pcs;
  row.querySelector('.removeLine').addEventListener('click', () => {
    if ($('#lineRows').children.length > 1) row.remove();
  });
  row.querySelector('.drawShape').addEventListener('click', () => openDrawer(row));
  renderLineCanvas(row);
  $('#lineRows').append(row);
}

$('#addLineBtn').addEventListener('click', () => addLineRow());

$('#newOrderBtn').addEventListener('click', () => {
  if (!canEditNow()) return;
  $('#newOrderForm').reset();
  $('#lineRows').replaceChildren();
  addLineRow('', '', '');
  $('#newError').textContent = '';
  show('new');
  $('#newOrderForm').querySelector('[name=color]').focus();
});

document.querySelectorAll('[data-close]').forEach((btn) =>
  btn.addEventListener('click', () => show('app'))
);

$('#newOrderForm').addEventListener('submit', (e) => {
  e.preventDefault();
  $('#newError').textContent = '';
  if (!canEditNow()) {
    $('#newError').textContent = 'Sign in with an account that can edit orders. View-only staff cannot add orders.';
    return;
  }
  const form = new FormData(e.target);
  const color = String(form.get('color') ?? '').trim();
  const lines = [...$('#lineRows').children]
    .map((row) => ({
      shape: row.querySelector('.shape').value.trim(),
      size: row.querySelector('.size').value.trim(),
      pcs: Number(row.querySelector('.pcs').value),
      fancy: row.fancy ?? null,
    }))
    .filter((l) => l.shape || l.size || l.pcs);

  if (!color) return ($('#newError').textContent = 'Stone color is required.');
  if (lines.length === 0) return ($('#newError').textContent = 'Add at least one shape with its size and piece count.');
  for (const line of lines) {
    if (!line.shape) return ($('#newError').textContent = 'Every line needs a shape.');
    if (!line.size) return ($('#newError').textContent = `Size is required for "${line.shape}".`);
    if (!Number.isInteger(line.pcs) || line.pcs < 1) {
      return ($('#newError').textContent = `Piece count for "${line.shape}" must be a whole number of 1 or more.`);
    }
  }

  const now = new Date().toISOString();
  orders.push({
    id: Date.now(),
    orderNo: nextOrderNo(),
    customer: String(form.get('customer') ?? '').trim().slice(0, 120),
    color: color.slice(0, 60),
    size: lines[0].size.slice(0, 40),
    notes: String(form.get('notes') ?? '').trim().slice(0, 1000),
    urgent: form.get('urgent') === 'on',
    stage: 1,
    createdAt: now,
    updatedAt: now,
    lines: lines.map((l) => ({ ...l, size: l.size.slice(0, 40) })),
    events: [{ stage: 1, at: now }],
  });
  saveOrders(orders);
  show('app');
});

// ---------- backup ----------

$('#exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(orders, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = `gemstone-orders-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

$('#importBtn').addEventListener('click', () => $('#importFile').click());

$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const incoming = JSON.parse(await file.text());
    if (!Array.isArray(incoming)) throw new Error('That file is not an order backup.');
    const known = new Set(orders.map((o) => o.id));
    const added = incoming.filter((o) => o && !known.has(o.id));
    if (added.length === 0) return alert('Nothing new to import.');
    if (!confirm(`Import ${added.length} order(s) from this backup?`)) return;
    orders = orders.concat(added);
    saveOrders(orders);
    renderOrders();
  } catch (err) {
    alert(err.message);
  }
});

applyLogin();
refreshOrders();
