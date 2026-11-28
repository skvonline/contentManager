const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8');
function setup(values) {
  const context = vm.createContext({ URL });
  vm.runInContext(source.slice(0, source.indexOf('const typeSelect =')), context);
  const inputs = Object.entries(values).map(([field, value]) => ({
    dataset: { field, fieldType: typeof value === 'object' ? 'json' : 'text' },
    value: typeof value === 'object' ? JSON.stringify(value) : value
  }));
  const entry = { querySelectorAll: selector => selector.startsWith('input') ? inputs : [],
    querySelector: selector => inputs.find(input => selector.includes(`"${input.dataset.field}"`)) };
  Object.assign(context, { typeSelect: { value: 'narrengipfel' }, isManagedFileType: () => false,
    entriesEl: { querySelectorAll: () => [entry, entry] }, outputEl: { textContent: '' } });
  for (const name of ['validateNarrengipfel', 'readEntry', 'validate', 'getOutputJson']) {
    const start = source.indexOf(`function ${name}(`);
    const end = source.indexOf('\nfunction ', start + 1);
    vm.runInContext(source.slice(start, end), context);
  }
  return { context, entry, inputs };
}
test('Narrengipfel preserves nested data and exports a single object', () => {
  const { context, entry } = setup({ title: 'Narrengipfel', email: 'info@example.org',
    media: { gallery: [{ src: '/image.jpg', alt: 'Bild', caption: '' }] },
    review: { video: { src: '/video.mp4', title: 'Rückblick', caption: '' } }, next: null });
  const data = context.readEntry(entry);
  assert.equal(context.validate([data], 'narrengipfel').length, 0);
  assert.equal(data.next, null);
  assert.equal(data.review.video.caption, '');
  assert.equal(data.media.gallery[0].src, '/image.jpg');
  context.outputEl.textContent = JSON.stringify(data);
  assert.equal(context.getOutputJson().title, 'Narrengipfel');
  context.outputEl.textContent = JSON.stringify([data]);
  assert.equal(context.getOutputJson(), null);
});
test('invalid JSON and multiple document entries prevent generation', () => {
  const { context, entry, inputs } = setup({ title: 'Narrengipfel', email: 'info@example.org', next: {} });
  inputs.find(input => input.dataset.field === 'next').value = '{broken';
  const data = context.readEntry(entry);
  assert.ok(context.validate([data], 'narrengipfel').some(error => error.text.includes('JSON-Objekt')));
  assert.ok(context.validate([data, data], 'narrengipfel').some(error => error.text.includes('genau einen')));
});
test('Narrengipfel rejects empty list entries and ambiguous email recipients', () => {
  const { context } = setup({});
  for (const email of [' info@example.org ', 'info@example.org,other@example.org', 'info@example.org?subject=test']) {
    assert.ok(context.validateNarrengipfel({ title: 'Test', email }).some(issue => issue.path === 'email'));
  }
  const issues = context.validateNarrengipfel({ title: 'Test', email: 'info@example.org',
    idea: { values: [null], paragraphs: [null] }, media: { gallery: [null] },
    review: { quotes: [null], stats: [null] } });
  for (const path of ['idea.values.0', 'idea.paragraphs.0', 'media.gallery.0', 'review.quotes.0', 'review.stats.0']) {
    assert.ok(issues.some(issue => issue.path === path), path);
  }
});
test('structured editor preserves data and exposes field explanations', async () => {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.style = {}; }
    append(...children) { children.forEach(child => { if (typeof child === 'object') { if (child.parent) child.remove(); child.parent = this; child.parentElement = this; } this.children.push(child); }); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    get firstChild() { return this.children[0]; }
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
    dispatchEvent() {}
    setAttribute() {}
    addEventListener(name, action) { this.listeners[name] = action; }
    querySelectorAll() { return this.children.filter(child => typeof child === 'object').flatMap(child => [child, ...child.querySelectorAll()]); }
    querySelector(selector) { return this.querySelectorAll().find(node => node.className === selector.slice(1)); }
  }
  const context = vm.createContext({ URL, Event, CSS: { supports: (key, value) => ["blue", "white", "red"].includes(value) }, document: { createElement: tag => new Element(tag) } });
  vm.runInContext(source.slice(0, source.indexOf('const typeSelect =')), context);
  for (const name of ['getNarrengipfelImagePaths', 'toGalleryDateTimeInputValue', 'normalizeGalleryCountdown', 'parseGalleryCountdown', 'renderImageLabelPreview']) {
    const start = source.indexOf(`function ${name}(`);
    if (start < 0) continue;
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  }
  const start = source.indexOf('const narrengipfelFieldInfo =');
  const end = source.indexOf('function readEntry(', start);
  vm.runInContext(source.slice(start, end), context);
  context.EyeDropper = class { async open() { return { sRGBHex: '#aabbcc' }; } };
  const template = vm.runInContext('specs.narrengipfel.template', context);
  const editor = context.createNarrengipfelEditor(template);
  assert.equal(JSON.stringify(editor.readValue()), JSON.stringify(template));
  const nodes = editor.querySelectorAll();
  const sections = nodes.filter(node => node.tag === 'details' && node.className.includes('narrengipfel-section'));
  assert.ok(sections.length >= 6);
  for (const section of sections) {
    assert.equal(section.firstChild.tag, 'summary');
    assert.ok(section.firstChild.children.some(node => typeof node.textContent === 'string' && node.textContent.length > 1));
  }
  assert.ok(sections.some(section => section.firstChild.children.some(node => node.textContent === 'Bilder')));
  const initialHero = nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.src');
  const initialPreview = initialHero.parentElement.parentElement.children.find(node => node.className === 'image-preview-wrap').children[0];
  assert.equal(initialPreview.hidden, false);
  assert.ok(initialPreview.src.startsWith('https://raw.githubusercontent.com/skvonline/skvonline.github.io/skvJsonGenerator/'));
  initialPreview.listeners.error();
  assert.ok(initialPreview.src.includes('/main/src/img/'));
  initialPreview.listeners.error();
  assert.ok(initialPreview.src.startsWith('https://skvonline.github.io/'));
  assert.ok(nodes.some(node => node.tag === 'summary' && node.textContent === 'ⓘ'));
  assert.ok(nodes.some(node => node.dataset.narrengipfelPath === 'review.video.src'));
  const provider = nodes.find(node => node.dataset.narrengipfelPath === 'review.video.provider');
  const videoSrc = nodes.find(node => node.dataset.narrengipfelPath === 'review.video.src');
  assert.equal(provider.tag, 'select');
  provider.value = 'instagram';
  videoSrc.value = 'https://www.instagram.com/reel/example/';
  assert.equal(editor.readValue().review.video.provider, 'instagram');
  const imported = context.createNarrengipfelEditor(editor.readValue());
  assert.equal(imported.readValue().review.video.provider, 'instagram');
  provider.value = '';
  assert.equal(Object.hasOwn(editor.readValue().review.video, 'provider'), false);
  videoSrc.value = '';
  assert.equal(editor.readValue().review.video.src, '');
  const legacy = JSON.parse(JSON.stringify(template));
  legacy.participationNote = 'Alt';
  legacy.media.hero.caption = 'Alt';
  legacy.review.video = { provider: 'instagram', src: 'https://www.instagram.com/reel/example/', title: 'Reel', caption: 'Alt' };
  legacy.review.quotes = [
    { text: 'Zitat', club: 'Gast Verein', colors: ['invalid', 'blue', '#fff', 'red', '#000'], border: true, placeholder: true, custom: 'erhalten' },
    { text: 'Bildzitat', club: 'Bild Verein', logo: '/src/logo.png', initials: 'IGN', border: false }
  ];
  const quotesEditor = context.createNarrengipfelEditor(legacy);
  const exported = quotesEditor.readValue();
  assert.equal(exported.participationNote, undefined);
  assert.equal(exported.media.hero.caption, undefined);
  assert.equal(exported.review.video.caption, undefined);
  assert.equal(exported.review.quotes[0].placeholder, undefined);
  assert.equal(exported.review.quotes[0].custom, 'erhalten');
  assert.equal(exported.review.quotes[0].border, true);
  const quoteNodes = quotesEditor.querySelectorAll();
  assert.equal(quoteNodes.filter(node => node.className === 'quote-profile-preview').length, 2);
  assert.ok(quoteNodes.filter(node => node.className === 'quote-profile-preview').every(node => node.parentElement.rowPath?.startsWith('review.quotes.')));
  assert.ok(!quoteNodes.some(node => ['quote-preview', 'quote-preview-card'].includes(node.className) || node.tag === 'blockquote'));
  const avatars = quoteNodes.filter(node => node.className === 'quote-preview-avatar');
  assert.equal(avatars[0].textContent, 'GV');
  assert.equal(avatars[0].style.background, 'linear-gradient(135deg, blue, #fff, red)');
  assert.equal(avatars[0].style.border, '2px solid blue');
  const image = avatars[1].children[0];
  assert.equal(image.tag, 'img');
  assert.equal(image.referrerPolicy, 'no-referrer');
  image.listeners.error();
  image.listeners.error();
  image.listeners.error();
  assert.equal(avatars[1].textContent, '–');
  const quoteProvider = quoteNodes.find(node => node.dataset.narrengipfelPath === 'review.video.provider');
  const caption = quoteNodes.find(node => node.dataset.narrengipfelPath === 'review.video.caption');
  assert.equal(caption.parentElement.hidden, true);
  quoteProvider.value = '';
  quotesEditor.listeners.change();
  assert.equal(caption.parentElement.hidden, false);
  assert.equal(quotesEditor.readValue().review.video.caption, 'Alt');
  const moveDown = quoteNodes.find(node => node.rowPath === 'review.quotes.0').moveDown;
  moveDown.listeners.click();
  assert.equal(quotesEditor.readValue().review.quotes[0].club, 'Bild Verein');
  const checkbox = nodes.find(node => node.type === 'checkbox' && !node.dataset.imageMeta);
  checkbox.checked = false;
  checkbox.listeners.change();
  assert.equal(editor.readValue().next, null);
  checkbox.checked = true;
  assert.equal(editor.readValue().next.date, template.next.date);
  const inactive = context.createNarrengipfelEditor({ ...template, next: null });
  assert.equal(inactive.readValue().next, null);
  const activate = inactive.querySelectorAll().find(node => node.type === 'checkbox' && !node.dataset.imageMeta);
  activate.checked = true;
  activate.listeners.change();
  assert.notEqual(inactive.readValue().next, null);
  assert.ok(context.validateNarrengipfel(inactive.readValue()).some(issue => issue.path === 'next.date'));
  activate.checked = false;
  activate.listeners.change();
  assert.equal(inactive.readValue().next, null);
  const subject = nodes.find(node => node.dataset.narrengipfelPath === 'emailSubject');
  subject.value = 'Mitmachen & Spaß';
  editor.listeners.input();
  assert.ok(editor.querySelectorAll().some(node => node.textContent?.includes('subject=Mitmachen%20%26%20Spa%C3%9F')));
  subject.value = '';
  editor.listeners.input();
  assert.ok(editor.querySelectorAll().some(node => node.textContent === 'Kontaktlink: mailto:info@skvonline.de'));
  assert.equal(nodes.find(node => node.dataset.narrengipfelPath === 'logo.src').dataset.pathPrefix, 'src/img/');
  assert.equal(nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.src').dataset.pathPrefix, 'src/img/narrengipfel/');
  const mode = quoteNodes.find(node => node.dataset.quoteMode === 'review.quotes.1');
  const quoteLogo = quoteNodes.find(node => node.dataset.narrengipfelPath === 'review.quotes.1.logo');
  const quoteInitials = quoteNodes.find(node => node.dataset.narrengipfelPath === 'review.quotes.1.initials');
  assert.equal(mode.value, 'initials');
  assert.equal(quoteLogo.parentElement.parentElement.hidden, true);
  assert.equal(quoteInitials.parentElement.hidden, false);
  const colorText = quoteNodes.find(node => node.dataset.narrengipfelPath === 'review.quotes.1.colors.0');
  const colorPicker = colorText.parentElement.children.find(node => node.type === 'color');
  colorPicker.value = '#123456';
  colorPicker.listeners.input();
  assert.equal(quotesEditor.readValue().review.quotes[1].colors[0], '#123456'); // Rows were reordered above.
  mode.value = 'image';
  mode.listeners.change();
  assert.equal(quoteLogo.parentElement.parentElement.hidden, false);
  assert.equal(quoteInitials.parentElement.hidden, true);
  assert.equal(quotesEditor.readValue().review.quotes[1].colors, undefined);
  mode.value = 'initials';
  mode.listeners.change();
  assert.equal(quotesEditor.readValue().review.quotes[1].colors[0], '#123456');
  const pipette = colorText.parentElement.children.find(node => node.textContent === 'Pipette');
  await pipette.listeners.click();
  assert.equal(quotesEditor.readValue().review.quotes[1].colors[0], '#aabbcc');

  context.pendingEntryImageRepoDeletes = new Set();
  context.detachedEntryImageUploads = new Set();
  const decisions = [];
  context.openGalleryReplacePolicyDialog = async () => { decisions.push(true); return 'delete'; };
  context.selectedEntryImageFiles = new Map();
  context.openGallerySourceDialog = async () => 'new';
  context.pickSingleLocalImage = async () => ({ name: 'neues bild.png', type: 'image/png' });
  context.getFilenameOnly = value => value.split('/').pop();
  context.rememberEntryImageFile = (file, input) => context.selectedEntryImageFiles.set(input.dataset.pathPrefix + file.name, { file, objectUrl: 'blob:local-preview' });
  const hero = nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.src');
  const choose = hero.parentElement.children.find(node => node.tag === 'button' && node.className === 'input-suffix-action');
  await choose.listeners.click();
  assert.equal(editor.readValue().media.hero.src, '/src/img/narrengipfel/neues%20bild.png');
  assert.equal(hero.value, 'neues%20bild.png');
  assert.equal(hero.readOnly, true);
  assert.equal(hero.parentElement.className, 'input-with-prefix has-suffix-action');
  assert.equal(hero.parentElement.children[0].textContent, '/src/img/narrengipfel/');
  assert.ok(context.selectedEntryImageFiles.has('src/img/narrengipfel/neues bild.png'));
  assert.equal(hero.parentElement.parentElement.children.find(node => node.className === 'image-preview-wrap').children[0].src, 'blob:local-preview');
  assert.equal(decisions.length, 1);
  context.openGallerySourceDialog = async () => 'external';
  context.window = { prompt: () => 'https://example.org/bild.png' };
  await choose.listeners.click();
  assert.ok(context.pendingEntryImageRepoDeletes.has('src/img/narrengipfel/neues bild.png'));
  assert.equal(decisions.length, 2);
  assert.equal(hero.parentElement.className, 'input-with-prefix has-suffix-action is-external-source');
  assert.equal(editor.readValue().media.hero.src, 'https://example.org/bild.png');
  context.openGallerySourceDialog = async () => 'none';
  await choose.listeners.click();
  assert.equal(decisions.length, 2);
  assert.equal(editor.readValue().media.hero.src, '');
  assert.equal(hero.parentElement.className, 'input-with-prefix has-suffix-action');
  context.openGallerySourceDialog = async () => 'external';
  await choose.listeners.click();
  const ki = nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.ki');
  const partial = nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.teilweiseKi');
  const theme = nodes.find(node => node.dataset.narrengipfelPath === 'media.hero.theme');
  ki.checked = true;
  ki.listeners.change();
  assert.ok(context.validateNarrengipfel(editor.readValue()).some(issue => issue.path === 'media.hero.theme'));
  theme.value = 'white';
  theme.listeners.change();
  assert.equal(editor.readValue().media.hero.ki, true);
  const previewWrap = hero.parentElement.parentElement.children.find(node => node.className === 'image-preview-wrap');
  assert.ok(previewWrap.children.some(node => node.className === 'image-ai-label' && node.src.endsWith('/ki_white.png')));
  partial.checked = true;
  partial.listeners.change();
  assert.equal(ki.checked, false);
  assert.equal(editor.readValue().media.hero.teilweiseKi, true);
  assert.ok(previewWrap.children.some(node => node.className === 'image-ai-label' && node.src.endsWith('/teilweise_ki_white.png')));
  previewWrap.children[0].listeners.error();
  assert.equal(previewWrap.children[0].hidden, true);
  assert.ok(!previewWrap.children.some(node => node.className === 'image-ai-label'));
  assert.ok(previewWrap.children.some(node => node.textContent?.includes('Bild konnte nicht geladen werden') && !node.hidden));
  const incomplete = context.createNarrengipfelEditor({ ...template, review: { ...template.review, quotes: [{ text: '', club: '', initials: 'AB', colors: ['#123456'], border: true }] } });
  const incompleteAvatar = incomplete.querySelectorAll().find(node => node.className === 'quote-preview-avatar');
  assert.equal(incompleteAvatar.textContent, 'AB');
  assert.equal(incompleteAvatar.style.background, '#123456');
  assert.equal(incompleteAvatar.style.border, '2px solid #123456');
});

