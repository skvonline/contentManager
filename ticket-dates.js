// Verkaufstermine werden in der bestehenden FAQ-Seite gepflegt, nicht in einem neuen Datenformat.
let ticketDatesSource = null;

function findTicketDatesBlock(html) {
  const sections = [...html.matchAll(/<section\b[^>]*>/gi)].filter(match => {
    const classes = match[0].match(/\bclass\s*=\s*(["'])(.*?)\1/i);
    return classes?.[2].split(/\s+/).includes('ticket-dates');
  });
  if (sections.length !== 1) throw new Error("Genau ein .ticket-dates-Terminblock wird benötigt.");
  const start = sections[0].index;
  const tags = /<\/?section\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 0;
  for (let match; (match = tags.exec(html));) {
    depth += /^<\//.test(match[0]) ? -1 : 1;
    if (!depth) return { start, end: tags.lastIndex, html: html.slice(start, tags.lastIndex) };
  }
  throw new Error("Der Terminblock ist nicht vollständig.");
}

// Explizit Berlin verwenden, unabhängig von der Zeitzone des bearbeitenden Geräts.
function ticketBerlinLocal(value) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}:${fields.second}`;
}

function ticketBerlinTimestamp(value) {
  const local = value?.length === 16 ? `${value}:00` : value;
  if (!isTicketLocalDate(local, true)) return null;
  // Bei der doppelten Stunde im Herbst gilt das erste Vorkommen (Sommerzeit).
  for (const offset of ['+02:00', '+01:00']) {
    const timestamp = local + offset;
    if (ticketBerlinLocal(timestamp) === local) return timestamp;
  }
  // Nicht existierende Uhrzeiten beim Wechsel zur Sommerzeit nicht still verschieben.
  return null;
}

function parseTicketDates(html) {
  const block = findTicketDatesBlock(html);
  const section = new DOMParser().parseFromString(block.html, "text/html").querySelector('.ticket-dates');
  const articles = section.querySelectorAll('.ticket-date');
  const preOrder = articles[0]?.querySelector('time');
  const sale = articles[2]?.querySelector('time');
  const location = section.querySelector('.ticket-dates-location');
  if (articles.length !== 3 || !preOrder || !sale || !location) throw new Error("Der Aufbau des Terminblocks wird nicht unterstützt.");
  const visibility = name => {
    const value = section.getAttribute(name) || '';
    const match = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})([+-]\d{2}:\d{2})$/);
    if (!match) throw new Error(`${name}: Datum mit Sekunden und Zeitzonenversatz erforderlich.`);
    return ticketBerlinLocal(value);
  };
  const from = visibility('data-publish-at');
  const until = visibility('data-delete-at');
  return {
    visibleFrom: from, visibleUntil: until,
    preOrder: preOrder.getAttribute('datetime') || '',
    sale: sale.getAttribute('datetime') || '',
    pickups: [...articles[1].querySelectorAll('time')].map(time => {
      const end = time.textContent.match(/bis\s+(\d{1,2})(?::(\d{2}))?\s*Uhr/i);
      if (!end) throw new Error("Die Endzeit eines Abholtermins konnte nicht gelesen werden.");
      return { start: time.getAttribute('datetime') || '', end: `${end[1].padStart(2, '0')}:${end[2] || '00'}` };
    }),
    location: location.textContent.trim()
  };
}

function isTicketLocalDate(value, seconds = false) {
  const pattern = seconds ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/ : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!pattern.test(value || '')) return false;
  const date = new Date(`${value}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, seconds ? 19 : 16) === value;
}

