const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'mm', label: 'MM' },
  { key: 'israil', label: 'Israil' },
  { key: 'girdle', label: 'Gridle' },
  { key: 'ready', label: 'Ready' },
];

// Shared mode requires the public URL and anon key in docs/config.js. Do not
// silently fall back to device-local accounts/orders on the Pages sign-in page.
const CONFIG = window.SUPABASE_CONFIG || {};
const USE_SUPABASE = Boolean(CONFIG.url && CONFIG.anonKey);
const IS_PAGES_PRODUCTION = window.location?.hostname === 'vaibhavfxtrader.github.io';
const CAN_USE_LOCAL_ACCOUNTS = !IS_PAGES_PRODUCTION && window.location?.hostname === 'localhost';
let supabase = null;
let session = null;
let profile = null;

const STORAGE_KEY = 'gemstone-orders-v1';
const LOGIN_KEY = 'gemstone-login-name';
// Device-local passwords and staff permissions are only used in localhost tests.
const STAFF_KEY = 'gemstone-staff-approvals';
const OWNER_KEY = 'gemstone-owner';
const OWNER_EMAIL_KEY = 'gemstone-owner-email';
const PASS_KEY = 'gemstone-staff-passwords';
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

let orders = [];
orders = USE_SUPABASE || IS_PAGES_PRODUCTION ? [] : migrateStageLayout(loadOrders());

// Persist the local list. In Supabase mode each mutation writes its own row and
// updates this in-memory copy, so this only keeps the array in sync.
function saveOrders(next) {
  orders = next;
  if (USE_SUPABASE) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  localStorage.setItem(STORAGE_LAYOUT_KEY, String(STAGES.length));
}

async function refreshOrders() {
  if (USE_SUPABASE) {
    const { data, error } = await supabase.from('orders').select('*').order('id');
    if (error) {
      $('#storageNote').textContent = `Could not load shared orders: ${error.message}`;
      $('#sharedBanner').textContent = 'Could not load the shared orders. Check the Supabase connection and permissions.';
      $('#sharedBanner').classList.add('warning');
      return;
    }
    orders = (data ?? []).map(rowToOrder);
    $('#storageNote').textContent = `${orders.length} shared order${orders.length === 1 ? '' : 's'} · live cloud data`;
    renderOrders();
    return;
  }
  orders = CAN_USE_LOCAL_ACCOUNTS ? migrateStageLayout(loadOrders()) : [];
  if (!$('#appView').hidden) renderOrders();
}
// ---- Supabase auth and live updates ----

let profileError = '';

async function loadProfile() {
  if (!session) return;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .single();
  if (error) {
    profile = null;
    profileError = error.message;
    return;
  }
  profile = data;
  profileError = '';
}

function initBackend() {
  if (!USE_SUPABASE) return Promise.resolve();
  if (!window.supabase?.createClient) {
    throw new Error('Shared sign-in service failed to load. Check your internet connection and reload.');
  }
  supabase = window.supabase.createClient(CONFIG.url, CONFIG.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  $('#loginError').textContent = '';
  $('#loginForm').querySelector('button[type="submit"]').disabled = false;
  $('#connectionNote').textContent = 'Connecting securely to the shared order database…';
  return supabase.auth.getSession().then(({ data: { session: current } }) => {
    session = current;
    if (current) {
      return loadProfile().then(() => {
        applyLogin();
        if (profile?.approved && !profile.removed) refreshOrders();
      });
    }
    applyLogin();
  }).then(() => {
    $('#connectionNote').textContent = 'Secure shared sign-in is ready.';
    supabase.auth.onAuthStateChange((_event, next) => {
      session = next;
      if (next) {
        loadProfile().then(() => {
          applyLogin();
          if (profile?.approved && !profile.removed) refreshOrders();
        });
      } else {
        profile = null;
        profileError = '';
        orders = [];
        applyLogin();
      }
    });

    supabase.channel('orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        if (session) refreshOrders();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        if (session) loadProfile().then(() => applyLogin());
      })
      .subscribe();
  });
}

