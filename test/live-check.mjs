// Confirms the live GitHub Pages site is serving the latest build.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const bust = `?t=${Date.now()}`;

const html = await (await fetch(base + bust)).text();
const js = await (await fetch(`${base}app.js${bust}`)).text();
const css = await (await fetch(`${base}styles.css${bust}`)).text();

const checks = {
  'html: per-line size input': html.includes('class="size"'),
  'html: no order-level size field': !html.includes('name="size"'),
  'html: shapes/sizes legend': html.includes('Shapes, sizes and pieces'),
  'js: lineSize helper': js.includes('lineSize'),
  'js: reads .size per row': js.includes("row.querySelector('.size')"),
  'css: lineHead grid': css.includes('.lineHead'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: latest build is published' : 'LIVE: old build still cached');
