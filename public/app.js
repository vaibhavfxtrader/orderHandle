const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'mm', label: 'MM' },
  { key: 'israil', label: 'Israil' },
  { key: 'girdle', label: 'Gridle' },
  { key: 'ready', label: 'Ready' },
];

const state = { user: null, orders: [] };
let eventSource = null;

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

// ---------- fancy shape drawer (same behaviour as the Pages build) ----------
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
  drawFancyPreview(canvas, row.fancy.strokes);
  canvas.className = 'lineCanvas fancyCanvas';
}

function openDrawer(row) {
  drawState.row = row;
  drawState.strokes = row.fancy && Array.isArray(row.fancy.strokes)
    ? row.fancy.strokes.map((s) => s.map((p) => [...p]))
    : [];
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
    if (size && !row.querySelector('.size').value.trim()) row.querySelector('.size').value = size;
  }
  renderLineCanvas(row);
  closeDrawer();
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
  if (drawState.current && drawState.current.length < 2) drawState.strokes.pop();
  drawState.current = null;
};
drawCanvasEl.addEventListener('pointerup', endStroke);
drawCanvasEl.addEventListener('pointerleave', endStroke);
drawCanvasEl.addEventListener('pointercancel', endStroke);

document.querySelectorAll('[data-draw]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const action = btn.dataset.draw;
    if (action === 'clear') { drawState.strokes = []; redrawCanvas(); }
    else if (action === 'undo') { drawState.strokes.pop(); redrawCanvas(); }
    else if (action === 'save') saveDrawing();
    else if (action === 'cancel') closeDrawer();
  })
);
$('#drawDialog').addEventListener('click', (e) => {
  if (e.target.id === 'drawDialog') closeDrawer();
});

// Resolves with the piece count for the stage, or null if cancelled.
let pcsResolve = null;
function askPcs(stageLabel, order) {
  const previous = [...order.events].reverse().find((ev) => Number.isInteger(ev.pcs));
  const suggestion = previous ? previous.pcs : order.totalPcs;
  $('#pcsTitle').textContent = `Moving to ${stageLabel}`;
  $('#pcsHint').textContent = `How many pcs came out at ${stageLabel}?`;
  $('#pcsInput').value = suggestion;
  $('#workerInput').value = state.user.username;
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
  closePcsDialog({ pcs, worker: worker.slice(0, 80) });
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function fmtDate(iso) {
  if (!iso) return '';
  // The server sends ISO UTC strings; only legacy local "YYYY-MM-DD HH:MM:SS"
  // values (no timezone) need the trailing Z. Appending it again breaks parsing.
  const text = String(iso);
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : text.replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function show(view) {
  for (const id of ['#loginView', '#appView', '#newView', '#permView', '#pendingView']) $(id).hidden = id !== view;
}

// ---------- session ----------

async function boot() {
  const { user } = await api('/api/me');
  state.user = user;
  if (!user) {
    if (eventSource) { eventSource.close(); eventSource = null; }
    show('#loginView');
    $('#who').hidden = true;
    return;
  }
  if (user.role !== 'owner' && !user.approved) {
    // Staff must be approved by the owner before they can use the shared list.
    show('#pendingView');
    $('#who').hidden = false;
    $('#whoName').textContent = `${user.username} · waiting for owner approval`;
    return;
  }
  $('#who').hidden = false;
  const rights = [user.canMark && 'can mark', user.canCreate && 'can add orders'].filter(Boolean);
  $('#whoName').textContent =
    `${user.username} · ${user.role} · ${user.role === 'owner' ? 'full access' : rights.length ? rights.join(', ') : 'view only'}`;
  $('#newOrderBtn').hidden = !(user.role === 'owner' || user.canUpload);
  $('#permBtn').hidden = user.role !== 'owner';
  show('#appView');
  await loadOrders();
  connectEvents();
}

function connectEvents() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  eventSource = new EventSource('/api/events');
  eventSource.addEventListener('order-created', () => loadOrders());
  eventSource.addEventListener('order-updated', () => loadOrders());
  eventSource.addEventListener('order-deleted', () => loadOrders());
  eventSource.addEventListener('users-changed', () => {
    if ($('#permView') && !$('#permView').hidden) loadStaff();
  });
  eventSource.onerror = () => {
    eventSource.close();
    eventSource = null;
    setTimeout(connectEvents, 3000);
  };
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginError').textContent = '';
  const form = new FormData(e.target);
  try {
    await api('/api/login', { method: 'POST', body: { username: form.get('username'), password: form.get('password') } });
    e.target.reset();
    await boot();
  } catch (err) {
    $('#loginError').textContent = err.message;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  if (eventSource) { eventSource.close(); eventSource = null; }
  await api('/api/logout', { method: 'POST' });
  state.user = null;
  await boot();
});

$('#pendingLogoutBtn').addEventListener('click', async () => {
  if (eventSource) { eventSource.close(); eventSource = null; }
  await api('/api/logout', { method: 'POST' });
  state.user = null;
  await boot();
});

// ---------- order list ----------

let searchTimer;
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadOrders, 200);
});
$('#stageFilter').addEventListener('change', loadOrders);

