// Checks the phone layout rules in docs/styles.css without a browser:
// confirms the correct media queries exist and that nothing forces a wider
// page than a phone shows.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync(new URL('../docs/styles.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

// The phone media block only.
const phoneStart = css.indexOf('@media (max-width: 760px)');
assert.ok(phoneStart > -1, 'missing phone breakpoint');
const phoneBlock = css.slice(phoneStart, css.indexOf('@media (max-width: 360px)'));
assert.ok(phoneBlock.length > 500, 'phone block looks empty');

const checks = {
  'viewport meta is device-width': () => assert.match(html, /name="viewport"[^>]*width=device-width/),
  'viewport-fit for notched phones': () => assert.match(html, /viewport-fit=cover/),
  'css braces balanced': () =>
    assert.equal((css.match(/{/g) ?? []).length, (css.match(/}/g) ?? []).length, 'unbalanced CSS braces'),
  'signed-in page leaves room for the tab bar': () => assert.match(phoneBlock, /body\.signed-in\s*{[^}]*padding-bottom:\s*calc\(74px/),
  'search and filter stack': () => assert.match(phoneBlock, /\.filters\s*{[^}]*flex-direction:\s*column/),
  'desktop tool buttons hidden on phone': () => assert.match(phoneBlock, /\.tools-row\s*{[^}]*display:\s*none/),
  'line rows become cards': () => assert.match(phoneBlock, /\.lineRow\s*{[^}]*border-radius:\s*10px/),
  'shape input spans the row': () => assert.match(phoneBlock, /\.lineRow \.shape\s*{[^}]*grid-column:\s*1 \/ -1/),
  'remove button is red on phone': () => assert.match(phoneBlock, /\.lineRow \.removeLine\s*{[^}]*color:\s*var\(--danger\)/),
  'order actions stack, primary on top': () => assert.match(phoneBlock, /\.orderActions\s*{[^}]*flex-direction:\s*column-reverse/),
  'action buttons are thumb sized': () => assert.match(phoneBlock, /\.orderActions button\s*{[^}]*min-height:\s*48px/),
  'tab bar is fixed for signed-in phones': () => assert.match(phoneBlock, /body\.signed-in \.tabbar\s*{[^}]*position:\s*fixed/),
  'tab bar hidden until signed in': () => assert.match(phoneBlock, /\.tabbar\s*{[^}]*display:\s*none/),
  'signed-in class is tied to approval state': () => assert.match(js, /classList\.toggle\('signed-in', signedIn\)/),
  'tab bar respects safe area': () => assert.match(phoneBlock, /\.tabbar\s*{[^}]*padding-bottom:\s*var\(--safe-bottom\)/),
  'three tabs': () =>
    assert.equal((html.match(/class="tab[^"]*"[^>]*data-tab=|data-tab="[a-z]+"/g) ?? []).length, 3),
  'tools sheet hidden until opened': () => assert.match(html, /class="sheet" id="moreMenu" hidden/),
  'phone stages reflow into readable rows': () => assert.match(phoneBlock, /\.stageTrack\s*{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/),
  'stage connector hidden on phone': () => assert.match(phoneBlock, /\.stageTrack::before\s*{[^}]*display:\s*none/),
  'mobile order cards cannot force horizontal overflow': () => assert.match(phoneBlock, /\.orderCard\s*{[^}]*overflow:\s*hidden/),
};

for (const [name, check] of Object.entries(checks)) {
  check();
  console.log(`  ok  ${name}`);
}

// iOS zooms on focus below 16px, so every text input needs font-size 16px.
for (const rule of ['label input, label select, label textarea', '.lineRow input', '.filters input, .filters select']) {
  const at = css.indexOf(rule + ' {');
  assert.ok(at > -1, `missing rule: ${rule}`);
  assert.match(css.slice(at, css.indexOf('}', at)), /font-size:\s*16px/, `${rule} must set font-size: 16px`);
}
console.log('  ok  inputs are 16px (no iOS zoom)');

// Every element the sheet and tab bar use must exist, or taps do nothing.
for (const id of ['moreMenu', 'toolsRow', 'storageNote', 'whoNote']) {
  assert.ok(html.includes(`id="${id}"`), `missing id in html: ${id}`);
}
assert.match(js, /function openSheet\(\)/, 'missing openSheet');
assert.match(js, /data-sheet/, 'sheet actions not wired');
console.log('  ok  tab bar and tools sheet are wired');

// No rule may demand more width than a small phone has.
assert.doesNotMatch(css, /min-width:\s*[4-9]\d{2,}px/, 'a large min-width would break narrow screens');
console.log('  ok  no oversized min-width');

console.log('all responsive checks passed');