function updateBanner() {
  const banner = $('#sharedBanner');
  if (banner && USE_SUPABASE) {
    $('#loginForm').querySelector('button[type="submit"]').disabled = false;
    $('#loginError').textContent = '';
    $('#legacyExportBtn').hidden = true;
    banner.textContent = '✓ Orders are stored in Supabase and sync across devices when you are signed in.';
    banner.classList.add('shared');
    $('#connectionNote').textContent = 'Secure shared sign-in is ready.';
    return;
  }
  if (!IS_PAGES_PRODUCTION) return;
  if (banner) {
    banner.textContent = 'Shared sign-in is not configured yet. Ask the site owner to connect Supabase before signing in; this site will not save separate orders on this phone.';
    banner.classList.add('warning');
  }
  $('#legacyExportBtn').hidden = !CAN_USE_LOCAL_ACCOUNTS;
  const note = $('#connectionNote');
  if (note) note.textContent = 'Shared sign-in is unavailable until the site owner configures its cloud database.';
  const submit = $('#loginForm').querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  $('#legacyExportBtn').hidden = CAN_USE_LOCAL_ACCOUNTS;
  $('#loginError').textContent = 'Shared sign-in is not configured. Contact the site owner.';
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

// ---- Supabase row mapping (database snake_case <-> app camelCase) ----

function rowToOrder(row) {
  return {
    id: row.id,
    orderNo: row.order_no,
    customer: row.customer,
    color: row.color,
    size: row.size,
    notes: row.notes,
    urgent: !!row.urgent,
    stage: row.stage,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lines: (row.lines ?? []).map((l) => ({
      shape: l.shape,
      size: l.size,
      pcs: l.pcs,
      fancy: l.fancy ?? null,
    })),
    events: (row.events ?? []).map((e) => ({
      stage: e.stage,
      at: e.at,
      pcs: e.pcs,
      worker: e.worker,
    })),
  };
}

function orderToRow(order, includeId = true) {
  const row = {
    order_no: order.orderNo,
    customer: order.customer,
    color: order.color,
    size: order.size,
    notes: order.notes,
    urgent: !!order.urgent,
    stage: order.stage,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
    lines: order.lines,
    events: order.events,
  };
  if (includeId) row.id = order.id;
  return row;
}

function orderInsertRow(order) {
  return { ...orderToRow(order, false), created_by: session.user.id };
}

// ---------- views ----------

function show(view) {
  // Orders can only be added after a password sign-in with edit rights.
  if (view === 'new' && !canAddNow()) return;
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
  if (USE_SUPABASE) return profile?.email || session?.user?.email || '';
  if (!CAN_USE_LOCAL_ACCOUNTS) return '';
  return (localStorage.getItem(LOGIN_KEY) ?? '').trim();
}

function ownerEmail() {
  return (localStorage.getItem(OWNER_EMAIL_KEY) ?? '').trim().toLowerCase();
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
  // Local fallback only accepts accounts that already exist on this device.
  // New staff accounts must be provisioned by the owner in the shared backend.
  return email in passwords && passwords[email] === digestPassword(password);
}

function isOwner() {
  if (USE_SUPABASE) return profile?.role === 'owner';
  const user = currentUser();
  return Boolean(user) && (
    localStorage.getItem(OWNER_KEY) === '1' ||
    ownerEmail() === user.toLowerCase()
  );
}

// Any email typed in is matched without case or surrounding spaces.
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();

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
  if (USE_SUPABASE) {
    const email = (name || currentUser()).trim().toLowerCase();
    return Boolean(
      profile &&
      profile.email &&
      profile.email.toLowerCase() === email &&
      profile.approved &&
      !profile.removed
    );
  }
  return Boolean(name) && staffMode(name) !== null;
}

function canAddNow() {
  if (USE_SUPABASE) return isOwner() || Boolean(profile?.can_upload);
  return canEditNowLocal();
}

function canTickNow() {
  if (USE_SUPABASE) return isOwner() || Boolean(profile?.can_mark);
  return canEditNowLocal();
}

function canEditNow() {
  return canAddNow() || canTickNow();
}