async function loadOrders() {
  if (state.user?.role !== 'owner' && !state.user?.approved) return;
  const params = new URLSearchParams();
  const q = $('#search').value.trim();
  const stage = $('#stageFilter').value;
  if (q) params.set('q', q);
  if (stage) params.set('stage', stage);
  try {
    const { orders } = await api(`/api/orders?${params}`);
    state.orders = orders;
    renderOrders();
  } catch (err) {
    $('#orderList').replaceChildren(el('p', 'error', err.message));
  }
}

function renderOrders() {
  const list = $('#orderList');
  list.replaceChildren();
  $('#emptyState').hidden = state.orders.length > 0;
  for (const order of state.orders) list.append(renderOrder(order));
}

function renderOrder(order) {
  const card = $('#orderCardTpl').content.firstElementChild.cloneNode(true);
  const canMark = state.user?.role === 'owner' || state.user?.canMark;
  const canUpload = state.user?.role === 'owner' || state.user?.canCreate;
  const isOwner = state.user?.role === 'owner';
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
    `${order.sizes.join(', ')} · ${order.totalPcs} pcs · by ${order.createdBy} on ${fmtDate(order.createdAt)}`;

  // Colour sits alongside the shapes, styled the same way.
  const tags = card.querySelector('.tagList');
  tags.append(el('li', 'tag tag-color', order.color));
  for (const line of order.lines) {
    tags.append(el('li', 'tag', `${line.shape} · ${line.size} — ${line.pcs} pcs`));
  }

  // Drawn fancy shapes, shown under the chips with their size.
  const fancyList = card.querySelector('.fancyList');
  for (const line of order.lines) {
    if (!line.fancy || !Array.isArray(line.fancy.strokes) || line.fancy.strokes.length === 0) continue;
    const figure = el('figure', 'fancyFigure');
    const canvas = el('canvas');
    drawFancyPreview(canvas, line.fancy.strokes);
    figure.append(canvas, el('figcaption', 'muted', `${line.shape}${line.fancy.size ? ` · ${line.fancy.size}` : ''}`));
    fancyList.append(figure);
  }

  if (order.notes) {
    const notes = card.querySelector('.notes');
    notes.hidden = false;
    notes.textContent = order.notes;
  }

  // Five-stage tick track: filled ticks up to the current stage.
  const track = card.querySelector('.stageTrack');
  const eventsByStage = new Map(order.events.map((ev) => [ev.stage, ev]));
  STAGES.forEach((stage, i) => {
    const step = i + 1;
    const li = el('li');
    if (step <= order.stage) li.classList.add('done');
    else if (step === order.stage + 1) li.classList.add('next');
    const tick = el('span', 'tick', step <= order.stage ? '✓' : String(step));
    li.append(tick, el('span', null, stage.label));
    track.append(li);
    if (step <= order.stage) {
      const ev = eventsByStage.get(step);
      li.title = ev ? `✓ ${fmtDate(ev.at)} by ${ev.worker || ev.by}` : '✓';
      if (ev && Number.isInteger(ev.pcs)) li.append(el('span', 'tickPcs', `${ev.pcs} pcs`));
      if (ev?.worker) li.append(el('span', 'tickWorker', ev.worker));
    }
  });

  const last = eventsByStage.get(order.stage);
  card.querySelector('.stageMeta').textContent = complete
    ? `All ${STAGES.length} stages complete${last ? ` · ${fmtDate(last.at)} by ${last.by}` : ''}`
    : order.stage > 1 && last
      ? `Last tick: ${STAGES[order.stage - 1].label} — ${fmtDate(last.at)} by ${last.by}`
      : 'Waiting for Cutting';

  const actions = card.querySelector('.orderActions');
  if (!complete && !canMark) {
    actions.append(el('span', 'muted viewNote', 'View only'));
  }
  if (!complete && canMark) {
    const advance = el('button', 'primary', `✓ Mark "${STAGES[order.stage].label}" done`);
    advance.addEventListener('click', async () => {
      const nextStage = STAGES[order.stage];
      const result = await askPcs(nextStage.label, order);
      if (result === null) return; // cancelled
      advance.disabled = true;
      try {
        await api(`/api/orders/${order.id}/advance`, {
          method: 'POST',
          body: { pcs: result.pcs, worker: result.worker },
        });
        await loadOrders();
      } catch (err) {
        advance.disabled = false;
        alert(err.message);
      }
    });
    actions.append(advance);
    if (isOwner && canUpload) {
      const revert = el('button', 'ghost', 'Untick last');
      revert.addEventListener('click', async () => {
        if (!confirm(`Untick stage ${order.stage}: "${STAGES[order.stage - 1].label}"?`)) return;
        try {
          await api(`/api/orders/${order.id}/revert`, { method: 'POST' });
          await loadOrders();
        } catch (err) { alert(err.message); }
      });
      actions.append(revert);
    }
  }
  if (isOwner) {
    const del = el('button', 'danger', 'Delete');
    del.addEventListener('click', async () => {
      if (!confirm(`Delete ${order.customer || order.orderNo} permanently?`)) return;
      try {
        await api(`/api/orders/${order.id}`, { method: 'DELETE' });
        await loadOrders();
      } catch (err) { alert(err.message); }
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
  $('#newOrderForm').reset();
  $('#lineRows').replaceChildren();
  addLineRow('', '', '');
  $('#newError').textContent = '';
  show('#newView');
  $('#newOrderForm').querySelector('[name=color]').focus();
});

document.querySelectorAll('[data-close]').forEach((btn) =>
  btn.addEventListener('click', () => show('#appView'))
);

$('#newOrderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#newError').textContent = '';
  const form = new FormData(e.target);
  const lines = [...$('#lineRows').children].map((row) => ({
    shape: row.querySelector('.shape').value.trim(),
    size: row.querySelector('.size').value.trim(),
    pcs: Number(row.querySelector('.pcs').value),
    fancy: row.fancy ?? null,
  }));
  try {
    await api('/api/orders', {
      method: 'POST',
      body: {
        color: form.get('color'),
        customer: form.get('customer'),
        notes: form.get('notes'),
        urgent: form.get('urgent') === 'on',
        lines,
      },
    });
    show('#appView');
    await loadOrders();
  } catch (err) {
    $('#newError').textContent = err.message;
  }
});

