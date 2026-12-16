"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const documents = new Map();
  const review = byId("reviewDialog");
  const progress = byId("progressDialog");
  const settings = byId("settings");
  let active;
  let source = getSourceBranch();

  function newMedia() {
    return {
      selectedGalleryFiles: new Map(), pendingGalleryRepoDeletes: new Set(), detachedGalleryUploads: new Set(),
      selectedManagedFiles: new Map(), pendingManagedRepoDeletes: new Set(), detachedManagedUploads: new Set(),
      selectedEntryImageFiles: new Map(), pendingEntryImageRepoDeletes: new Set(), detachedEntryImageUploads: new Set()
    };
  }

  // Keep the actual controls, including partial input, event listeners and file selections.
  function activate(type, name = "") {
    if (active) active.nodes.append(...entriesEl.childNodes);
    typeSelect.value = type;
    confirmedGalleryName = name;
    galleryNameConfirmed = Boolean(name);
    galleryNameInput.value = name || (type === "special-faq" ? DEFAULT_SPECIAL_FAQ_NAME : DEFAULT_GALLERY_NAME);
    active = DYNAMIC_FILE_TYPES.has(type) && !name ? undefined : documents.get(getDataPath());
    const media = active?.media || newMedia();
    ({ selectedGalleryFiles, pendingGalleryRepoDeletes, detachedGalleryUploads,
      selectedManagedFiles, pendingManagedRepoDeletes, detachedManagedUploads,
      selectedEntryImageFiles, pendingEntryImageRepoDeletes, detachedEntryImageUploads } = media);
    entriesEl.replaceChildren(...(active ? [active.nodes] : []));
    resetValidationUi();
    setOnlineJsonLoaded(Boolean(active));
    updateTypeDependentUi();
    renderLibrary();
  }

  function show(doc) {
    activate(doc.type, doc.name);
    byId("editorTitle").scrollIntoView({ block: "start" });
  }

  function signature() {
    return JSON.stringify([...entriesEl.querySelectorAll("input,textarea,select,.list-item")].map(el =>
      el.classList.contains("list-item") ? el.originalData : [el.value, el.checked, el.dataset.field]));
  }

  // A replacement may have the same filename as the previously validated upload.
  const uploadIds = new WeakMap();
  let nextUpload = 0;
  function revision(doc, fields) {
    const media = Object.values(doc.media).map(collection => {
      if (!(collection instanceof Map)) return [...collection];
      return [...collection].map(([path, item]) => {
        if (!uploadIds.has(item.file)) uploadIds.set(item.file, ++nextUpload);
        return [path, uploadIds.get(item.file)];
      });
    });
    return fields + JSON.stringify(media);
  }

  function status(doc) {
    if (doc.check) return doc.check.valid ? "Validiert" : "Fehler";
    return changed(doc) ? "Ungeprüft" : "Unverändert";
  }

  function paintStatus(element, doc) {
    element.textContent = status(doc);
    element.dataset.check = doc.check ? (doc.check.valid ? "valid" : "error") : changed(doc) ? "pending" : "clean";
  }

  function changed(doc) {
    return doc.dirty || Object.values(doc.media).some(collection => collection.size);
  }

  function renderLibrary() {
    const list = byId("openFiles");
    list.replaceChildren();
    for (const doc of documents.values()) {
      const button = document.createElement("button");
      doc.marked = changed(doc);
      button.textContent = (doc.marked ? "● " : "") + doc.path.replace(/^src\/data\//, "");
      if (doc.marked || doc.check) {
        const badge = document.createElement("small");
        paintStatus(badge, doc);
        button.append(badge);
      }
      button.setAttribute("aria-current", String(doc === active));
      button.onclick = () => show(doc);
      const row = document.createElement("div");
      const close = document.createElement("button");
      close.textContent = "×";
      close.setAttribute("aria-label", doc.path + " schließen");
      close.onclick = () => {
        if (changed(doc) && !confirm(doc.path + " schließen und Änderungen verwerfen?")) return;
        documents.delete(doc.path);
        release(doc);
        if (active === doc) activate(doc.type, doc.name);
        else renderLibrary();
      };
      row.append(button, close);
      list.append(row);
    }
    const count = [...documents.values()].filter(changed).length;
    byId("draftCount").textContent = count;
    byId("reviewBtn").disabled = !documents.size;
    byId("emptyHelp").hidden = Boolean(active);
    byId("editorTitle").textContent = typeSelect.selectedOptions[0].textContent;
    byId("editorPath").textContent = active?.path || "";
    if (!loadOnlineBtn.disabled) loadOnlineBtn.textContent = active ? "Neu laden" : "Datei laden";
    generateBtn.disabled = !active;
    byId("locationBar").hidden = !active;
    if (active) {
      byId("currentFile").textContent = (changed(active) ? "● " : "") + active.path.split("/").pop();
      paintStatus(byId("validationState"), active);
    }
  }

  function updateDirty() {
    if (!active) return;
    const fields = signature();
    const dirty = active.baseline !== fields;
    const stale = active.check && active.check.revision !== revision(active, fields);
    if (stale) {
      active.check = null;
      resetValidationUi();
    }
    if (stale || active.dirty !== dirty || active.marked !== changed(active)) {
      active.dirty = dirty;
      renderLibrary();
    }
  }

  entriesEl.addEventListener("skv-validated", event => {
    if (!active) return;
    const fields = signature();
    active.check = { valid: event.detail.valid, revision: revision(active, fields) };
    active.dirty = active.baseline !== fields;
    renderLibrary();
  });

  entriesEl.addEventListener("input", () => {
    if (outputEl.textContent) resetValidationUi();
    updateDirty();
  });
  entriesEl.addEventListener("change", updateDirty);
  entriesEl.addEventListener("dragend", updateDirty);
  new MutationObserver(updateDirty).observe(entriesEl, { childList: true, subtree: true });

  function release(doc) {
    for (const url of doc.previewUrls) URL.revokeObjectURL(url);
    for (const collection of Object.values(doc.media)) {
      if (!(collection instanceof Map)) continue;
      for (const item of collection.values()) {
        if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
      }
    }
  }

  typeSelect.addEventListener("change", () => activate(typeSelect.value));
  confirmGalleryBtn.onclick = () => {
    confirmGalleryName();
    activate(typeSelect.value, confirmedGalleryName);
  };
  loadOnlineBtn.onclick = async () => {
    if (active && !confirm("Diese Datei neu laden und lokale Änderungen daran verwerfen?")) return;
    const previous = active;
    const type = typeSelect.value;
    const name = confirmedGalleryName;
    if (previous) documents.delete(previous.path);
    activate(type, name);
    const container = document.querySelector("main");
    container.inert = true;
    byId("settingsBtn").disabled = byId("reviewBtn").disabled = true;
    try {
      await loadOnlineJson();
      if (!onlineJsonLoaded) {
        const error = loadOnlineBtn.textContent;
        if (previous) documents.set(previous.path, previous);
        activate(type, name);
        loadOnlineBtn.textContent = error;
        return;
      }
      if (previous) release(previous);
      active = {
        type, name, path: getDataPath(), nodes: document.createDocumentFragment(),
        baseline: signature(), dirty: false, previewUrls: new Set(),
        media: { selectedGalleryFiles, pendingGalleryRepoDeletes, detachedGalleryUploads,
          selectedManagedFiles, pendingManagedRepoDeletes, detachedManagedUploads,
          selectedEntryImageFiles, pendingEntryImageRepoDeletes, detachedEntryImageUploads }
      };
      documents.set(active.path, active);
      renderLibrary();
      byId("editorTitle").scrollIntoView({ block: "start" });
    } finally {
      container.inert = false;
      byId("settingsBtn").disabled = false;
      byId("reviewBtn").disabled = !documents.size;
    }
  };

  sourceBranchInput.addEventListener("change", event => {
    if (source === getSourceBranch() || (documents.size && !confirm("Quell-Branch wechseln und alle offenen Dateien schließen?"))) {
      sourceBranchInput.value = source;
      event.stopImmediatePropagation();
      return;
    }
    source = getSourceBranch();
    documents.forEach(release);
    documents.clear();
    activate(typeSelect.value);
  }, true);
  function confirmLeave(event) {
    if (document.documentElement.matches(".auth-pending, .auth-locked")) return;
    event.preventDefault();
    event.returnValue = true;
  }
  window.addEventListener("beforeunload", confirmLeave);
  window.addEventListener("skv-before-logout", event => {
    const warning = [...documents.values()].some(changed)
      ? "Abmelden und alle nicht committeten Änderungen verwerfen?"
      : "Wirklich vom ContentManager abmelden?";
    if (!window.confirm(warning)) {
      event.preventDefault();
      return;
    }
    // Logout reloads the page after clearing the session. Ask only once.
    window.removeEventListener("beforeunload", confirmLeave);
  });

  byId("settingsBtn").onclick = () => {
    settings.hidden = !settings.hidden;
    byId("settingsBtn").setAttribute("aria-expanded", String(!settings.hidden));
    if (!settings.hidden) window.scrollTo(0, 0);
  };
  byId("libraryBtn").onclick = () => byId("library").scrollIntoView();
  byId("closeReview").onclick = () => review.close();
  progress.oncancel = event => event.preventDefault();

  function chooseFiles() {
    const list = byId("reviewFiles");
    list.replaceChildren();
    byId("reviewTarget").textContent = getSourceBranch() + " → " + getTargetBranch();
    const selected = new Set();
    const hasChanges = [...documents.values()].some(changed);
    function toggle(doc, checked) {
      if (checked) selected.add(doc);
      else selected.delete(doc);
      byId("prepareBtn").disabled = !selected.size;
    }
    for (const doc of documents.values()) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = changed(doc) || (doc === active && !hasChanges);
      toggle(doc, box.checked);
      box.onchange = () => toggle(doc, box.checked);
      label.append(box, doc.path + " · " + status(doc));
      list.append(label);
    }
    byId("prepareBtn").onclick = () => {
      review.close();
      commitSelection([...selected]);
    };
    review.showModal();
  }
  byId("reviewBtn").onclick = commitBtn.onclick = chooseFiles;

  async function commitSelection(selection) {
    const owner = CONFIG.GITHUB_OWNER;
    const repo = CONFIG.GITHUB_REPO;
    const branch = getTargetBranch();
    const files = [];
    const paths = new Set();
    const summary = byId("commitSummary");
    const original = active;
    const snapshots = new Map();
    try {
      for (const doc of selection) {
        activate(doc.type, doc.name);
        validateAndGenerate({ scroll: false });
        const json = getOutputJson();
        snapshots.set(doc, signature());
        if (!json) {
          validationPanel.scrollIntoView();
          return;
        }
        for (const file of collectCommitFiles(json)) {
          if (paths.has(file.path)) throw new Error("Mehrfacher Dateipfad: " + file.path);
          paths.add(file.path);
          files.push(file);
        }
      }
      if (original && original !== active) activate(original.type, original.name);
      const renderer = selection.some(doc => doc.type === "narrengipfel");
      summary.textContent = files.map(file => (file.delete ? "Löschen: " : "") + file.path).join("\n");
      if (renderer) summary.textContent += "\nBei Bedarf: src/js/elements/narrengipfel.js";
      const input = await openCommitDialog("Aktualisiere " + selection.map(doc => doc.path.split("/").pop()).join(", "));
      if (!input) return;
      progress.showModal();
      const token = input.token;
      for (const file of files) {
        if (file.file) file.contentBase64 = await fileToBase64(file.file);
      }
      const headSha = await ensureBranchExists({ owner, repo, branch, token, baseBranch: source });
      if (renderer) await includeRenderer(files, owner, repo, headSha, token);
      const sha = await createSingleGitHubCommit({
        owner, repo, branch, token, message: input.commitMessage, files, headSha
      });
      for (const doc of selection) {
        doc.baseline = snapshots.get(doc);
        doc.dirty = false;
        doc.check = null;
        for (const collection of Object.values(doc.media)) {
          // Existing previews still use these URLs until the tab or document closes.
          if (collection instanceof Map) {
            for (const item of collection.values()) {
              if (item.objectUrl) doc.previewUrls.add(item.objectUrl);
            }
          }
          collection.clear();
        }
      }
      renderLibrary();
      setCommitStatus(`Commit erfolgreich · ${files.length} Dateien · <a target="_blank" rel="noopener" href="https://github.com/${owner}/${repo}/commit/${encodeURIComponent(sha)}">Auf GitHub ansehen</a>`, "success");
    } catch (error) {
      setCommitStatus("Commit fehlgeschlagen: " + escapeHtml(error.message), "error");
    } finally {
      summary.textContent = "";
      if (progress.open) progress.close();
      if (commitStatus.textContent) commitStatus.scrollIntoView();
    }
  }

  activate(typeSelect.value);
})();

