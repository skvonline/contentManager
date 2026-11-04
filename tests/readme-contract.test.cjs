const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');
function setup(type = 'news') {
  const entry = { querySelector: selector => selector.startsWith('.list-block') ? { querySelectorAll: () => [] } : null, querySelectorAll: () => [] };
  const context = vm.createContext({ URL });
  vm.runInContext(source.slice(0, source.indexOf('const typeSelect =')), context);
  Object.assign(context, { typeSelect: { value: type }, entriesEl: { querySelectorAll: () => [entry] },
    getActiveGalleryName: () => 'home-gallery', dateRegex: /^\d{2}\.\d{2}\.\d{4}$/, windowRegex: /^\d{4}-\d{2}-\d{2}-\d{2}:\d{2}$/ });
  for (const name of ['formatDateWindow', 'parseDate', 'parseDateWindow', 'calculateNewsDeleteAt',
    'calculateEventDeleteAt', 'getImageSrc', 'readEntry', 'validateNarrengipfel', 'validate']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  }
  return { context, entry };
}
test('news expiry uses display date, including leap years, and ignores publishAt', () => {
  const { context } = setup();
  assert.equal(context.calculateNewsDeleteAt({ date: '01.01.2027', publishAt: '2026-01-01-00:00' }), '2028-01-01-23:59');
  assert.equal(context.calculateNewsDeleteAt({ date: '29.02.2024' }), '2025-02-28-23:59');
  assert.equal(context.calculateNewsDeleteAt({ date: '29.02.2025' }), null);
  assert.equal(context.calculateNewsDeleteAt({ publishAt: '2026-01-01-00:00' }), null);
  assert.equal(context.calculateEventDeleteAt({ date: '14.11.2026' }), '2026-11-14-23:59');
  assert.equal(context.parseDateWindow('2026-02-30-12:00'), null);
  assert.equal(context.parseDateWindow('2026-01-01-24:00'), null);
});
test('every documented template validates with its document shape', () => {
  const { context } = setup();
  const specs = vm.runInContext('specs', context);
  for (const type of ['news', 'events', 'vorstand', 'elferrat', 'royals', 'linktree', 'header-notices', 'faq', 'home-gallery-texts', 'gallery', 'special-faq', 'narrengipfel']) {
    context.typeSelect.value = type;
    assert.equal(context.validate([specs[type].template], type).length, 0, type);
  }
});
test('imported extra fields survive while cleared form fields disappear', () => {
  const { context, entry } = setup();
  entry.originalData = { title: 'Old', text: 'Old', custom: { keep: true }, large: true };
  const inputs = [{ dataset: { field: 'title', fieldType: 'text' }, value: 'New' },
    { dataset: { field: 'text', fieldType: 'textarea' }, value: '' }];
  entry.querySelectorAll = selector => selector.startsWith('input') ? inputs : [];
  context.isManagedFileType = () => false;
  const result = context.readEntry(entry);
  assert.equal(result.title, 'New');
  assert.equal(result.text, undefined);
  assert.equal(result.custom.keep, true);
  assert.equal(result.large, true);
});
test('narrengipfel rejects malformed quotes, invalid borders and invalid next windows', () => {
  const { context } = setup('narrengipfel');
  for (const quote of [{ text: 'Zitat' }, { text: 'Zitat', club: 'Verein', border: 'true' },
    { text: 'Zitat', club: 'Verein', colors: 'blue' }]) {
    assert.ok(context.validate([{ title: 'Titel', email: 'info@example.org', review: { quotes: [quote] } }], 'narrengipfel').length);
  }
  assert.ok(context.validate([{ next: { publishAt: '2026-02-30-12:00' } }], 'narrengipfel').length);
  assert.equal(context.validate([{ title: 'Titel', email: 'info@example.org', review: { quotes: [{ text: 'Zitat', club: 'Verein', border: false, colors: ['invalid', 'blue'] }] }, next: null }], 'narrengipfel').length, 0);
});
