// Checks the phone layout rules in docs/styles.css without a browser:
// confirms the correct media queries exist and that nothing forces a wider
// page than a phone shows.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const css = fs.readFileSync(new URL('../docs/styles.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');

// 1. The page must declare a device-width viewport or phones render it 980px wide.
assert.match(html, /name="viewport"[^>]*width=device-width/, 'missing responsive viewport meta tag');

// 2. Braces balanced.
assert.equal((css.match(/{/g) ?? []).length, (css.match(/}/g) ?? []).length, 'unbalanced CSS braces');

// 3. Pull out the phone media block.
const phoneStart = css.indexOf('@media (max-width: 640px)');
assert.ok(phoneStart > -1, 'missing phone breakpoint');
const phoneBlock = css.slice(phoneStart, css.indexOf('@media (max-width: 380px)'));
assert.ok(phoneBlock.length > 200, 'phone block looks empty');

const expectInPhone = {
  'filters stack vertically': /\.filters\s*{[^}]*flex-direction:\s*column/,
  'form line labels hidden': /\.lineHead\s*{[^}]*display:\s*none/,
  'line rows two columns': /\.lineRow\s*{[^}]*grid-template-columns:\s*1fr 1fr/,
  'shape spans the row': /\.lineRow \.shape\s*{[^}]*grid-column:\s*1 2? ?\/ -1/,
  'action buttons stack': /\.orderActions\s*{[^}]*flex-direction:\s*column/,
  'smaller stage labels': /\.stageTrack li\s*{[^}]*font-size:\s*0\.66rem/,
  'topbar compact': /\.topbar\s*{[^}]*padding:\s*10px 14px/,
};
for (const [name, pattern] of Object.entries(expectInPhone)) {
  assert.match(phoneBlock, pattern, `phone rules missing: ${name}`);
}

// 4. iOS zooms on focus below 16px, so every text input needs font-size 16px.
for (const rule of ['label input, label select, label textarea', '.lineRow input', '.filters input, .filters select']) {
  const at = css.indexOf(rule + ' {');
  assert.ok(at > -1, `missing rule: ${rule}`);
  const body = css.slice(at, css.indexOf('}', at));
  assert.match(body, /font-size:\s*16px/, `${rule} must set font-size: 16px for iOS`);
}

// 5. Newer CSS must not assume more width than a phone has.
// A bare min-width would create sideways scrolling.
assert.doesNotMatch(css, /min-width:\s*\d{3,}px/, 'a large min-width would break narrow screens');

console.log('responsive checks:');
console.log('  viewport meta       ok');
console.log('  phone breakpoint    ok (<=640px, tighter <=380px)');
for (const name of Object.keys(expectInPhone)) console.log(`  ${name.padEnd(19)} ok`);
console.log('  inputs 16px (no iOS zoom) ok');
console.log('all responsive checks passed');