test('contact migration supports an optional encoded subject and is idempotent', () => {
  const context = vm.createContext({});
  const start = source.indexOf('function upgradeNarrengipfelContactSource(');
  const end = source.indexOf('\nconst narrengipfelFieldInfo', start);
  vm.runInContext(source.slice(start, end), context);
  const original = 'const mail = `mailto:${content.email}?subject=Teilnahme%20am%20Sandersdorfer%20Narrengipfel`;';
  const upgraded = context.upgradeNarrengipfelContactSource(original);
  for (const [subject, expected] of [['', 'mailto:info@example.org'], [undefined, 'mailto:info@example.org'], ['Spaß & Bühne?', 'mailto:info@example.org?subject=Spa%C3%9F%20%26%20B%C3%BChne%3F']]) {
    context.content = { email: 'info@example.org', emailSubject: subject };
    assert.equal(vm.runInContext(`(() => { ${upgraded} return mail; })()`, context), expected);
  }
  assert.equal(context.upgradeNarrengipfelContactSource(upgraded), upgraded);
  assert.throws(() => context.upgradeNarrengipfelContactSource('unbekannter Renderer'), /nicht automatisch/);
  const { context: validation } = setup({});
  assert.ok(validation.validateNarrengipfel({ title: 'Test', email: 'info@example.org', emailSubject: 'Text\r\nBcc:evil@example.org' }).some(issue => issue.path === 'emailSubject'));
});

