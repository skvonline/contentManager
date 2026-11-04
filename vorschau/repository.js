/* Load the actual website at one Git commit. No checked-in website copies. */
(() => {
  const OWNER = 'skvonline';
  const REPO = 'skvonline.github.io';
  const rawHost = 'https://raw.githubusercontent.com/';
  const escapeScript = value => value.replace(/<\/script/gi, '<\\/script');
  const json = value => JSON.stringify(value).replace(/</g, '\\u003c');

  function resolveAsset(value, base, root) {
    if (!value || /^(?:data:|blob:|#)/i.test(value)) return value;
    return value.startsWith('/') && !value.startsWith('//') ? new URL(value.slice(1), root).href : new URL(value, base).href;
  }

  async function loadWebsite(branch = 'main', signal) {
    // Resolve the branch once, so HTML, CSS, scripts and images share a commit.
    const response = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/commits/${encodeURIComponent(branch)}`, {
      cache: 'no-store', credentials: 'omit', signal, headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error(`Git-Stand konnte nicht geladen werden (HTTP ${response.status}, Branch ${branch}).`);
    const { sha } = await response.json();
    if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error('GitHub hat keinen gültigen Commit geliefert.');
    const root = `${rawHost}${OWNER}/${REPO}/${sha}/`;
    const pageUrl = `${root}narrengipfel/index.html`;
    const cache = new Map();
    function text(url) {
      if (!cache.has(url)) cache.set(url, fetch(url, { cache: 'no-store', credentials: 'omit', signal }).then(async result => {
        if (!result.ok) throw new Error(`Webseitendatei konnte nicht geladen werden: ${url.slice(root.length)} (HTTP ${result.status}).`);
        return result.text();
      }));
      return cache.get(url);
    }
    async function css(url, ancestors = []) {
      if (ancestors.includes(url)) throw new Error('Zyklischer CSS-Import im Webseiten-Repository.');
      let source = await text(url);
      const pattern = /@import\s+(?:url\(\s*['"]?([^'"\s)]+)['"]?\s*\)|['"]([^'"]+)['"])\s*([^;]*);/gi;
      const imports = [...source.matchAll(pattern)];
      const imported = await Promise.all(imports.map(async match => {
        const body = await css(resolveAsset(match[1] || match[2], url, root), [...ancestors, url]);
        return match[3].trim() ? `@media ${match[3]} {\n${body}\n}` : body;
      }));
      // Rewrite each file's URLs before inserting imports, preserving their own bases.
      source = source.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (all, quote, value) => {
        if (/^(?:data:|blob:|#)/i.test(value.trim())) return all;
        return `url(${JSON.stringify(resolveAsset(value.trim(), url, root))})`;
      });
      let index = 0;
      return source.replace(pattern, () => imported[index++]);
    }
    const html = await text(pageUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('base, meta[http-equiv="Content-Security-Policy" i]').forEach(node => node.remove());
    const styles = [...doc.querySelectorAll('link[rel="stylesheet"]')];
    const scripts = [...doc.querySelectorAll('script[src]')];
    await Promise.all([
      ...styles.map(async node => {
        const style = doc.createElement('style');
        if (node.media) style.media = node.media;
        style.textContent = await css(resolveAsset(node.getAttribute('href'), pageUrl, root));
        node.replaceWith(style);
      }),
      ...scripts.map(async node => {
        const url = resolveAsset(node.getAttribute('src'), pageUrl, root);
        const source = await text(url);
        node.removeAttribute('src');
        node.removeAttribute('integrity');
        node.removeAttribute('crossorigin');
        // The original entry point resolves its dependencies through currentScript.src.
        node.textContent = escapeScript(`Object.defineProperty(document.currentScript, 'src', { value: ${json(url)} });\n${source}`);
      }),
    ]);
    doc.querySelectorAll('[src], [href], [poster]').forEach(node => {
      for (const attr of ['src', 'href', 'poster']) {
        const value = node.getAttribute(attr);
        if (value && !value.startsWith('#')) node.setAttribute(attr, resolveAsset(value, pageUrl, root));
      }
    });
    return { sha, root, pageUrl, html: '<!doctype html>\n' + doc.documentElement.outerHTML };
  }

  // Runs in the isolated website iframe. Original JS receives the CM draft as JSON.
  function bootstrap(options, applyImageLabels) {
    const { root, pageUrl, data, hints, assets, revision } = options;
    const applyAssets = () => {
      document.querySelectorAll('.sng-page img').forEach(image => {
        try {
          const url = new URL(image.src, pageUrl);
          const path = url.href.startsWith(root) ? decodeURIComponent(url.href.slice(root.length).split(/[?#]/)[0]) : '';
          if (path && typeof assets[path] === 'string' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(assets[path])) image.src = assets[path];
        } catch { /* Invalid unfinished paths are left to the original renderer. */ }
      });
    };
    const report = (ok, message = '') => parent.postMessage({ type: 'skv-repository-preview', revision, ok, message }, '*');
    const originalFetch = window.fetch.bind(window);
    const repoUrl = value => {
      const url = new URL(value, pageUrl);
      if (String(value).startsWith('/') && !String(value).startsWith('//')) return new URL(String(value).slice(1), root);
      return url;
    };
    window.fetch = async (input, init) => {
      const url = repoUrl(typeof input === 'string' || input instanceof URL ? input : input.url);
      const dataUrl = new URL('src/data/narrengipfel.json', root);
      if (url.origin === dataUrl.origin && url.pathname === dataUrl.pathname) {
        return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(url.href, { ...init, cache: 'no-store', credentials: 'omit' });
    };
    const skv = {};
    let init;
    Object.defineProperty(skv, 'init', {
      get: () => init,
      set: original => { init = async (...args) => {
        try {
          await original(...args);
          applyAssets();
          applyImageLabels(data, root);
          const subject = typeof data.emailSubject === 'string' ? data.emailSubject.trim() : '';
          const email = typeof data.email === 'string' ? data.email.trim() : '';
          const mailto = `mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
          document.querySelectorAll('.sng-page a[href^="mailto:"]').forEach(link => link.setAttribute('href', mailto));
          for (const hint of hints) {
            document.querySelectorAll(hint.selector).forEach(target => {
              if (hint.replace) {
                target.textContent = hint.text;
                target.removeAttribute('datetime');
                target.removeAttribute('aria-label');
                target.setAttribute('data-cm-placeholder', 'true');
              } else {
                const note = document.createElement('p');
                note.setAttribute('data-cm-placeholder', 'true');
                note.textContent = hint.text;
                target.append(note);
              }
            });
          }
          const heading = document.querySelector('.sng-page h1');
          if (!heading || heading.textContent !== String(data.title)) throw new Error('Die Originaldarstellung hat die CM-Inhalte nicht übernommen.');
          report(true);
        } catch (error) { report(false, error.message); throw error; }
      }; },
    });
    window.SKV = skv;
    window.addEventListener('error', event => report(false, event.message || 'Webseitenskript konnte nicht ausgeführt werden.'));
    window.addEventListener('unhandledrejection', () => report(false, 'Webseiteninitialisierung fehlgeschlagen.'));
    const originalError = console.error.bind(console);
    console.error = (...args) => { originalError(...args); report(false, String(args[0]?.message || args[0])); };
    document.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute('href');
      if (href?.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView();
    }, true);
    // Keep the consent UI, without loading third-party embeds in the editor.
    new MutationObserver(() => {
      applyAssets();
      document.querySelectorAll('.sng-instagram-load:not([disabled])').forEach(button => {
        button.disabled = true;
        button.textContent = 'Instagram ist in der Vorschau deaktiviert';
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  function createDocument(website, data, revision, assets = {}) {
    const prepared = window.PreviewDraft.prepare(data);
    const policy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src https: data: blob:; media-src https: blob:; font-src https: data:; connect-src https:; base-uri https:; form-action 'none'";
    const placeholderStyle = '<style>[data-cm-placeholder] { display:block; padding:.6rem .8rem; border:2px dashed #936000; border-radius:8px; background:#fff5d6; color:#633f00; font:600 14px/1.5 Arial,sans-serif; overflow-wrap:anywhere; } .sng-promo-date[data-cm-placeholder] { font-size:16px; }</style>';
    const prefix = `<meta http-equiv="Content-Security-Policy" content="${policy}"><base href="${website.pageUrl}">${placeholderStyle}<script>${escapeScript(`(${bootstrap.toString()})(${json({ root: website.root, pageUrl: website.pageUrl, data: prepared.data, hints: prepared.hints, assets, revision })}, ${window.applyNarrengipfelImageLabels.toString()});`)}<\/script>`;
    // Escape script closing tags in data; repository script elements remain intact.
    return website.html.replace(/<head(?:\s[^>]*)?>/i, match => match + prefix);
  }
  window.PreviewRepository = { loadWebsite, createDocument, resolveAsset };
})();