// Navigation only changes visibility. Serialization and validation always see the full file.
(() => {
  const bar = document.getElementById("locationBar");
  const trail = document.getElementById("editorTrail");
  const back = document.getElementById("levelBack");
  const header = document.querySelector(".app-header");
  const root = document.documentElement;
  const levels = ".entry, .editor-level";
  const listNames = { links: "Links", socials: "Soziale Medien", fragen: "Fragen",
    adultPair: "Prinzenpaar", childPair: "Kinderprinzenpaar" };

  function current() {
    return entriesEl.querySelector(".level-current") || entriesEl.querySelector(".entry:not(.is-collapsed)");
  }

  function parentLevel(node) {
    return node.parentElement.closest(levels);
  }

  function title(node) {
    if (node.matches(".entry")) return node.querySelector(".entry-summary").textContent;
    if (node.matches(".list-block")) {
      return listNames[node.dataset.field] || node.querySelector(".list-block-title").textContent.replace(/ \*$/, "");
    }
    const position = [...node.parentElement.children].indexOf(node) + 1;
    if (node.matches(".list-item")) {
      const field = node.closest(".list-block").dataset.field;
      const values = [...node.querySelectorAll(":scope > .form-field [data-sub-field]")]
        .map(input => input.value.trim()).filter(Boolean);
      return (field === "links" ? "Link " : "Eintrag ") + position +
        (values.length ? " · " + values.slice(0, field === "links" ? 2 : 1).join(" · ") : "");
    }
    const name = node.querySelector(":scope > .narrengipfel-field-heading label")?.textContent || "Eintrag";
    if (!node.parentElement.matches(".narrengipfel-list")) return name;
    const value = node.querySelector("input:not([type=checkbox]),textarea")?.value;
    return name + " " + position + (value ? " · " + value : "");
  }

  const navigation = document.getElementById("itemNavigation");
  const previous = document.getElementById("previousItem");
  const next = document.getElementById("nextItem");
  const position = document.getElementById("itemPosition");

  function updateNavigation(selected) {
    const isRow = selected?.matches(".entry, .list-item, .narrengipfel-list > .editor-level");
    const rows = isRow ? [...selected.parentElement.children] : [];
    navigation.hidden = rows.length < 2;
    if (navigation.hidden) return;
    const index = rows.indexOf(selected);
    previous.disabled = index === 0;
    next.disabled = index === rows.length - 1;
    const text = (index + 1) + " / " + rows.length;
    if (position.textContent !== text) position.textContent = text;
    previous.title = previous.disabled ? "" : title(rows[index - 1]);
    next.title = next.disabled ? "" : title(rows[index + 1]);
  }

  function step(direction) {
    const selected = current();
    const target = direction < 0 ? selected.previousElementSibling : selected.nextElementSibling;
    if (!target) return;
    navigate(target);
    const button = direction < 0 ? previous : next;
    (button.disabled ? (direction < 0 ? next : previous) : button).focus({ preventScroll: true });
  }
  previous.onclick = () => step(-1);
  next.onclick = () => step(1);

  function refresh() {
    const selected = current();
    updateNavigation(selected);
    back.hidden = !selected;
    const path = [];
    for (let node = selected; node; node = parentLevel(node)) path.unshift(node);
    trail.replaceChildren();
    for (const node of path) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = button.title = title(node);
      button.onclick = () => navigate(node);
      trail.append(button);
    }
    trail.scrollLeft = trail.scrollWidth;
    if (!selected) return;
    for (const button of selected.querySelectorAll(".open-level")) {
      if (parentLevel(button.parentElement) !== selected) continue;
      const text = title(button.parentElement);
      if (button.textContent !== text) button.textContent = text;
    }
  }

  function navigate(node) {
    if (!node) {
      collapseAllEntries();
      renumberAndRefreshSummaries();
    } else {
      const entry = node.closest(".entry");
      if (entry.classList.contains("is-collapsed")) expandEntry(entry);
      resetEditorLevel(entry);
      if (node !== entry) {
        node.classList.add("level-current");
        for (let child = node; child !== entry; child = child.parentElement) {
          child.classList.add("level-branch");
          child.parentElement.classList.add("level-parent");
          if (child.setCollapsed) child.setCollapsed(false);
          if (child.matches(".narrengipfel-section")) child.open = true;
        }
      }
    }
    refresh();
    (navigation.hidden ? entriesEl : navigation).scrollIntoView({ block: "start" });
    if (!back.hidden) back.focus({ preventScroll: true });
  }

  entriesEl.addEventListener("skv-show-field", event => {
    const field = event.target;
    navigate(field.closest(levels));
    const visible = field.getClientRects().length ? field : field.closest(".form-field");
    visible?.scrollIntoView({ block: "center" });
    visible?.focus({ preventScroll: true });
  });
  back.onclick = () => navigate(parentLevel(current()));
  entriesEl.addEventListener("click", event => {
    const control = event.target.closest(".open-level, .list-toggle-btn, .narrengipfel-section > summary");
    if (control) {
      event.preventDefault();
      const node = control.closest(".editor-level");
      navigate(node === current() ? parentLevel(node) : node);
    } else if (event.target.closest(".edit-btn, .done-btn")) {
      refresh();
      (navigation.hidden ? entriesEl : navigation).scrollIntoView({ block: "start" });
    }
  });

  // When the current row is deleted, its list becomes the active level.
  new MutationObserver(() => {
    const list = entriesEl.querySelector(".level-parent:not(:has(> .level-branch))")?.closest(".editor-level");
    if (list) navigate(list);
    else refresh();
  }).observe(entriesEl, { childList: true, subtree: true });
  new ResizeObserver(() => {
    root.style.setProperty("--header-height", header.offsetHeight + "px");
  }).observe(header);
  new ResizeObserver(() => {
    root.style.setProperty("--location-height", bar.offsetHeight + "px");
  }).observe(bar);
})();