function canEditNowLocal() {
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
  // Only the owner and staff permitted to add orders can open the new-order form.
  $('#newOrderBtn').hidden = !canAddNow();
  if (user && !approved) {
    $('#pendingNote').textContent = USE_SUPABASE
      ? (profile?.removed
        ? 'Your account was removed or switched off by the owner.'
        : profileError
          ? `Could not load your account: ${profileError}`
          : 'Your account is waiting for the owner to approve it. Ask them to switch it on in Staff & permissions.')
      : `${user} has been removed or switched off by the owner.`;
  }
  if (signedIn) {
    let mode;
    if (owner) mode = 'owner · full access';
    else if (USE_SUPABASE) {
      const perms = [];
      if (profile?.can_upload) perms.push('add orders');
      if (profile?.can_mark) perms.push('mark stages');
      mode = perms.length ? perms.join(' · ') : 'view only';
    } else {
      mode = staffMode(user) === 'edit' ? 'edit mode' : 'view mode';
    }
    $('#whoNote').textContent = `${user} · ${mode}`;
  }
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  const email = normalizeEmail(form.get('username'));
  const password = String(form.get('password') ?? '');
  if (!USE_SUPABASE && !CAN_USE_LOCAL_ACCOUNTS) {
    $('#loginError').textContent = 'Shared sign-in is not configured. Contact the site owner.';
    return;
  }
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
  if (USE_SUPABASE) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      $('#loginError').textContent = /failed to fetch|network|load failed|timeout/i.test(error.message || '')
        ? 'Could not reach the sign-in service. Check your internet connection and try again.'
        : 'Wrong email or password.';
      return;
    }
    const { data: { session: next } } = await supabase.auth.getSession();
    session = next;
    await loadProfile();
    applyLogin();
    if (profile?.approved && !profile.removed) await refreshOrders();
    $('#loginError').textContent = '';
    e.target.reset();
    return;
  }
  // Legacy local account data cannot authenticate against the shared Pages app.
  // Shared sign-in is always checked by Supabase above.
  if (isRemoved(email)) {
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
  setSignedIn(email, isOwner());
  $('#loginError').textContent = '';
  e.target.reset();
  applyLogin();
  refreshOrders();
});

$('#logoutBtn').addEventListener('click', async () => {
  if (USE_SUPABASE) {
    await supabase.auth.signOut();
    session = null;
    profile = null;
    orders = [];
    applyLogin();
  } else {
    setSignedIn(null);
    applyLogin();
  }
});

$('#pendingLogoutBtn').addEventListener('click', async () => {
  if (USE_SUPABASE) {
    await supabase.auth.signOut();
    session = null;
    profile = null;
    orders = [];
    applyLogin();
  } else {
    setSignedIn(null);
    applyLogin();
  }
});

// ---------- owner: create staff logins and grant permissions on this device ----------

// Staff accounts for the Pages app are created in Supabase, never on one device.
$('#addStaffForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (USE_SUPABASE || !CAN_USE_LOCAL_ACCOUNTS) return;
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
  if (email === ownerEmail()) {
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
  staff[email] = form.get('canCreate') === 'on' || form.get('canMark') === 'on' ? 'edit' : 'view';
  saveStaff(staff);
  e.target.reset();
  renderStaff();
  applyLogin();
});

