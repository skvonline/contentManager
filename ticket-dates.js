function isTicketDateTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return false;
  const date = new Date(`${value}Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, value.length) === value;
}

function parseTicketTimestamp(value) {
  const match = typeof value === "string" && /^(.*)[+-](?:[01]\d|2[0-3]):[0-5]\d$/.exec(value);
  return match && isTicketDateTime(match[1]) ? Date.parse(value) : NaN;
}

function validateTicketDates(data) {
  const errors = [];
  const publishAt = parseTicketTimestamp(data.publishAt);
  const deleteAt = parseTicketTimestamp(data.deleteAt);
  if (!Number.isFinite(publishAt) || !Number.isFinite(deleteAt)) {
    errors.push("Der Anzeigezeitraum benötigt gültige ISO-Zeitstempel mit Zeitzonenversatz.");
  } else if (publishAt >= deleteAt) {
    errors.push("Der Anzeigezeitraum muss vor dem Ausblendzeitpunkt beginnen.");
  }

  const hasText = value => typeof value === "string" && Boolean(value.trim());
  if (!Array.isArray(data.steps) || !data.steps.length) {
    errors.push("Bitte mindestens einen Verkaufsschritt angeben.");
    return errors;
  }

  data.steps.forEach((step, index) => {
    const name = `Verkaufsschritt ${index + 1}`;
    if (!hasText(step?.title)) errors.push(`${name}: Bitte eine Überschrift angeben.`);
    if (!Array.isArray(step?.dates) || !step.dates.length) {
      errors.push(`${name}: Bitte mindestens einen Termin angeben.`);
      return;
    }
    step.dates.forEach((date, dateIndex) => {
      const datetime = date?.datetime;
      if (!isTicketDateTime(datetime) || datetime.length !== 16 || !hasText(date.label)) {
        errors.push(`${name}, Termin ${dateIndex + 1}: Bitte Datum, Beginn und sichtbaren Termintext angeben.`);
      }
    });
  });
  return errors;
}
