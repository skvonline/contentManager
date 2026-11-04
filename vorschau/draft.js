/* Preview-only placeholders. Never write these values back to the CM or export. */
(() => {
  function prepare(value) {
    const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const source = object(value);
    const hints = [];
    const label = path => `✎ Im CM ausfüllen: Narrengipfel → ${path}`;
    const text = (value, path) => typeof value === 'string' && value.trim() ? value : label(path);
    const list = (value, map) => (Array.isArray(value) && value.length ? value : [undefined]).map(map);
    const hint = (selector, path, replace = false) => hints.push({ selector, text: label(path), replace });
    const missing = value => typeof value !== 'string' || !value.trim();
    const image = (value, path, selector, caption = true) => {
      const image = object(value);
      let src = image.src;
      if (missing(src)) {
        const escape = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
        src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500"><rect width="800" height="500" fill="#fff5d6"/><rect x="12" y="12" width="776" height="476" rx="16" fill="none" stroke="#936000" stroke-width="3" stroke-dasharray="12 8"/><text x="400" y="220" text-anchor="middle" font-family="Arial" font-size="24" fill="#633f00">Bild im CM auswählen</text><text x="400" y="265" text-anchor="middle" font-family="Arial" font-size="18" fill="#633f00">${escape(path)}</text></svg>`);
        hint(selector, `${path} → Dateipfad`);
      }
      if (missing(image.alt)) hint(selector, `${path} → Alternativtext`);
      return { ...image, src, alt: text(image.alt, `${path} → Alternativtext`), ...(caption ? { caption: text(image.caption, `${path} → Bildunterschrift`) } : {}) };
    };
    const idea = object(source.idea);
    const stage = object(source.stage);
    const review = object(source.review);
    const media = object(source.media);
    const join = object(source.join);
    const data = {
      ...source,
      title: text(source.title, 'Überschrift'),
      motto: text(source.motto, 'Motto'),
      intro: text(source.intro, 'Einleitung'),
      email: typeof source.email === 'string' ? source.email : '',
      logo: image(source.logo, 'Logo', '.sng-brand', false),
      idea: { ...idea, title: text(idea.title, 'Die Idee → Überschrift'),
        paragraphs: list(idea.paragraphs, (value, index) => text(value, `Die Idee → Textabsätze → ${index + 1}`)),
        values: list(idea.values, (value, index) => {
          const item = object(value);
          return { ...item, title: text(item.title, `Die Idee → Gemeinsame Werte → ${index + 1} → Überschrift`), text: text(item.text, `Die Idee → Gemeinsame Werte → ${index + 1} → Beschreibung`) };
        }) },
      stage: { ...stage, ...Object.fromEntries([['title', 'Überschrift'], ['text', 'Beschreibung'], ['spirit', 'Gemeinschaftsgedanke'], ['notice', 'Hinweis']].map(([key, name]) => [key, text(stage[key], `Bühne → ${name}`)])) },
      media: { ...media,
        hero: image(media.hero, 'Bilder → Einstiegsbild', '.sng-hero-copy', false),
        stage: image(media.stage, 'Bilder → Bühnenbild', '.sng-stage-photo'),
        gallery: list(media.gallery, (value, index) => image(value, `Bilder → Bildergalerie → ${index + 1}`, `.sng-gallery > figure:nth-child(${index + 1})`)) },
      review: { ...review, title: text(review.title, 'Rückblick → Überschrift'),
        paragraphs: list(review.paragraphs, (value, index) => text(value, `Rückblick → Textabsätze → ${index + 1}`)),
        stats: list(review.stats, (value, index) => {
          const item = object(value);
          return { ...item, value: text(item.value, `Rückblick → Kennzahlen → ${index + 1} → Wert`), label: text(item.label, `Rückblick → Kennzahlen → ${index + 1} → Beschriftung`) };
        }),
        quotes: list(review.quotes, (value, index) => {
          const item = object(value);
          return { ...item, text: text(item.text, `Rückblick → Gastvereinszitate → ${index + 1} → Beschreibung`), club: text(item.club, `Rückblick → Gastvereinszitate → ${index + 1} → Gastverein`) };
        }) },
      join: { ...join, title: text(join.title, 'Allgemeine Einladung → Überschrift'), text: text(join.text, 'Allgemeine Einladung → Beschreibung') },
      next: source.next == null ? null : { ...object(source.next) },
    };
    if (missing(source.email)) hint('.sng-hero-copy .sng-actions, .sng-join-contact, .sng-next-promo .sng-actions', 'Kontaktadresse');
    const video = object(review.video);
    if (missing(video.src)) {
      data.review.video = { ...video, src: '' };
      hint('.sng-review-layout', 'Rückblick → Rückblickvideo → Video-URL oder Dateipfad');
    } else {
      data.review.video = { ...video, title: text(video.title, 'Rückblick → Rückblickvideo → Videotitel') };
      if (video.provider !== 'instagram') data.review.video.caption = text(video.caption, 'Rückblick → Rückblickvideo → Videobeschreibung (MP4)');
      if (missing(video.title)) hint('.sng-video-figure, .sng-instagram-figure', 'Rückblick → Rückblickvideo → Videotitel');
    }
    if (data.next) {
      for (const [key, name] of [['edition', 'Veranstaltungsname'], ['eyebrow', 'Kleine Überschrift'], ['text', 'Beschreibung'], ['location', 'Veranstaltungsort']]) data.next[key] = text(data.next[key], `Nächste Ausgabe → ${name}`);
      if (missing(data.next.detailsUrl)) {
        data.next.detailsUrl = '';
        hint('.sng-next-promo .sng-actions', 'Nächste Ausgabe → Link zu Veranstaltungsdetails');
      }
      const date = typeof data.next.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.next.date) ? new Date(`${data.next.date}T12:00:00Z`) : null;
      if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== data.next.date) {
        // The original renderer requires a Date. Replace its date block with a hint before reporting ready.
        data.next.date = '2000-01-01';
        hint('.sng-promo-date', 'Nächste Ausgabe → Veranstaltungsdatum', true);
      }
    }
    return { data, hints };
  }
  window.PreviewDraft = { prepare };
})();
