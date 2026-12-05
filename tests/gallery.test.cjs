const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');
function loadFunction(name, context) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\nfunction ', start + 1);
  vm.runInContext(source.slice(start, end), context);
}
function setup(kind = 'image', value = 'example.jpg') {
  const metadata = {
    '[data-image-meta="ki"]': { checked: false },
    '[data-image-meta="teilweiseKi"]': { checked: false },
    '[data-image-meta="theme"]': { value: '' }
  };
  const input = { value, dataset: { field: 'image', fieldType: 'image', mediaType: kind,
    filenameOnly: 'true', pathPrefix: './src/img/gallerys/home-gallery/' },
    closest: () => ({ querySelector: (key) => metadata[key] }) };
  const entry = { querySelector: () => input,
    querySelectorAll: (selector) => selector.startsWith('input') ? [input] : [] };
  const context = vm.createContext({
    typeSelect: { value: 'gallery' },
    specs: { gallery: { fields: [{ name: 'image', type: 'image', required: true }] } },
    entriesEl: { querySelectorAll: () => [entry] },
    galleryTexts: [{ id: 'welcome' }], galleryTextsBranch: 'main', getSourceBranch: () => 'main',
    getActiveGalleryName: () => 'home-gallery'
  });
  for (const name of ['getFilenameOnly', 'getImageSrc', 'readEntry', 'validate']) loadFunction(name, context);
  return { context, input, entry, metadata };
}
const media = (src) => ({ src, ki: false, teilweiseKi: false });
test('image and video entries serialize and validate with exactly one medium', () => {
  for (const kind of ['image', 'video']) {
    const { context, entry } = setup(kind, `example.${kind === 'video' ? 'mp4' : 'jpg'}`);
    const result = context.readEntry(entry);
    assert.deepEqual(Object.keys(result), [kind]);
    assert.equal(result[kind].src, `./src/img/gallerys/home-gallery/example.${kind === 'video' ? 'mp4' : 'jpg'}`);
    assert.equal(result[kind].poster, undefined);
    assert.equal(context.validate([{ ...result, textId: 'welcome' }], 'gallery').length, 0);
  }
});
test('external video URL and KI metadata survive export', () => {
  const { context, input, entry, metadata } = setup('video', 'https://example.org/movie.mp4');
  input.dataset.filenameOnly = 'false';
  metadata['[data-image-meta="teilweiseKi"]'].checked = true;
  metadata['[data-image-meta="theme"]'].value = 'white';
  const result = context.readEntry(entry);
  assert.equal(result.video.src, input.value);
  assert.equal(result.video.teilweiseKi, true);
  assert.equal(result.video.theme, 'white');
  assert.equal(context.validate([{ ...result, textId: 'welcome' }], 'gallery').length, 0);
});
test('missing media, both media and invalid KI metadata are rejected', () => {
  const { context } = setup();
  for (const entry of [{}, { image: media('a.jpg'), video: media('a.mp4') },
    { video: { ...media('a.mp4'), ki: true } },
    { video: { ...media('a.mp4'), ki: true, teilweiseKi: true, theme: 'white' } }]) {
    assert.ok(context.validate([entry], 'gallery').length > 0);
  }
  for (const name of ['home-gallery', 'sponsors', 'other-gallery']) {
    context.getActiveGalleryName = () => name;
    assert.equal(context.validate([{ video: media('a.mp4'), textId: 'welcome' }], 'gallery').length, name === 'home-gallery' ? 0 : 1);
  }
  assert.equal(context.validate([{ image: media('a.jpg') }], 'gallery').length, 0);
});
test('active videos are protected from repository deletion', () => {
  const context = vm.createContext({ pendingGalleryRepoDeletes: new Set(['video.mp4', 'unused.jpg']) });
  loadFunction('prunePendingGalleryDeletes', context);
  context.prunePendingGalleryDeletes([{ video: { src: './video.mp4' } }]);
  assert.deepEqual([...context.pendingGalleryRepoDeletes], ['unused.jpg']);
});

