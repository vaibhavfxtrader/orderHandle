// Confirms the live GitHub Pages site serves the mobile redesign.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const css = await (await fetch(`${base}styles.css?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const checks = {
  'bottom tab bar in html': html.includes('class="tabbar"'),
  'three tabs': (html.match(/data-tab="/g) ?? []).length === 3,
  'tools sheet in html': html.includes('id="moreMenu"'),
  'phone breakpoint 760px': css.includes('max-width: 760px'),
  'tab bar is fixed': /\.tabbar\s*{[^}]*position:\s*fixed/.test(css),
  'thumb-sized actions': css.includes('min-height: 48px'),
  'sheet wired in script': js.includes('function openSheet'),
  'shape/size card layout': /\.lineRow \.shape\s*{[^}]*grid-column/.test(css),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: mobile redesign is published' : 'LIVE: still serving an older build');
