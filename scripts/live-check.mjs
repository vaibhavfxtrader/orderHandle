// Confirms the live GitHub Pages site serves the latest order-card changes.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const css = await (await fetch(`${base}styles.css?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const checks = {
  'customer name in card title': html.includes('class="orderName"'),
  'order number removed from card': !html.includes('class="orderNo"'),
  'urgent flag element': html.includes('class="urgentFlag"'),
  'urgent checkbox in form': html.includes('name="urgent"'),
  'urgent filter option': html.includes('value="urgent"'),
  'colour chip style': /\.tagList \.tag-color/.test(css),
  'urgent card edge': /\.orderCard\.is-urgent/.test(css),
  'urgent sorts first': js.includes('Number(!!b.urgent)'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: latest card changes are published' : 'LIVE: still serving an older build');
