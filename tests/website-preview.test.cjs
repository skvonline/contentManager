const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const sha = 'a'.repeat(40);
const root = `https://raw.githubusercontent.com/skvonline/skvonline.github.io/${sha}/`;

// Minimal HTML fixture document; exercises file loading without a browser dependency.
class FixtureDocument {
  constructor(html) {
    this.html = html;
    this.nodes = [];
    for (const match of html.matchAll(/<link\b[^>]*>|<script\b[^>]*>[\s\S]*?<\/script>/gi)) {
      const attrs = Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
      const node = { attrs, original: match[0], textContent: '',
        getAttribute: name => attrs[name], removeAttribute: name => { delete attrs[name]; },
        setAttribute: (name, value) => { attrs[name] = value; },
        replaceWith: replacement => { node.replacement = replacement; } };
      this.nodes.push(node);
    }
    this.documentElement = { get outerHTML() {
      let output = html;
      for (const node of this.nodes) {
        const attrs = Object.entries(node.attrs).map(([key, value]) => `${key}="${value}"`).join(' ');
        const replacement = node.replacement ? `<style>${node.replacement.textContent}</style>` : `<script ${attrs}>${node.textContent}</script>`;
        output = output.replace(node.original, replacement);
      }
      return output;
    }, nodes: this.nodes };
  }
  createElement() { return {}; }
  querySelectorAll(selector) {
    if (selector === 'link[rel="stylesheet"]') return this.nodes.filter(node => node.attrs.rel === 'stylesheet');
    if (selector === 'script[src]') return this.nodes.filter(node => node.attrs.src);
    return [];
  }
}
function repository(fetch) {
  const context = vm.createContext({ window: {}, URL, fetch, DOMParser: class { parseFromString(html) { return new FixtureDocument(html); } } });
  vm.runInContext(read('vorschau/draft.js'), context);
  vm.runInContext(read('narrengipfel-images.js'), context);
  vm.runInContext(read('vorschau/repository.js'), context);
  return context.window.PreviewRepository;
}

test('loads branch head and all original resources from a consistent Git commit', async () => {
  const requests = [];
  const files = {
    [`${root}narrengipfel/index.html`]: '<html><head><link rel="stylesheet" href="../src/css/style.css"></head><body><script src="../src/js/script.js"></script></body></html>',
    [`${root}src/css/style.css`]: '@import url("./elements/base.css");\nbody { background: url(../img/background.png); }',
    [`${root}src/css/elements/base.css`]: 'h1 { color: blue; background: url(../../img/hero.jpg); }',
    [`${root}src/js/script.js`]: 'window.originalWebsiteLoaded = true;',
  };
  const repo = repository(async (url, options) => {
    requests.push({ url, options });
    if (url.startsWith('https://api.github.com/')) return { ok: true, json: async () => ({ sha }) };
    assert.ok(Object.hasOwn(files, url), url);
    return { ok: true, text: async () => files[url] };
  });
  const site = await repo.loadWebsite('feature/narrengipfel');
  assert.ok(requests[0].url.endsWith('/commits/feature%2Fnarrengipfel'));
  assert.ok(requests.every(request => request.options.cache === 'no-store' && request.options.credentials === 'omit'));
  assert.equal(site.sha, sha);
  assert.ok(site.html.includes('color: blue'));
  assert.ok(site.html.includes(`${root}src/img/hero.jpg`));
  assert.ok(site.html.includes(`${root}src/img/background.png`));
  assert.ok(site.html.includes('window.originalWebsiteLoaded = true;'));
  assert.ok(site.html.includes(`Object.defineProperty(document.currentScript, 'src'`));
  assert.ok(!site.html.includes('@import'));
});

test('repository errors are explicit rather than using a stale local fallback', async () => {
  const repo = repository(async () => ({ ok: false, status: 403 }));
  await assert.rejects(repo.loadWebsite('main'), /HTTP 403/);
  const invalid = repository(async () => ({ ok: true, json: async () => ({ sha: '../main' }) }));
  await assert.rejects(invalid.loadWebsite('main'), /gültigen Commit/);
});

