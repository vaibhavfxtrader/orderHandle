// Confirms the live GitHub Pages site serves the six-stage layout.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const css = await (await fetch(`${base}styles.css?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const checks = {
  'Raw cutting stage in script': js.includes("label: 'Raw cutting'"),
  'six stages defined': (js.match(/key: '/g) ?? []).length === 6,
  'filter has stage 6': html.includes('6 · Stone ready'),
  'filter has Raw cutting': html.includes('2 · Raw cutting'),
  'track is six columns': css.includes('repeat(6, 1fr)'),
  'old data migrates once': js.includes('gemstone-orders-stages'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: six-stage layout is published' : 'LIVE: still serving an older build');
