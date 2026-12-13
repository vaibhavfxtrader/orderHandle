const STAGES = [
  { key: 'written', label: 'Order written' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'mm', label: 'MM' },
  { key: 'israil', label: 'Israil' },
  { key: 'girdle', label: 'Gridle' },
  { key: 'ready', label: 'Ready' },
];

const state = { user: null, orders: [] };

// Resolves with the piece count for the stage, or null if cancelled.
let pcsResolve = null;
function askPcs(stageLabel, order) {
  const previous = [...order.events].reverse().find((ev) => Number.isInteger(ev.pcs));
  const suggestion = previous ? previous.pcs : order.totalPcs;
  $('#pcsTitle').textContent = `Moving to ${stageLabel}`;
  $('#pcsHint').textContent = `How many pcs came out at ${stageLabel}?`;
  $('#pcsInput').value = suggestion;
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
  closePcsDialog(pcs);
}

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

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
  return new Date(iso.replace(' ', 'T') + 'Z').toLocaleString(undefined, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function show(view) {
  for (const id of ['#loginView', '#appView', '#newView', '#permView']) $(id).hidden = id !== view;
}

// ---------- session ----------

async function boot() {
  const { user } = await api('/api/me');
  state.user = user;
  if (!user) {
    show('#loginView');
    $('#who').hidden = true;
    return;
  }
  $('#who').hidden = false;
  $('#whoName').textContent = `${user.username} · ${user.role}${user.role === 'owner' || user.canUpload ? ' · can upload' : ''}`;
  $('#newOrderBtn').hidden = !(user.role === 'owner' || user.canUpload);
  $('#permBtn').hidden = user.role !== 'owner';
  show('#appView');
  await loadOrders();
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
  const canUpload = state.user?.role === 'owner' || state.user?.canUpload;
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
      li.title = ev ? `✓ ${fmtDate(ev.at)} by ${ev.by}` : '✓';
      if (ev && Number.isInteger(ev.pcs)) li.append(el('span', 'tickPcs', `${ev.pcs} pcs`));
    }
  });

  const last = eventsByStage.get(order.stage);
  card.querySelector('.stageMeta').textContent = complete
    ? `All ${STAGES.length} stages complete${last ? ` · ${fmtDate(last.at)} by ${last.by}` : ''}`
    : order.stage > 1 && last
      ? `Last tick: ${STAGES[order.stage - 1].label} — ${fmtDate(last.at)} by ${last.by}`
      : 'Waiting for Cutting';

  const actions = card.querySelector('.orderActions');
  if (!complete) {
    const advance = el('button', 'primary', `✓ Mark "${STAGES[order.stage].label}" done`);
    advance.addEventListener('click', async () => {
      const nextStage = STAGES[order.stage];
      const pcs = await askPcs(nextStage.label, order);
      if (pcs === null) return; // cancelled
      advance.disabled = true;
      try {
        await api(`/api/orders/${order.id}/advance`, { method: 'POST', body: { pcs } });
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

      const permCell = el('td');
      if (user.role === 'owner') {
        permCell.append(el('span', 'muted', 'Always'));
      } else {
        const toggle = el('input');
        toggle.type = 'checkbox';
        toggle.checked = user.canUpload;
        toggle.addEventListener('change', async () => {
          toggle.disabled = true;
          try {
            await api(`/api/users/${user.id}`, { method: 'PATCH', body: { canUpload: toggle.checked } });
          } catch (err) {
            toggle.checked = !toggle.checked;
            $('#staffError').textContent = err.message;
          } finally {
            toggle.disabled = false;
          }
        });
        permCell.append(toggle);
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

      tr.append(permCell, actionCell);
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
      body: { username: form.get('username'), password: form.get('password'), canUpload: form.get('canUpload') === 'on' },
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
