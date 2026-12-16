// Checks the fancy-shape drawer in the GitHub Pages build: the canvas wiring,
// that a drawing is saved onto the order line with its own size, and that a
// sketch with no strokes is treated as "no drawing".
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../docs/styles.css', import.meta.url), 'utf8');

function makeEl(tag = 'div') {
  const node = {
    tagName: tag,
    children: [],
    hidden: false,
    textContent: '',
    value: '',
    title: '',
    className: '',
    disabled: false,
    files: [],
    handlers: {},
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    append(...kids) { node.children.push(...kids); },
    appendChild(kid) { node.children.push(kid); return kid; },
    replaceChildren(...kids) { node.children = kids; },
    cloneNode() { return makeEl(tag); },
    addEventListener(type, fn) { node.handlers[type] = fn; },
    setAttribute() {},
    querySelector() { return makeEl(); },
    remove() {},
    click() {},
    focus() {},
    select() {},
    reset() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 300 }; },
    setPointerCapture() {},
    getContext() {
      const noop = () => {};
      return {
        fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
        fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '',
      };
    },
  };
  return node;
}

const elements = new Map();
function getEl(sel) {
  if (!elements.has(sel)) {
    const node = makeEl();
    if (sel === '#orderCardTpl' || sel === '#lineRowTpl') node.content = { firstElementChild: makeEl() };
    elements.set(sel, node);
  }
  return elements.get(sel);
}

globalThis.document = {
  body: { classList: { toggle() {} } },
  querySelector: getEl,
  querySelectorAll: () => [],
  createElement: makeEl,
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
globalThis.window = { scrollTo() {} };
globalThis.confirm = () => true;
globalThis.alert = () => {};

// This scenario drives the order form directly, so sign in as the owner.
// (The login flow itself is covered by login.test.js.)
store.set('gemstone-login-name', 'vaibhavaiwebsite@gmail.com');
store.set('gemstone-owner', '1');
store.set('gemstone-staff-approvals', JSON.stringify({ 'vaibhavaiwebsite@gmail.com': 'edit' }));

await import(new URL('../docs/app.js', import.meta.url));

// 1. The markup has the drawer, the button and the preview area.
const markup = {
  'draw dialog': html.includes('id="drawDialog"'),
  'draw canvas': html.includes('id="drawCanvas"'),
  'fancy size input': html.includes('id="drawSize"'),
  'draw shape button on rows': html.includes('class="link drawShape"'),
  'thumb canvas on rows': html.includes('class="lineCanvas"'),
  'fancy preview area on cards': html.includes('class="fancyList"'),
};
for (const [name, ok] of Object.entries(markup)) assert.ok(ok, `missing: ${name}`);

// 2. The canvas must not scroll the page when dragging on a phone.
assert.match(css, /#drawCanvas\s*{[^}]*touch-action:\s*none/, 'canvas needs touch-action: none');

// 3. Drawing computes points from pointer position.
assert.match(src, /function canvasPoint\(event\)/, 'missing canvasPoint');
assert.match(src, /pointerdown', \(e\)/, 'missing pointerdown handler');
assert.match(src, /pointermove', \(e\)/, 'missing pointermove handler');

// 4. A drawing is saved with its size and strokes.
assert.match(src, /row\.fancy = \{ size, strokes \}/, 'drawing not saved onto the row');
assert.match(src, /fancy: row\.fancy \?\? null/, 'drawing not carried into the saved line');

// 5. An empty canvas clears the drawing instead of saving a blank.
assert.match(src, /strokes\.length === 0\) \{\s*row\.fancy = null;/, 'empty drawing should clear the fancy shape');

console.log('fancy shape checks:');
console.log('  drawer, canvas and size input present');
console.log('  row button + thumbnail, card preview present');
console.log('  drawing saved per line with its own size');
console.log('  empty drawing clears instead of saving');
console.log('all fancy-shape checks passed');