async function renderStaff() {
  if (USE_SUPABASE) {
    await renderSupabaseStaff();
    return;
  }
  const list = $('#staffList');
  if (!CAN_USE_LOCAL_ACCOUNTS) {
    list.replaceChildren(el('p', 'muted', 'Shared staff management is unavailable until the site owner configures Supabase.'));
    return;
  }
  list.replaceChildren();
  const staff = loadStaff();
  // The owner always has full access, so only staff emails are listed.
  const names = Object.keys(staff)
    .filter((name) => name !== ownerEmail())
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

async function renderSupabaseStaff() {
  const list = $('#staffList');
  list.replaceChildren();
  const { data, error } = await supabase.from('profiles').select('*').order('created_at');
  if (error) {
    list.append(el('p', 'muted', `Could not load staff: ${error.message}`));
    return;
  }
  const people = (data ?? []).filter((p) => p.role !== 'owner');
  const owner = (data ?? []).find((p) => p.role === 'owner');
  if (owner) list.append(el('p', 'muted', `Owner: ${owner.email}`));
  if (people.length === 0) {
    list.append(el('p', 'muted', 'No staff accounts yet. Add staff users in the Supabase dashboard, then approve them here.'));
    return;
  }
  for (const person of people) {
    const row = el('div', 'staffRow');
    const info = el('div', 'staffInfo');
    info.append(el('strong', null, person.email || person.username));
    info.append(el('span', 'muted', person.removed
      ? 'Removed'
      : person.approved ? 'Active' : 'Waiting for approval'));
    row.append(info);

    const addSel = el('select', 'modeSelect');
    addSel.setAttribute('aria-label', `Allow ${person.email} to add orders`);
    for (const [value, label] of [['no', 'No'], ['yes', 'Yes']]) {
      const option = el('option', null, label);
      option.value = value;
      addSel.append(option);
    }
    addSel.value = person.can_upload ? 'yes' : 'no';
    addSel.addEventListener('change', () => updateProfile(person.id, { can_upload: addSel.value === 'yes' }));

    const tickSel = el('select', 'modeSelect');
    tickSel.setAttribute('aria-label', `Allow ${person.email} to mark stages`);
    for (const [value, label] of [['no', 'No'], ['yes', 'Yes']]) {
      const option = el('option', null, label);
      option.value = value;
      tickSel.append(option);
    }
    tickSel.value = person.can_mark ? 'yes' : 'no';
    tickSel.addEventListener('change', () => updateProfile(person.id, { can_mark: tickSel.value === 'yes' }));

    row.append(addSel, tickSel);

    const action = el('button', 'link removeStaff', person.approved && !person.removed ? 'Remove' : 'Reinstate');
    action.type = 'button';
    action.addEventListener('click', async () => {
      const remove = person.approved && !person.removed;
      if (!confirm(`${remove ? 'Remove' : 'Reinstate'} ${person.email}?`)) return;
      const patch = remove ? { removed: true } : { removed: false, approved: true };
      const { error } = await supabase.from('profiles').update(patch).eq('id', person.id);
      if (error) alert(`Could not update: ${error.message}`);
      await renderSupabaseStaff();
      applyLogin();
      await refreshOrders();
    });
    row.append(action);
    list.append(row);
  }
}

async function updateProfile(id, patch) {
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) alert(`Could not update permissions: ${error.message}`);
  await renderSupabaseStaff();
  applyLogin();
  await refreshOrders();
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
  $('#storageNote').textContent = USE_SUPABASE
    ? `${orders.length} order${orders.length === 1 ? '' : 's'} · ${total} pcs · synced in Supabase`
    : `${orders.length} order${orders.length === 1 ? '' : 's'} · ${total} pcs · saved in this browser`;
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
  const canEditOrder = canTickNow();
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
      if (USE_SUPABASE) {
        const { error } = await supabase.from('orders')
          .update({ stage: order.stage, updated_at: order.updatedAt, events: order.events })
          .eq('id', order.id);
        if (error) {
          alert(`Could not save: ${error.message}`);
          await refreshOrders();
          return;
        }
      } else {
        saveOrders(orders);
      }
      renderOrders();
    });
    actions.append(advance);
    if (isOwner()) {
      const revert = el('button', 'ghost', 'Untick last');
      revert.hidden = order.stage <= 1;
      revert.addEventListener('click', async () => {
        if (!confirm(`Untick stage ${order.stage}: "${STAGES[order.stage - 1].label}"?`)) return;
        const removed = order.stage;
        order.stage -= 1;
        order.updatedAt = new Date().toISOString();
        const idx = order.events.map((e) => e.stage).lastIndexOf(removed);
        if (idx >= 0) order.events.splice(idx, 1);
        if (USE_SUPABASE) {
          const { error } = await supabase.from('orders')
            .update({ stage: order.stage, updated_at: order.updatedAt, events: order.events })
            .eq('id', order.id);
          if (error) {
            alert(`Could not save: ${error.message}`);
            await refreshOrders();
            return;
          }
        } else {
          saveOrders(orders);
        }
        renderOrders();
      });
      actions.append(revert);
    }
  }

  if (isOwner()) {
    const del = el('button', 'danger', 'Delete');
    del.addEventListener('click', async () => {
      if (!confirm(`Delete ${order.orderNo} permanently?`)) return;
      if (USE_SUPABASE) {
        const { error } = await supabase.from('orders').delete().eq('id', order.id);
        if (error) {
          alert(`Could not delete: ${error.message}`);
          await refreshOrders();
          return;
        }
      }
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
  if (!canAddNow()) return;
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

$('#newOrderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#newError').textContent = '';
  if (!canAddNow()) {
    $('#newError').textContent = 'Sign in with an account that can add orders. View-only staff cannot add orders.';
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
  const order = {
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
  };
  if (USE_SUPABASE) {
    const { data, error } = await supabase.from('orders').insert(orderInsertRow(order)).select().single();
    if (error) {
      $('#newError').textContent = `Could not save order: ${error.message}`;
      return;
    }
    orders.push(rowToOrder(data));
  } else {
    orders.push(order);
    saveOrders(orders);
  }
  show('app');
});

// ---------- backup ----------

function exportOrders(list) {
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gemstone-orders-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

$('#exportBtn').addEventListener('click', () => exportOrders(orders));
$('#legacyExportBtn').addEventListener('click', () => {
  if (!CAN_USE_LOCAL_ACCOUNTS) return;
  exportOrders(loadOrders());
});

$('#importBtn').addEventListener('click', () => $('#importFile').click());

$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || (!USE_SUPABASE && IS_PAGES_PRODUCTION)) return;
  try {
    const backup = JSON.parse(await file.text());
    const sourceOrders = Array.isArray(backup) ? backup : backup?.orders;
    if (!Array.isArray(sourceOrders)) throw new Error('Choose an order backup or the computer data.json file.');
    const userNames = new Map((backup.users ?? []).map((user) => [String(user.id), user.username]));
    const incomingOrders = sourceOrders.map((order) => ({
      ...order,
      orderNo: order.orderNo ?? order.order_no,
      createdAt: order.createdAt ?? order.created_at,
      updatedAt: order.updatedAt ?? order.updated_at,
      lines: (order.lines ?? []).map((line) => ({ ...line, size: line.size ?? order.size ?? '' })),
      events: (order.events ?? []).map((event) => ({
        ...event,
        at: event.at ?? event.created_at,
        worker: event.worker ?? event.by ?? userNames.get(String(event.user_id)) ?? '',
      })),
    }));
    if (USE_SUPABASE) {
      const known = new Set(orders.map((o) => `${o.orderNo}|${o.createdAt}`));
      const missing = incomingOrders.filter(
        (o) => o && !known.has(`${o.orderNo}|${o.createdAt}`)
      );
      if (missing.length === 0) return alert('Nothing new to import.');
      if (!confirm(`Import ${missing.length} order(s) from this backup?`)) return;
      for (const incoming of missing) {
        const row = orderInsertRow({
          ...incoming,
          createdAt: incoming.createdAt || new Date().toISOString(),
          updatedAt: incoming.updatedAt || incoming.createdAt || new Date().toISOString(),
        });
        const { data, error } = await supabase.from('orders').insert(row).select().single();
        if (error) {
          alert(`Import stopped at ${incoming.orderNo}: ${error.message}`);
          await refreshOrders();
          return;
        }
        orders.push(rowToOrder(data));
      }
      renderOrders();
      return;
    }
    const known = new Set(orders.map((o) => `${o.orderNo}|${o.createdAt}`));
    const added = incomingOrders
      .filter((o) => o && !known.has(`${o.orderNo}|${o.createdAt}`))
      .map((o, index) => ({ ...o, id: Math.max(Date.now(), ...orders.map((row) => Number(row.id) || 0)) + index, createdBy: o.createdBy ?? o.created_by ?? 'Computer import' }));
    if (added.length === 0) return alert('Nothing new to import.');
    if (!confirm(`Import ${added.length} order(s) from this backup?`)) return;
    orders = orders.concat(added);
    saveOrders(orders);
    renderOrders();
  } catch (err) {
    alert(err.message);
  }
});

updateBanner();
$('#addStaffForm').hidden = USE_SUPABASE || !CAN_USE_LOCAL_ACCOUNTS;
$('#supabaseStaffNote').hidden = !USE_SUPABASE;
$('#exportBtn').hidden = !USE_SUPABASE && !CAN_USE_LOCAL_ACCOUNTS;
$('#importBtn').hidden = !USE_SUPABASE && !CAN_USE_LOCAL_ACCOUNTS;

if (USE_SUPABASE) {
  initBackend().catch((err) => {
    profileError = err.message;
    $('#loginError').textContent = `Could not connect to shared sign-in: ${err.message}`;
    applyLogin();
  });
} else if (!CAN_USE_LOCAL_ACCOUNTS) {
  updateBanner();
  applyLogin();
  orders = [];
  renderOrders();
} else {
  applyLogin();
  refreshOrders();
}
