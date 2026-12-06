const DAY = 86400000;
const IST = 19800000;
const local = date => new Date(new Date(date).getTime() + IST);
const key = date => local(date).toISOString().slice(0, 10);
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function working(date, holidays = []) {
  const d = local(date), weekday = d.getUTCDay(), ordinal = Math.ceil(d.getUTCDate() / 7);
  return weekday !== 0 && !(weekday === 6 && [2, 4].includes(ordinal)) && !holidays.includes(key(date));
}
function midnight(date) { const d = local(date); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST); }
function addDays(date, count, holidays = []) {
  let result = new Date(date);
  for (let n = 0; n < count;) {
    result = new Date(+result + DAY);
    if (working(result, holidays)) n++;
  }
  return result;
}
function deadline(received, days, holidays = []) {
  const receivedAt = new Date(received);
  let day = midnight(receivedAt);
  if (+receivedAt > +day + 18 * 3600000) day = new Date(+day + DAY);
  while (!working(day, holidays)) day = new Date(+day + DAY);
  return new Date(+addDays(day, days, holidays) + 18 * 3600000);
}
// Working days are 24-hour IST calendar dates, not Variant B business hours.
// Preserve fractional days so repeated short pauses never round away time.
function pausedDuration(start, end, holidays = []) {
  let cursor = new Date(start), total = 0;
  if (+end < +cursor) throw new Error('Clock precedes pause');
  while (+cursor < +end) {
    const next = Math.min(+midnight(cursor) + DAY, +end);
    if (working(cursor, holidays)) total += next - cursor;
    cursor = new Date(next);
  }
  return total;
}
function extend(date, duration, holidays = []) {
  let cursor = new Date(date), remaining = duration;
  while (remaining > 0) {
    if (!working(cursor, holidays)) { cursor = new Date(+midnight(cursor) + DAY); continue; }
    const amount = Math.min(remaining, +midnight(cursor) + DAY - +cursor);
    cursor = new Date(+cursor + amount); remaining -= amount;
  }
  return cursor;
}
async function holidaysFor(models) { return (await models.Holiday.find().select('date').lean()).map(h => h.date); }
function initialSla(now, holidays, level = 1) {
  const due = deadline(now, level === 1 ? 7 : 5, holidays);
  return {
    originalDeadline: due,
    currentDeadline: due,
    ...(level === 1 ? { acknowledgementDeadline: deadline(now, 2, holidays) } : {}),
    slaHistory: [{ action: 'started', at: now, level, nextDeadline: due }]
  };
}
module.exports = { DAY, validDate, working, addDays, deadline, pausedDuration, extend, holidaysFor, initialSla };
