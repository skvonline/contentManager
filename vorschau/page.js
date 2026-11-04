/* The password gate protects the draft; original website code runs in a sandbox. */
(() => {
  const key = 'skv-narrengipfel-preview-v1';
  const status = document.querySelector('#preview-status');
  const frame = document.querySelector('#preview-website');
  let authenticated = false;
  let website;
  let loadedBranch;
  let signature = '';
  let revision = 0;
  let controller;
  let timeout;
  let currentSnapshot;
  let liveAssets;
  let loadingWebsite = false;
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('skv-narrengipfel-preview-assets') : null;
  if (channel) channel.onmessage = event => {
    if (!authenticated || event.data?.type !== 'preview-assets') return;
    liveAssets = event.data;
    if (!loadingWebsite) update();
  };

  function empty(message) {
    loadingWebsite = false;
    controller?.abort();
    clearTimeout(timeout);
    revision++;
    frame.hidden = true;
    frame.removeAttribute('srcdoc');
    signature = '';
    status.textContent = message;
  }
  async function update(reload = false) {
    if (!authenticated) return;
    let snapshot;
    try {
      snapshot = JSON.parse(localStorage.getItem(key) || 'null');
      if (snapshot && liveAssets?.updatedAt === snapshot.updatedAt) snapshot.assets = liveAssets.assets;
    } catch {
      status.textContent = 'Vorschaudaten sind nicht verfügbar. Bitte die Vorschau erneut im ContentManager öffnen.';
      return;
    }
    if (!snapshot?.data) {
      empty('Noch keine CM-Inhalte vorhanden. Im ContentManager Narrengipfel auswählen und die Vorschau öffnen.');
      return;
    }
    const branch = typeof snapshot.sourceBranch === 'string' && snapshot.sourceBranch.trim() ? snapshot.sourceBranch : 'main';
    const nextSignature = JSON.stringify({ branch, data: snapshot.data, assets: snapshot.assets });
    currentSnapshot = snapshot;
    if (!reload && website && loadedBranch === branch && signature === nextSignature) {
      showStand();
      return;
    }
    controller?.abort();
    controller = new AbortController();
    const request = ++revision;
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      if (request !== revision) return;
      controller.abort();
      revision++;
      status.textContent = 'Das Laden der Git-Vorschau dauert zu lange. Bitte Git-Stand aktualisieren.';
    }, 45000);
    try {
      if (reload || !website || loadedBranch !== branch) {
        loadingWebsite = true;
        status.textContent = `Lade Originalwebseite aus Git (${branch}) …`;
        const nextWebsite = await PreviewRepository.loadWebsite(branch, controller.signal);
        if (request !== revision) return;
        website = nextWebsite;
        loadedBranch = branch;
      }
      loadingWebsite = false;
      if (liveAssets?.updatedAt === snapshot.updatedAt) snapshot.assets = liveAssets.assets;
      status.textContent = `Originaldesign geladen (${branch} · ${website.sha.slice(0, 7)}). CM-Inhalte werden dargestellt …`;
      frame.srcdoc = PreviewRepository.createDocument(website, snapshot.data, request, snapshot.assets);
      frame.hidden = false;
      signature = nextSignature;
    } catch (error) {
      if (request !== revision || error.name === 'AbortError') return;
      loadingWebsite = false;
      clearTimeout(timeout);
      status.textContent = `Git-Vorschau konnte nicht geladen werden: ${error.message}`;
    }
  }
  function showStand() {
    const issues = currentSnapshot.issues?.length || 0;
    status.textContent = `Git: ${loadedBranch} · ${website.sha.slice(0, 7)} · CM-Stand: ${new Date(currentSnapshot.updatedAt).toLocaleTimeString('de-DE')}${issues ? ` · Live-Vorschau trotz ${issues} Prüfhinweisen; leere Felder sind markiert.` : ''}`;
  }
  window.addEventListener('message', event => {
    if (!authenticated || event.source !== frame.contentWindow || event.data?.type !== 'skv-repository-preview' || event.data.revision !== revision) return;
    clearTimeout(timeout);
    if (event.data.ok) showStand();
    else status.textContent = `Originalwebseite konnte nicht dargestellt werden: ${event.data.message || 'Unbekannter Fehler'}`;
  });
  window.addEventListener('skv-auth-change', event => {
    authenticated = event.detail?.authenticated === true;
    if (authenticated) {
      update(true);
      channel?.postMessage({ type: 'request-assets' });
    } else { liveAssets = null; empty('Bitte zuerst anmelden.'); }
  });
  window.addEventListener('storage', event => { if (event.key === key) update(); });
  window.addEventListener('focus', () => update(true));
  document.querySelector('#preview-reload').addEventListener('click', () => update(true));
})();