test('video poster survives export, images do not inherit a poster', () => {
  for (const kind of ['image', 'video']) {
    const { context, entry, input } = setup(kind);
    input.dataset.videoPoster = './preview.jpg';
    assert.equal(context.readEntry(entry)[kind].poster, kind === 'video' ? './preview.jpg' : undefined);
  }
});
test('text references distinguish default, explicit null and selected IDs', () => {
  const { context } = setup();
  for (const [value, expected] of [['', undefined], ['__no_text__', null], ['session', 'session']]) {
    const input = { dataset: { field: 'textId', fieldType: 'textReference' }, value };
    const entry = { querySelectorAll: selector => selector.startsWith('input') ? [input] : [] };
    assert.equal(context.readEntry(entry).textId, expected);
  }
});
test('home gallery accepts default, null and unknown text IDs', () => {
  const { context } = setup();
  for (const textId of [undefined, null, '', 'missing']) {
    assert.equal(context.validate([{ image: media('a.jpg'), textId }], 'gallery').length, 0);
  }
  const valid = { image: media('a.jpg'), textId: 'welcome' };
  assert.equal(context.validate([valid], 'gallery').length, 0);
  context.galleryTextsBranch = 'another-branch';
  assert.equal(context.validate([valid], 'gallery').length, 0);
  context.getActiveGalleryName = () => 'sponsors';
  assert.equal(context.validate([{ image: media('a.jpg') }], 'gallery').length, 0);
});
test('dropdown preserves default, null, unknown and available references', () => {
  const { context } = setup();
  context.document = { createElement: () => ({}) };
  context.galleryTexts = [{ id: 'welcome' }, { id: 'session' }];
  loadFunction('populateGalleryTextSelect', context);
  const select = { options: [], replaceChildren() { this.options = []; }, append(option) { this.options.push(option); } };
  for (const value of [undefined, null, 'missing', 'session']) {
    context.populateGalleryTextSelect(select, value);
    assert.deepEqual(select.options.map(option => option.value), ['', '__no_text__', 'welcome', 'session', ...(value === 'missing' ? ['missing'] : [])]);
    assert.equal(select.value, value === null ? '__no_text__' : (value || ''));
    assert.notEqual(select.options[0].disabled, true);
  }
});
test('preview respects all formats, legacy fields, line breaks and plain text', () => {
  const context = vm.createContext({});
  loadFunction('normalizeGalleryCountdown', context);
  loadFunction('parseGalleryDateTime', context);
  loadFunction('getGalleryTextPreview', context);
  const now = new Date(2026, 10, 11, 11, 10).getTime();
  for (const format of ['headline-subline', 'topline-headline', 'topline-headline-subline',
    'countdown-subline', 'topline-countdown', 'topline-countdown-subline']) {
    const parts = context.getGalleryTextPreview('a', [{ id: 'a', format,
      topline: 'Oben', headline: '<b>Hallo</b>\nWelt', subline: 'Unten', countdown: '2026-11_11_11:11' }], now);
    assert.deepEqual(Array.from(parts, part => part.field), format.split('-'));
    const headline = parts.find(part => part.field === 'headline');
    if (headline) assert.equal(headline.value, '<b>Hallo</b>\nWelt');
    const countdown = parts.find(part => part.field === 'countdown');
    if (countdown) assert.equal(countdown.value, '0 Tage  0 Stunden  1 Minuten  0 Sekunden');
  }
  const legacy = context.getGalleryTextPreview('a', [{ id: 'a', format: 'unknown', title: 'Alt', text: 'Text' }]);
  assert.deepEqual(Array.from(legacy, part => part.value), ['Alt', 'Text']);
  assert.equal(context.getGalleryTextPreview('missing', []).length, 2);
  const withButton = context.getGalleryTextPreview('a', [
    { id: 'a', headline: 'Kartenverkauf', buttonLabel: 'Infos', buttonUrl: '/faq/kartenverkauf/' }
  ]);
  assert.equal(withButton.at(-1).field, 'button');
  assert.equal(withButton.at(-1).value, 'Infos');
  const expires = new Date(2026, 11, 5, 15, 0).getTime();
  const expiring = [{ id: 'a', headline: 'Kartenverkauf', buttonLabel: 'Infos',
    buttonUrl: '/faq/kartenverkauf/', buttonExpiresAt: '2026-12-05-15:00' }];
  assert.equal(context.getGalleryTextPreview('a', expiring, expires - 1).at(-1).field, 'button');
  assert.equal(context.getGalleryTextPreview('a', expiring, expires).length, 1);
});
test('countdown preview resolves follow-up texts and handles cycles and invalid dates', () => {
  const context = vm.createContext({});
  loadFunction('normalizeGalleryCountdown', context);
  loadFunction('parseGalleryDateTime', context);
  loadFunction('getGalleryTextPreview', context);
  const now = new Date(2026, 10, 12).getTime();
  const a = { id: 'a', format: 'countdown-subline', countdown: '2026-11_11_11:11', text_id: 'b' };
  const b = { ...a, id: 'b', text_id: 'welcome' };
  const welcome = { id: 'welcome', headline: 'Willkommen' };
  assert.equal(context.getGalleryTextPreview('a', [a, b, welcome], now)[0].value, 'Willkommen');
  for (const texts of [[a], [a, { ...b, text_id: 'a' }]]) {
    assert.equal(context.getGalleryTextPreview('a', texts, now)[0].value, '0 Tage  0 Stunden  0 Minuten  0 Sekunden');
  }
  assert.equal(context.getGalleryTextPreview('a', [{ ...a, countdown: '2026-02_30_11:11' }], now)[0].value, 'Countdown nicht verfügbar');
});
test('ticket schedule preview uses the fallback outside the sale window', () => {
  const context = vm.createContext({});
  loadFunction('normalizeGalleryCountdown', context);
  loadFunction('parseGalleryDateTime', context);
  loadFunction('getGalleryTextPreview', context);
  const texts = [{ id: 'sale', format: 'ticket-schedule', headline: 'Kartenverkauf', text_id: 'welcome' },
    { id: 'welcome', headline: 'Willkommen' }];
  const schedule = { publishAt: '2026-12-01T00:00:00Z', deleteAt: '2027-01-01T00:00:00Z',
    steps: [{ title: 'Freier Verkauf', dates: [{ label: '17.12.2026' }] }] };
  const preview = date => context.getGalleryTextPreview('sale', texts, Date.parse(date), schedule);
  assert.equal(preview('2026-11-30T23:59:59Z')[0].value, 'Willkommen');
  assert.match(preview('2026-12-01T00:00:00Z')[1].value, /Freier Verkauf.*17.12.2026/);
  assert.equal(preview('2027-01-01T00:00:00Z')[0].value, 'Willkommen');
});

