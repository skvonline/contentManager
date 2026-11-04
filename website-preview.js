/* Share only preview content, never credentials, with the protected /vorschau tab. */
(() => {
  const key = 'skv-narrengipfel-preview-v1';
  const panel = document.querySelector('#narrengipfelPreviewPanel');
  const status = document.querySelector('#websitePreviewStatus');
  const link = document.querySelector('#websitePreviewOpen');
  let timer;
  let signature = '';
  let generation = 0;
  let lastAssets;
  const encodedFiles = new WeakMap();
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('skv-narrengipfel-preview-assets') : null;
  if (channel) channel.onmessage = event => {
    if (event.data?.type === 'request-assets' && lastAssets && sessionStorage.getItem('skv-generator-authenticated') === 'true') channel.postMessage(lastAssets);
  };
  async function refresh() {
    const request = ++generation;
    const visible = typeSelect.value === 'narrengipfel';
    panel.classList.toggle('hidden', !visible);
    if (!visible || sessionStorage.getItem('skv-generator-authenticated') !== 'true') return;
    const entries = entriesEl.querySelectorAll('.entry');
    const data = entries.length === 1 ? readEntry(entries[0]) : null;
    const issues = data ? validateNarrengipfel(data) : [{ path: '', text: 'Bitte genau einen Narrengipfel-Eintrag anlegen oder laden.' }];
    const sourceBranch = getSourceBranch();
    const assets = {};
    if (data && typeof selectedEntryImageFiles !== 'undefined') {
      await Promise.all(getNarrengipfelImagePaths(data).map(async path => {
        const selected = selectedEntryImageFiles.get(path);
        if (!selected?.file) return;
        if (!encodedFiles.has(selected.file)) encodedFiles.set(selected.file, fileToBase64(selected.file));
        try { assets[path] = `data:${selected.file.type || 'image/png'};base64,${await encodedFiles.get(selected.file)}`; }
        catch { encodedFiles.delete(selected.file); }
      }));
    }
    if (request !== generation) return;
    const nextSignature = JSON.stringify({ data, issues, sourceBranch, assets });
    status.textContent = !data ? issues[0].text : issues.length
      ? `Live-Vorschau aktiv. ${issues.length} Prüfhinweise für den Export; leere Inhalte werden in der Vorschau markiert.`
      : 'Aktuelle Eingaben stehen im Vorschau-Tab bereit.';
    if (signature === nextSignature) return;
    try {
      const updatedAt = Date.now();
      lastAssets = { type: 'preview-assets', updatedAt, assets };
      const snapshot = { data, issues, sourceBranch, updatedAt };
      // Cross-tab messages keep large new images out of localStorage's quota.
      localStorage.setItem(key, JSON.stringify(channel ? snapshot : { ...snapshot, assets }));
      channel?.postMessage(lastAssets);
      signature = nextSignature;
    } catch {
      status.textContent = 'Vorschaudaten konnten nicht übertragen werden. Bitte Browserspeicher für diese Seite erlauben.';
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 300);
  }
  entriesEl.addEventListener('input', schedule);
  entriesEl.addEventListener('change', schedule);
  new MutationObserver(schedule).observe(entriesEl, { childList: true, subtree: true });
  typeSelect.addEventListener('change', refresh);
  sourceBranchSelect.addEventListener('change', refresh);
  window.addEventListener('skv-auth-change', refresh);
  window.addEventListener('storage', event => {
    if (event.key === key && event.newValue === null) { signature = ''; }
  });
  link.addEventListener('click', () => { signature = ''; refresh(); });
  refresh();
})();
