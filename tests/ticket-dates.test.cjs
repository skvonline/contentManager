const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(`${__dirname}/../ticket-dates.js`, 'utf8'), context);
const data = () => ({
  visibleFrom: '2026-09-04T00:00:00',
  visibleUntil: '2026-11-24T00:00:00',
  preOrder: '2026-09-23T18:00', sale: '2026-10-15T20:00',
  pickups: [{ start: '2026-10-14T15:00', end: '20:00' }, { start: '2026-10-15T15:00', end: '20:00' }],
  location: 'Alle Termine finden im Sportis Sandersdorf statt.'
});
test('exports matching datetime and visible dates with hidden and both timezone offsets', () => {
  const html = context.renderTicketDatesBlock(data());
  assert.equal(context.validateTicketDates(data()).length, 0);
  assert.match(html, /data-publish-at="2026-09-04T00:00:00\+02:00"/);
  assert.match(html, /data-delete-at="2026-11-24T00:00:00\+01:00" hidden/);
  assert.match(html, /datetime="2026-09-23T18:00">23.09.2026 ab 18:00 Uhr/);
  assert.match(html, /datetime="2026-10-14T15:00">14.10.2026 von 15:00 bis 20:00 Uhr/);
  const changed = data();
  changed.pickups.push({ start: '2026-10-16T16:00', end: '19:30' });
  changed.location = '<img src=x onerror=alert(1)>';
  assert.match(context.renderTicketDatesBlock(changed), /16.10.2026 von 16:00 bis 19:30 Uhr/);
  assert.match(context.renderTicketDatesBlock(changed), /&lt;img/);
});
test('updates only the identified section, including when nested in another section', () => {
  const prefix = '<!DOCTYPE html>\r\n<section class="faq-page"><h1>Kartenverkauf</h1>\r\n';
  const suffix = '\r\n<div data-faq-source="../../src/data/faqs/kartenverkauf.json">FAQ</div></section><footer>Fußzeile</footer>';
  const old = '<section class="other ticket-dates" hidden><section>nested</section></section>';
  const updated = context.updateTicketDatesHtml(prefix + old + suffix, data());
  assert.ok(updated.startsWith(prefix));
  assert.ok(updated.endsWith(suffix));
  const target = '<header>Neuer Header im Ziel-Branch</header>' + old + '<footer>Neuer Footer</footer>';
  const merged = context.mergeTicketDatesHtml(target, updated);
  assert.ok(merged.startsWith('<header>Neuer Header im Ziel-Branch</header>'));
  assert.ok(merged.endsWith('<footer>Neuer Footer</footer>'));
  assert.ok(merged.includes('23.09.2026 ab 18:00 Uhr'));
  assert.throws(() => context.findTicketDatesBlock('<section class="ticket-dates-list"></section>'));
  assert.throws(() => context.findTicketDatesBlock(old + old));
  assert.throws(() => context.findTicketDatesBlock('<section class="ticket-dates">'));
});
test('rejects impossible dates, reversed windows, invalid offsets and pickup end times', () => {
  for (const patch of [
    { visibleFrom: '2026-02-30T00:00:00' },
    { visibleUntil: '2026-01-01T00:00:00' },
    { preOrder: '2026-13-01T18:00' }, { sale: '' }, { pickups: [] }, { location: '' },
    { pickups: [{ start: '2026-10-14T15:00', end: '14:00' }] },
    { pickups: [{ start: '2026-10-14T15:00', end: '25:00' }] }
  ]) {
    assert.ok(context.validateTicketDates({ ...data(), ...patch }).length > 0, JSON.stringify(patch));
  }
  assert.equal(context.ticketBerlinTimestamp('2026-07-01T12:00:00'), '2026-07-01T12:00:00+02:00');
  assert.equal(context.ticketBerlinTimestamp('2026-12-01T12:00:00'), '2026-12-01T12:00:00+01:00');
  assert.equal(context.ticketBerlinTimestamp('2026-03-29T02:30:00'), null);
  assert.equal(context.ticketBerlinTimestamp('2026-10-25T02:30:00'), '2026-10-25T02:30:00+02:00');
  assert.equal(context.ticketBerlinLocal('2026-12-01T11:00:00Z'), '2026-12-01T12:00:00');
});
test('form serializes datetime-local seconds and pickup rows without changing formats', () => {
  const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');
  const inputs = [
    { dataset: { field: 'visibleFrom', fieldType: 'localDatetime' }, step: '1', value: '2026-09-04T00:00' },
    { dataset: { field: 'sale', fieldType: 'localDatetime' }, step: '60', value: '2026-10-15T20:00' }
  ];
  const block = { dataset: { field: 'pickups', fieldType: 'list' }, querySelectorAll: () => [
    { querySelectorAll: () => [
      { dataset: { subField: 'start', fieldType: 'localDatetime' }, value: '2026-10-14T15:00' },
      { dataset: { subField: 'end', fieldType: 'clock' }, value: '20:00' }
    ] }
  ] };
  const entry = { querySelector: () => null, querySelectorAll: selector => selector.startsWith('input') ? inputs : [block] };
  const ctx = vm.createContext({ typeSelect: { value: 'ticket-dates' }, specs: {}, isManagedFileType: () => false });
  const start = source.indexOf('function readEntry(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), ctx);
  const result = ctx.readEntry(entry);
  assert.equal(result.visibleFrom, '2026-09-04T00:00:00');
  assert.equal(result.sale, '2026-10-15T20:00');
  assert.equal(result.pickups[0].start, '2026-10-14T15:00');
  assert.equal(result.pickups[0].end, '20:00');
});