test('header text validation checks dates, unique IDs and follow-up references', () => {
  const { context } = setup();
  loadFunction('normalizeGalleryCountdown', context);
  loadFunction('parseGalleryDateTime', context);
  context.specs['home-gallery-texts'] = { fields: [] };
  const welcome = { id: 'welcome', format: 'headline-subline', headline: 'Hallo' };
  const countdown = { id: 'session', format: 'countdown-subline', countdown: '2026-11-11-11:11', text_id: 'welcome' };
  const validate = entries => {
    context.entriesEl = { querySelectorAll: () => entries.map(() => ({ querySelector: () => ({ value: '' }) })) };
    return context.validate(entries, 'home-gallery-texts');
  };
  assert.equal(validate([welcome, countdown]).length, 0);
  for (const date of ['2026-11_11_11:11', '2026-02-30-11:11', '2026-13-11-11:11', '2026-11-11-24:00', '2026-11-11-11:11:00', '']) {
    assert.ok(validate([welcome, { ...countdown, countdown: date }]).length > 0, date);
  }
  assert.ok(validate([welcome, { ...countdown, text_id: 'missing' }]).length > 0);
  assert.equal(validate([{ ...welcome, buttonLabel: 'Infos', buttonUrl: '/faq/kartenverkauf/' }]).length, 0);
  for (const buttonUrl of ['', '//external.example', 'javascript:alert(1)']) {
    assert.ok(validate([{ ...welcome, buttonLabel: 'Infos', buttonUrl }]).length > 0);
  }
  assert.ok(validate([{ ...welcome, buttonUrl: '/faq/' }]).length > 0);
  assert.ok(validate([welcome, { ...welcome }]).length > 0);
});
test('royals accept an omitted image or an image without src', () => {
  const { context } = setup();
  context.specs.royals = { fields: [] };
  assert.equal(context.validate([{}], 'royals').length, 0);
  assert.equal(context.validate([{ image: { ki: false, teilweiseKi: false } }], 'royals').length, 0);
});

test('existing live countdown date format renders like the documented format', () => {
  const context = vm.createContext({});
  loadFunction('normalizeGalleryCountdown', context);
  loadFunction('parseGalleryDateTime', context);
  loadFunction('getGalleryTextPreview', context);
  const now = new Date(2026, 10, 11, 11, 10).getTime();
  const text = { id: 'session-counter', format: 'topline-countdown-subline',
    topline: 'Die Session beginnt in', countdown: '2026-11-11-11:11', text_id: 'welcome' };
  const actual = context.getGalleryTextPreview(text.id, [text], now);
  const expected = context.getGalleryTextPreview(text.id, [{ ...text, countdown: '2026-11_11_11:11' }], now);
  assert.deepEqual(actual, expected);
  assert.equal(actual.find(part => part.field === 'countdown').value, '0 Tage  0 Stunden  1 Minuten  0 Sekunden');
  assert.equal(context.normalizeGalleryCountdown(text.countdown), '2026-11-11-11:11');
  assert.equal(context.normalizeGalleryCountdown('2026-11_11_11:11'), '2026-11-11-11:11');
});