function validateTicketDates(data) {
  const errors = [];
  for (const name of ['visibleFrom', 'visibleUntil']) {
    if (!isTicketLocalDate(data[name], true)) errors.push(`${name}: Bitte Datum und Uhrzeit einschließlich Sekunden angeben.`);
  }
  const from = ticketBerlinTimestamp(data.visibleFrom);
  const until = ticketBerlinTimestamp(data.visibleUntil);
  if (!from || !until) errors.push('Bitte existierende Berliner Uhrzeiten für den Anzeigezeitraum angeben.');
  if (from && until && new Date(from) >= new Date(until)) {
    errors.push('Der Anzeigezeitraum muss vor dem Ausblendzeitpunkt beginnen.');
  }
  for (const name of ['preOrder', 'sale']) {
    if (!ticketBerlinTimestamp(data[name])) errors.push(`${name}: Bitte ein gültiges Datum und eine Uhrzeit angeben.`);
  }
  if (!Array.isArray(data.pickups) || !data.pickups.length) errors.push('Bitte mindestens einen Abholtermin angeben.');
  (data.pickups || []).forEach((item, index) => {
    if (!ticketBerlinTimestamp(item.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.end || '') || item.end <= item.start.slice(11)) {
      errors.push(`Abholtermin ${index + 1}: Datum, Beginn und eine spätere Endzeit am selben Tag angeben.`);
    }
  });
  if (!data.location?.trim()) errors.push('Bitte den Ort angeben.');
  return errors;
}

function renderTicketDatesBlock(data) {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const label = value => `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`;
  const time = (value, end) => `<time datetime="${escape(value)}">${label(value)} ${end ? `von ${value.slice(11)} bis ${escape(end)} Uhr` : `ab ${value.slice(11)} Uhr`}</time>`;
  return `<section class="ticket-dates" aria-labelledby="ticket-dates-title"
    data-publish-at="${escape(ticketBerlinTimestamp(data.visibleFrom))}"
    data-delete-at="${escape(ticketBerlinTimestamp(data.visibleUntil))}" hidden>
    <h2 id="ticket-dates-title">Aktuelle Termine zum Kartenverkauf</h2>
    <div class="ticket-dates-list">
        <article class="ticket-date">
            <span class="ticket-date-step" aria-hidden="true">1</span>
            <h3>Beginn der Kartenvorbestellung</h3>
            <p>${time(data.preOrder)}</p>
        </article>
        <article class="ticket-date">
            <span class="ticket-date-step" aria-hidden="true">2</span>
            <h3>Termine zur Abholung</h3>
            <ul>${data.pickups.map(item => `<li>${time(item.start, item.end)}</li>`).join('\n')}</ul>
        </article>
        <article class="ticket-date">
            <span class="ticket-date-step" aria-hidden="true">3</span>
            <h3>Beginn des freien Verkaufs</h3>
            <p>${time(data.sale)}</p>
        </article>
    </div>
    <p class="ticket-dates-location">${escape(data.location)}</p>
</section>`;
}

function updateTicketDatesHtml(html, data) {
  const errors = validateTicketDates(data);
  if (errors.length) throw new Error(errors.join(' '));
  const block = findTicketDatesBlock(html);
  return html.slice(0, block.start) + renderTicketDatesBlock(data) + html.slice(block.end);
}

function generateTicketDates() {
  resetValidationUi();
  const entries = [...entriesEl.querySelectorAll('.entry')];
  const errors = [];
  if (!ticketDatesSource || ticketDatesSource.url !== getFetchUrl()) errors.push({ text: 'Bitte die FAQ-Seite aus dem aktuellen Quell-Branch neu laden.' });
  if (entries.length !== 1) errors.push({ text: 'Bitte genau einen Terminblock bearbeiten.' });
  const data = entries.length === 1 ? readEntry(entries[0]) : null;
  if (data) errors.push(...validateTicketDates(data).map(text => ({ text })));
  renderValidation(errors);
  if (!errors.length) {
    outputEl.textContent = updateTicketDatesHtml(ticketDatesSource.html, data);
    resultActions.classList.remove('hidden');
  }
  validationPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function mergeTicketDatesHtml(targetHtml, generatedHtml) {
  const target = findTicketDatesBlock(targetHtml);
  const generated = findTicketDatesBlock(generatedHtml);
  return targetHtml.slice(0, target.start) + generated.html + targetHtml.slice(target.end);
}
