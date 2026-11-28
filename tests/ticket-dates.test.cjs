const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');
const context = vm.createContext({ isManagedFileType: () => false });
vm.runInContext(fs.readFileSync(`${__dirname}/../ticket-dates.js`, 'utf8'), context);
vm.runInContext(source.slice(0, source.indexOf('const typeSelect =')), context);
for (const name of ['readEntry', 'validate', 'getDataPath', 'fromTimeInputValue']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}

const pickerStart = source.indexOf('const pendingDownloadLists');
vm.runInContext(source.slice(pickerStart, source.indexOf('function readEntry(', pickerStart)), context);

function ticketDates() {
  return {
    publishAt: '2026-09-04T00:00:00+02:00',
    deleteAt: '2026-11-24T00:00:00+01:00',
    steps: [
      { title: 'Vorbestellung', dates: [{ datetime: '2026-09-23T18:00', label: '23.09.2026 ab 18 Uhr' }] },
      { title: 'Abholung', dates: [
        { datetime: '2026-10-14T15:00', label: '14.10.2026 von 15 bis 20 Uhr' },
        { datetime: '2026-10-15T15:00', label: '15.10.2026 von 15 bis 20 Uhr' }
      ] }
    ],
    location: 'Sportis Sandersdorf'
  };
}

function list(name, rows) {
  return { dataset: { field: name }, listContainer: { children: rows } };
}
function row(fields, nested = [], originalData = {}) {
  return {
    originalData,
    querySelectorAll: selector => selector === ':scope > .list-block'
      ? nested
      : Object.entries(fields).map(([subField, value]) => ({ dataset: { subField }, value }))
  };
}
function entry(inputs, lists = []) {
  return {
    querySelector: () => null,
    querySelectorAll: selector => selector.startsWith('input')
      ? Object.entries(inputs).map(([field, input]) => ({ ...input, dataset: { field, fieldType: input.type } }))
      : lists
  };
}

test('serializes the shared JSON with ordered steps, multiple dates, and original timezone offsets', () => {
  const expected = ticketDates();
  expected.steps[1].dates[0].custom = 'retained';
  context.typeSelect = { value: 'ticket-dates' };
  const { steps, ...timestampsAndLocation } = expected;
  const form = entry(Object.fromEntries(Object.entries(timestampsAndLocation).map(([key, value]) => [key, { value }])),
    [list('steps', steps.map(step => row({ title: step.title }, [
      list('dates', step.dates.map(({ datetime, label, ...original }) => row({ datetime, label }, [], original)))
    ])))]);
  context.entriesEl = { querySelectorAll: () => [form] };
  const output = context.readEntry(form);
  assert.deepEqual(JSON.parse(JSON.stringify(output)), expected);
  assert.equal(context.validate([output], 'ticket-dates').length, 0);
  assert.equal(context.getDataPath(), 'src/data/ticket-dates.json');
});

test('rejects missing offsets, invalid dates, reversed windows and incomplete nested rows', () => {
  for (const patch of [
    { publishAt: '2026-02-30T00:00:00+01:00' },
    { publishAt: '2026-09-04T00:00:00' },
    { publishAt: '2026-09-04T00:00:00+24:00' },
    { publishAt: '2026-10-25T02:30:00+01:00', deleteAt: '2026-10-25T02:45:00+02:00' },
    { steps: [] }, { steps: [null] }, { steps: [{ title: 'Abholung', dates: [] }] },
    { steps: [{ title: 'Abholung', dates: [{ datetime: '2026-10-14T24:00', label: 'Abholung' }] }] },
    { steps: [{ title: 'Abholung', dates: [{ datetime: '2026-10-14T15:00', label: '' }] }] }
  ]) {
    assert.ok(context.validateTicketDates({ ...ticketDates(), ...patch }).length > 0, JSON.stringify(patch));
  }
  assert.equal(context.validateTicketDates({
    ...ticketDates(), publishAt: '2026-10-25T02:30:00+02:00', deleteAt: '2026-10-25T02:15:00+01:00'
  }).length, 0);
});

test('event download checkboxes preserve imported order and append newly checked downloads', async () => {
  const makeElement = () => ({
    children: [], dataset: {}, listeners: {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(type, callback) { this.listeners[type] = callback; },
    setAttribute() {}
  });
  context.document = { createElement: makeElement };
  context.getSourceBranch = () => 'test/downloads';
  context.resetValidationUi = () => {};
  let requests = 0;
  context.fetch = async url => {
    requests++;
    assert.match(url, /test%2Fdownloads\/src\/data\/downloads\.json$/);
    return { ok: true, json: async () => [
      { id: 'muttizettel', title: 'Muttizettel' },
      { id: 'anmeldung', title: 'Anmeldung' },
      { title: 'Ohne ID' }
    ] };
  };
  const group = context.createDownloadSelection({ label: 'Verknüpfte Downloads' }, ['anmeldung', 'old']);
  await group.refreshOptions();
  assert.equal(requests, 1);
  const list = group.children[2];
  assert.deepEqual(Array.from(list.children, label => label.children[1]), ['Muttizettel', 'Anmeldung', 'old (bereits verknüpft)']);
  const [newDownload, existing, missing] = list.children.map(label => label.children[0]);
  assert.deepEqual([newDownload.checked, existing.checked, missing.checked], [false, true, true]);
  newDownload.checked = true;
  newDownload.listeners.change();
  context.typeSelect = { value: 'events' };
  const form = entry({
    ende: { type: 'time', value: '01:00' },
    showTicketDates: { type: 'checkbox', checked: true }
  });
  form.originalData = { downloadIds: ['anmeldung', 'old'] };
  form.querySelector = selector => selector === '[data-download-selection]' ? group : null;
  assert.deepEqual(JSON.parse(JSON.stringify(context.readEntry(form))), {
    ende: '01:00 Uhr', downloadIds: ['anmeldung', 'old', 'muttizettel'], showTicketDates: true
  });
  for (const checkbox of [newDownload, existing, missing]) {
    checkbox.checked = false;
    checkbox.listeners.change();
  }
  assert.equal(context.readEntry(form).downloadIds, undefined);
});