// ---------- staff & permissions ----------

$('#permBtn').addEventListener('click', async () => {
  $('#staffError').textContent = '';
  $('#addStaffForm').reset();
  show('#permView');
  await loadStaff();
});

async function loadStaff() {
  const tbody = $('#staffBody');
  try {
    const { users } = await api('/api/users');
    tbody.replaceChildren();
    for (const user of users) {
      const tr = el('tr');
      tr.append(el('td', null, user.username), el('td', null, user.role));

      for (const permission of [
        { key: 'approved', label: 'Approved' },
        { key: 'canMark', label: 'Mark stages' },
        { key: 'canCreate', label: 'Create orders' },
      ]) {
        const cell = el('td');
        if (user.role === 'owner') {
          cell.append(el('span', 'muted', '✓'));
        } else {
          const toggle = el('input');
          toggle.type = 'checkbox';
          toggle.setAttribute('aria-label', `${permission.label} for ${user.username}`);
          toggle.checked = permission.key === 'approved' ? user.approved : user[permission.key];
          toggle.disabled = permission.key !== 'approved' && !user.approved;
          toggle.addEventListener('change', async () => {
            toggle.disabled = true;
            try {
              await api(`/api/users/${user.id}`, {
                method: 'PATCH',
                body: { [permission.key]: toggle.checked },
              });
              await loadStaff();
            } catch (err) {
              toggle.checked = !toggle.checked;
              toggle.disabled = false;
              $('#staffError').textContent = err.message;
            }
          });
          cell.append(toggle);
        }
        tr.append(cell);
      }

      const actionCell = el('td');
      if (user.role !== 'owner') {
        const del = el('button', 'link', 'Remove');
        del.addEventListener('click', async () => {
          if (!confirm(`Remove staff "${user.username}"?`)) return;
          try {
            await api(`/api/users/${user.id}`, { method: 'DELETE' });
            await loadStaff();
          } catch (err) { $('#staffError').textContent = err.message; }
        });
        actionCell.append(del);
      }

      tr.append(actionCell);
      tbody.append(tr);
    }
  } catch (err) {
    $('#staffError').textContent = err.message;
  }
}

$('#addStaffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#staffError').textContent = '';
  const form = new FormData(e.target);
  try {
    await api('/api/users', {
      method: 'POST',
      body: {
        username: form.get('username'),
        password: form.get('password'),
        canMark: form.get('canMark') === 'on',
        canCreate: form.get('canCreate') === 'on',
      },
    });
    e.target.reset();
    await loadStaff();
  } catch (err) {
    $('#staffError').textContent = err.message;
  }
});

// ---- piece-count dialog wiring ----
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

boot().catch((err) => {
  show('#loginView');
  $('#loginError').textContent = err.message;
});
