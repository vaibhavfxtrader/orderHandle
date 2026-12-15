// Confirms the live GitHub Pages site serves the sign-in screen and the
// order features the repo now has.
const base = 'https://vaibhavfxtrader.github.io/orderHandle/';
const t = Date.now();

const html = await (await fetch(`${base}?t=${t}`)).text();
const js = await (await fetch(`${base}app.js?t=${t}`)).text();

const checks = {
  'sign-in screen': html.includes('id="loginView"'),
  'sign out button': html.includes('id="logoutBtn"'),
  'login applied on load': js.includes('applyLogin();'),
};

for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'OK  ' : 'FAIL', name);
console.log(Object.values(checks).every(Boolean) ? 'LIVE: site is up to date' : 'LIVE: still serving an older build');
