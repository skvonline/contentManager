const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const helper = fs.readFileSync(`${__dirname}/../narrengipfel-images.js`, 'utf8');
const app = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');

test('website KI labels use the selected type and color without duplicating overlays', () => {
  class Element {
    constructor() { this.children = []; this.style = {}; }
    append(node) { node.parentElement = this; this.children.push(node); }
    remove() { this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); }
    querySelector(selector) { return this.children.find(child => selector.includes(`.${child.className}`)); }
  }
  const parent = new Element();
  const image = new Element();
  parent.append(image);
  const root = 'https://raw.githubusercontent.com/skvonline/skvonline.github.io/abc123/';
  const context = vm.createContext({ URL, window: {}, getComputedStyle: () => ({ position: 'static' }),
    document: { baseURI: `${root}narrengipfel/index.html`, createElement: () => new Element(),
      querySelector: selector => selector === '.sng-logo' ? image : null, querySelectorAll: () => [] } });
  vm.runInContext(helper, context);
  const content = { logo: { src: '/src/img/logo.png', ki: true, teilweiseKi: false, theme: 'white' } };
  context.window.applyNarrengipfelImageLabels(content, root);
  assert.equal(parent.children.length, 2);
  assert.equal(parent.children[1].src, `${root}src/img/ki_labels/ki_white.png`);
  assert.equal(image.draggable, false);
  let prevented = false;
  image.oncontextmenu({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  context.window.applyNarrengipfelImageLabels(content, root);
  assert.equal(parent.children.length, 2);
  content.logo = { ...content.logo, ki: false, teilweiseKi: true, theme: 'black' };
  context.window.applyNarrengipfelImageLabels(content, root);
  assert.equal(parent.children[1].src, `${root}src/img/ki_labels/teilweise_ki_black.png`);
  content.logo.ki = true;
  context.window.applyNarrengipfelImageLabels(content, root);
  assert.equal(parent.children.length, 1);
});

test('website label migration adds the shared renderer once and fails on unknown source', () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(helper, context);
  const start = app.indexOf('function upgradeNarrengipfelImageSource(');
  vm.runInContext(app.slice(start, app.indexOf('\nconst narrengipfelFieldInfo', start)), context);
  const original = 'async function loadNarrengipfelContent() { const content = {}; document.title = `${content.title} | SKV`; }';
  const upgraded = context.upgradeNarrengipfelImageSource(original);
  new vm.Script(upgraded);
  assert.ok(upgraded.includes('applyNarrengipfelImageLabels(content);'));
  assert.equal(context.upgradeNarrengipfelImageSource(upgraded), upgraded);
  assert.throws(() => context.upgradeNarrengipfelImageSource('unknown source'), /nicht automatisch/);
});