test('sandbox bootstrap supplies CM JSON and resolves other fetches against the Git commit', async () => {
  const repo = repository();
  const draft = { title: '</script><script>alert(1)</script>', next: null };
  const html = repo.createDocument({ html: '<html><head></head><body></body></html>', root, pageUrl: `${root}narrengipfel/index.html` }, draft, 4);
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(!html.includes(draft.title), 'CM data cannot close the injected script');
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const calls = [];
  const messages = [];
  const context = vm.createContext({ URL, Response, document: { documentElement: {}, addEventListener() {}, querySelectorAll: () => [], querySelector: () => ({ textContent: draft.title }) },
    parent: { postMessage: message => messages.push(message) }, console: { error() {} },
    MutationObserver: class { observe() {} },
    window: { fetch: async (url, options) => { calls.push({ url, options }); return new Response('{}'); }, addEventListener() {} } });
  vm.runInContext(script, context);
  const response = await context.window.fetch('../src/data/narrengipfel.json');
  const prepared = await response.json();
  assert.equal(prepared.title, draft.title);
  assert.equal(prepared.next, null);
  assert.ok(prepared.idea.title.includes('Im CM ausfüllen'));
  assert.deepEqual(await (await context.window.fetch('../src/data/narrengipfel.json?v=123')).json(), prepared);
  assert.equal(calls.length, 0, 'CM data must not be requested from Git');
  await context.window.fetch('/components/header.html');
  assert.equal(calls[0].url, `${root}components/header.html`);
  assert.equal(calls[0].options.credentials, 'omit');
  context.window.SKV.init = async () => {};
  await context.window.SKV.init();
  assert.equal(messages[0].revision, 4);
  assert.equal(messages[0].ok, true);
});

test('protected page loads Git only after login and reloads on branch changes', async () => {
  const handlers = {};
  const status = {};
  const frame = { contentWindow: {}, hidden: true, removeAttribute() { this.srcdoc = ''; } };
  const button = { addEventListener() {} };
  let snapshot = { data: { title: '' }, issues: [{ path: 'title', text: 'Bitte ausfüllen.' }], sourceBranch: 'main', updatedAt: Date.now() };
  let loads = [];
  let renders = [];
  const context = vm.createContext({ AbortController, clearTimeout() {}, setTimeout() {},
    localStorage: { getItem: () => JSON.stringify(snapshot) },
    window: { addEventListener: (name, handler) => { handlers[name] = handler; } },
    document: { querySelector: selector => selector === '#preview-status' ? status : selector === '#preview-website' ? frame : button },
    PreviewRepository: { loadWebsite: async branch => { loads.push(branch); return { sha }; },
      createDocument: (site, data, revision) => { renders.push({ data, revision }); return '<html>CM</html>'; } } });
  vm.runInContext(read('vorschau/page.js'), context);
  handlers.storage({ key: 'skv-narrengipfel-preview-v1' });
  assert.equal(loads.length, 0);
  handlers['skv-auth-change']({ detail: { authenticated: true } });
  await new Promise(setImmediate);
  assert.deepEqual(loads, ['main']);
  assert.equal(frame.hidden, false);
  assert.equal(renders[0].data.title, '', 'incomplete CM data must still reach the preview');
  snapshot.data.title = 'Neuer CM-Text';
  handlers.storage({ key: 'skv-narrengipfel-preview-v1' });
  assert.equal(renders.at(-1).data.title, 'Neuer CM-Text');
  assert.equal(loads.length, 1);
  snapshot.sourceBranch = 'develop';
  handlers.storage({ key: 'skv-narrengipfel-preview-v1' });
  await new Promise(setImmediate);
  assert.deepEqual(loads, ['main', 'develop']);
  handlers.message({ source: {}, data: { type: 'skv-repository-preview', revision: renders.at(-1).revision, ok: true } });
  assert.ok(!status.textContent.startsWith('Git:'), 'ignore messages from unrelated windows');
  handlers.message({ source: frame.contentWindow, data: { type: 'skv-repository-preview', revision: renders.at(-1).revision, ok: true } });
  assert.ok(status.textContent.includes('Git: develop'));
  snapshot = null;
  handlers.storage({ key: 'skv-narrengipfel-preview-v1' });
  assert.equal(frame.hidden, true);
});

test('/vorschau keeps auth local, isolates repository code and has no bundled design copies', () => {
  const html = read('vorschau/index.html');
  assert.ok(html.includes('auth-pending'));
  assert.ok(html.includes('src="../auth.js"'));
  assert.ok(html.includes('sandbox="allow-scripts"'));
  assert.ok(!html.includes('allow-same-origin'));
  assert.ok(!html.includes('preview/original'));
  for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    assert.ok(fs.existsSync(path.resolve(__dirname, '../vorschau', match[1])), match[1]);
  }
  assert.ok(!fs.existsSync(path.resolve(__dirname, '../preview/original')));
  assert.ok(read('preview/index.html').includes('url=../vorschau/'));
});

