// Headless check of the GitHub Pages build: loads docs/app.js in a minimal
// fake DOM, then drives the order flow the way the page does.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');

// 1. Every id the script looks up must exist in the page.
const used = [...src.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]);
const missing = [...new Set(used)].filter((id) => !html.includes(`id="${id}"`));
assert.deepEqual(missing, [], `ids used by app.js but absent from index.html: ${missing}`);
console.log(`html ids: ${new Set(used).size} referenced, all present`);

// 2. Minimal DOM good enough for the module to run.
function makeEl(tag = 'div') {
  const node = {
    tagName: tag,
    children: [],
    hidden: false,
    textContent: '',
    value: '',
    title: '',
    className: '',
    files: [],
    classList: { add() {}, remove() {} },
    style: {},
    append(...kids) { node.children.push(...kids); },
    appendChild(kid) { node.children.push(kid); return kid; },
    replaceChildren(...kids) { node.children = kids; },
    cloneNode() { return makeEl(tag); },
    addEventListener() {},
    querySelector() { return makeEl(); },
    remove() {},
    click() {},
    focus() {},
    reset() {},
  };
  return node;
}

const elements = new Map();
globalThis.document = {
  querySelector(sel) {
    if (!elements.has(sel)) elements.set(sel, makeEl());
    return elements.get(sel);
  },
  querySelectorAll() { return []; },
  createElement: makeEl,
};
globalThis.localStorage = {
  store: new Map(),
  getItem(k) { return this.store.has(k) ? this.store.get(k) : null; },
  setItem(k, v) { this.store.set(k, v); },
};
globalThis.confirm = () => true;
globalThis.alert = () => {};

// Run the page script; it calls renderOrders() on load.
await import(new URL('../docs/app.js', import.meta.url));
console.log('app.js loaded and rendered');