test('header text form shows only format fields and refreshes local reference options', () => {
  const context = vm.createContext({ typeSelect: { value: 'home-gallery-texts' },
    document: { createElement: () => ({}) } });
  for (const name of ['getHomeGalleryTextFields', 'refreshHomeGalleryTextForms']) loadFunction(name, context);
  function entry(id, format, reference = '') {
    const inputs = Object.fromEntries(['id', 'format', 'topline', 'headline', 'subline', 'countdown', 'text_id', 'buttonLabel', 'buttonUrl', 'buttonExpiresAt'].map(field => {
      const wrapper = { hidden: false, classList: { toggle(_className, hidden) { wrapper.hidden = hidden; } } };
      const input = { value: '', dataset: { field }, closest: () => wrapper, options: [],
        replaceChildren() { this.options = []; this.value = ''; }, append(option) { this.options.push(option); } };
      return [field, input];
    }));
    inputs.id.value = id;
    inputs.format.value = format;
    inputs.text_id.dataset.selectedTextId = reference;
    return { inputs, querySelector: selector => inputs[selector.match(/data-field="([^"]+)"/)[1]],
      querySelectorAll: () => Object.values(inputs) };
  }
  const countdown = entry('session', 'topline-countdown-subline', 'welcome');
  let entries = [countdown];
  context.entriesEl = { querySelectorAll: () => entries };
  context.refreshHomeGalleryTextForms();
  assert.equal(countdown.inputs.text_id.value, '');
  const welcome = entry('welcome', 'headline-subline');
  entries.push(welcome);
  context.refreshHomeGalleryTextForms();
  assert.equal(countdown.inputs.text_id.value, 'welcome');
  for (const format of ['headline-subline', 'topline-headline', 'topline-headline-subline',
    'countdown-subline', 'topline-countdown', 'topline-countdown-subline']) {
    countdown.inputs.format.value = format;
    context.refreshHomeGalleryTextForms();
    const active = ['id', 'format', 'buttonLabel', 'buttonUrl', 'buttonExpiresAt', ...format.split('-'), ...(format.includes('countdown') ? ['text_id'] : [])];
    for (const [field, input] of Object.entries(countdown.inputs)) {
      assert.equal(input.disabled, !active.includes(field), `${format}: ${field}`);
      assert.equal(input.closest().hidden, !active.includes(field));
    }
  }
  welcome.inputs.id.value = 'greeting';
  context.refreshHomeGalleryTextForms();
  assert.deepEqual(countdown.inputs.text_id.options.map(option => option.value), ['', 'session', 'greeting']);
  assert.equal(countdown.inputs.text_id.value, '');
  entries = [countdown];
  context.refreshHomeGalleryTextForms();
  assert.deepEqual(countdown.inputs.text_id.options.map(option => option.value), ['', 'session']);
});

test('countdown date/time picker imports both formats and exports the gallery format', () => {
  const { context } = setup();
  for (const name of ['normalizeGalleryCountdown', 'toGalleryDateTimeInputValue', 'fromDateTimeInputValue']) loadFunction(name, context);
  for (const value of ['2026-11_11_11:11', '2026-11-11-11:11']) {
    assert.equal(context.toGalleryDateTimeInputValue(value), '2026-11-11T11:11');
  }
  assert.equal(context.toGalleryDateTimeInputValue(undefined), '');
  const input = { value: '2026-11-11T11:11', dataset: { field: 'countdown', fieldType: 'galleryDatetime' } };
  const entry = { querySelectorAll: selector => selector.startsWith('input') ? [input] : [] };
  assert.equal(context.readEntry(entry).countdown, '2026-11-11-11:11');
});

test('format switching excludes inactive values without erasing them', () => {
  const { context } = setup();
  const input = { value: 'Begrüßung', dataset: { field: 'headline', fieldType: 'textarea', formatInactive: 'true' } };
  const entry = { querySelectorAll: selector => selector.startsWith('input') ? [input] : [] };
  assert.equal(context.readEntry(entry).headline, undefined);
  assert.equal(input.value, 'Begrüßung');
  input.dataset.formatInactive = 'false';
  assert.equal(context.readEntry(entry).headline, 'Begrüßung');
});