test('preview fills only missing display fields and never mutates the CM draft', () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(read('vorschau/draft.js'), context);
  vm.runInContext(read('narrengipfel-images.js'), context);
  const input = { title: 'Mein Titel', idea: { paragraphs: ['Mein Absatz', '   '], values: [null] },
    review: { quotes: [{ text: 'Zitat', club: '' }], stats: [null] },
    media: { hero: { src: '/mein-bild.jpg', alt: '' }, gallery: [null] },
    next: { date: '', edition: '', location: '' }, custom: { keep: true } };
  const before = JSON.stringify(input);
  const { data, hints } = context.window.PreviewDraft.prepare(input);
  assert.equal(JSON.stringify(input), before);
  assert.equal(data.title, 'Mein Titel');
  assert.equal(data.idea.paragraphs[0], 'Mein Absatz');
  assert.ok(data.idea.paragraphs[1].includes('Die Idee → Textabsätze → 2'));
  assert.ok(data.idea.values[0].title.includes('Im CM ausfüllen'));
  assert.equal(data.media.hero.src, '/mein-bild.jpg');
  assert.ok(data.media.hero.alt.includes('Bilder → Einstiegsbild → Alternativtext'));
  assert.ok(data.media.gallery[0].src.startsWith('data:image/svg+xml,'));
  assert.equal(data.review.quotes[0].text, 'Zitat');
  assert.ok(data.review.quotes[0].club.includes('Gastverein'));
  assert.ok(data.review.stats[0].value.includes('Kennzahlen'));
  assert.ok(hints.some(hint => hint.selector === '.sng-promo-date' && hint.replace && hint.text.includes('Veranstaltungsdatum')));
  assert.ok(hints.some(hint => hint.text.includes('Rückblickvideo')));
  assert.equal(data.custom.keep, true);
  const empty = context.window.PreviewDraft.prepare({});
  assert.ok(empty.data.title.includes('Überschrift'));
  assert.ok(empty.data.stage.title.includes('Bühne'));
  assert.ok(empty.data.review.paragraphs.length);
  assert.equal(empty.data.next, null, 'disabled next edition stays disabled');
  const disabled = context.window.PreviewDraft.prepare({ next: null });
  assert.equal(disabled.data.next, null);
});

test('CM publishes incomplete drafts and keeps export issues available', () => {
  let saved;
  const status = {};
  const listener = { addEventListener() {} };
  const context = vm.createContext({
    document: { querySelector: selector => selector === '#websitePreviewStatus' ? status : selector === '#narrengipfelPreviewPanel' ? { classList: { toggle() {} } } : listener },
    typeSelect: { value: 'narrengipfel', addEventListener() {} }, sourceBranchSelect: listener,
    entriesEl: { querySelectorAll: () => [{}], addEventListener() {} },
    readEntry: () => ({ title: '', email: '' }),
    validateNarrengipfel: () => [{ path: 'title', text: 'Bitte ausfüllen.' }],
    getSourceBranch: () => 'main',
    sessionStorage: { getItem: () => 'true' }, localStorage: { setItem: (key, value) => { saved = JSON.parse(value); } },
    MutationObserver: class { observe() {} }, window: { addEventListener() {} },
  });
  vm.runInContext(read('website-preview.js'), context);
  assert.equal(saved.data.title, '');
  assert.equal(saved.issues[0].path, 'title');
  assert.ok(status.textContent.includes('Live-Vorschau aktiv'));
  assert.ok(!status.textContent.includes('pausiert'));
});

test('sandbox uses the configured mail subject and previews new, uncommitted images', async () => {
  const repo = repository();
  const path = 'src/img/narrengipfel/neues bild.png';
  const asset = 'data:image/png;base64,AAAA';
  const site = { html: '<html><head></head><body></body></html>', root, pageUrl: `${root}narrengipfel/index.html` };
  for (const [subject, expected] of [['Spaß & Bühne?', 'mailto:info@example.org?subject=Spa%C3%9F%20%26%20B%C3%BChne%3F'], ['', 'mailto:info@example.org']]) {
    const link = { setAttribute(name, value) { this[name] = value; } };
    const image = { src: `${root}src/img/narrengipfel/neues%20bild.png` };
    const draft = { title: 'CM-Titel', email: 'info@example.org', emailSubject: subject };
    const html = repo.createDocument(site, draft, 1, { [path]: asset });
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
    const context = vm.createContext({ URL, Response, parent: { postMessage() {} }, console: { error() {} },
      MutationObserver: class { observe() {} },
      document: { documentElement: {}, addEventListener() {}, querySelector: () => ({ textContent: draft.title }),
        querySelectorAll: selector => selector === '.sng-page img' ? [image] : selector === '.sng-page a[href^="mailto:"]' ? [link] : [] },
      window: { fetch: async () => new Response('{}'), addEventListener() {} },
    });
    vm.runInContext(script, context);
    context.window.SKV.init = async () => {};
    await context.window.SKV.init();
    assert.equal(link.href, expected);
    assert.equal(image.src, asset);
  }
});