test('nested Narrengipfel uploads include all active pictures and exclude external URLs', () => {
  const context = vm.createContext({});
  const start = source.indexOf('function getNarrengipfelImagePaths(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  const paths = context.getNarrengipfelImagePaths({ logo: { src: '/src/img/logo.png' },
    media: { hero: { src: '/src/img/narrengipfel/neues%20bild.png' }, stage: { src: 'https://example.org/bild.png' }, gallery: [{ src: './src/img/narrengipfel/galerie.png' }] },
    review: { quotes: [{ logo: '/src/img/narrengipfel/verein.png' }, { logo: 'https://example.org/verein.png' }] } });
  assert.deepEqual([...paths], ['src/img/logo.png', 'src/img/narrengipfel/neues bild.png', 'src/img/narrengipfel/galerie.png', 'src/img/narrengipfel/verein.png']);
});

test('Narrengipfel validates KI metadata for standard images and guest profiles', () => {
  const { context } = setup({});
  for (const metadata of [{ ki: true, teilweiseKi: true, theme: 'black' }, { ki: true }, { teilweiseKi: true, theme: 'red' }, { ki: 'true' }]) {
    const data = { title: 'Test', email: 'info@example.org', media: { hero: { src: '/src/img/test.png', alt: 'Test', ...metadata } },
      review: { quotes: [{ text: 'Zitat', club: 'Verein', logo: '/src/img/narrengipfel/verein.png', ...metadata }] } };
    const issues = context.validateNarrengipfel(data);
    assert.ok(issues.some(issue => issue.path.startsWith('media.hero')));
    assert.ok(issues.some(issue => issue.path.startsWith('review.quotes.0')));
  }
  assert.equal(context.validateNarrengipfel({ title: 'Test', email: 'info@example.org', logo: { src: '/src/img/logo.png', alt: 'Logo', ki: true, teilweiseKi: false, theme: 'white' } }).length, 0);
});
