// Confirms the live GitHub Pages site serves the fancy-shape drawing feature.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const css = await (await fetch(`${base}styles.css?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const checks = {
  'drawing dialog': html.includes('id="drawDialog"'),
  'drawing canvas': html.includes('id="drawCanvas"'),
  'fancy size input': html.includes('id="drawSize"'),
  'button on each line': html.includes('class="link drawShape"'),
  'card preview area': html.includes('class="fancyList"'),
  'canvas does not scroll on touch': /#drawCanvas\s*{[^}]*touch-action:\s*none/.test(css),
  'drawing saved on the line': js.includes('row.fancy = { size, strokes }'),
  'preview renderer': js.includes('function drawFancyPreview'),
  'worker name field': html.includes('id="workerInput"'),
  'worker required': js.includes('Enter the worker name for this stage.'),
  'worker shown under tick': js.includes("'tickWorker', ev.worker"),
  'worker saved with pcs': js.includes('pcs, worker'),
  'login screen': html.includes('id="loginView"'),
  'sign out button': html.includes('id="logoutBtn"'),
  'login applied on load': js.includes('applyLogin();'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: fancy shape drawing is published' : 'LIVE: still serving an older build');
