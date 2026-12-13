// Confirms the live GitHub Pages site serves the renamed stages and pcs counts.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const css = await (await fetch(`${base}styles.css?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const labels = ['Order written', 'Cutting', 'MM', 'Israil', 'Gridle', 'Ready'];
const checks = {
  'stage names updated': labels.every((l) => js.includes(`label: '${l}'`)),
  'old labels gone': labels.every((l) => js.includes(`label: '${l}'`)) &&
    // Old names may survive only inside the migration comments.
    !/label: '(MM done|Raw cutting|On machine|Gone for girdle|Stone ready)'/.test(js),
  'pcs dialog in html': html.includes('id="pcsDialog"'),
  'dialog styles': css.includes('.pcsDialog'),
  'pcs shown under ticks': css.includes('.tickPcs'),
  'pcs saved with tick': js.includes('pcs })'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: renamed stages and pcs counts are published' : 'LIVE: still serving an older build');
