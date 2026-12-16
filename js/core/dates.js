// Calendar helpers. Runs are bucketed by their *local* wall-clock date
// (the date the runner experienced), expressed as a "day number" since 1970-01-01.
export const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, '0');

export function dayNumFromYMD(y, m, d) { return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS); }
export function dayNum(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return dayNumFromYMD(y, m, d);
}
export function dateStr(dn) { return new Date(dn * DAY_MS).toISOString().slice(0, 10); }
export function localDateStr(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export function todayDn(now = new Date()) { return dayNum(localDateStr(now)); }
/** 0 = Monday … 6 = Sunday */
export function weekday(dn) { return (((dn + 3) % 7) + 7) % 7; }
/** Monday-based week index */
export function weekIndex(dn) { return Math.floor((dn + 3) / 7); }
export function weekStartDn(wi) { return wi * 7 - 3; }
export function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const dn = dayNum(s);
  return dateStr(dn) === s;
}
export function minutesToHHMM(min) { return `${pad(Math.floor(min / 60) % 24)}:${pad(Math.round(min % 60))}`; }
export function hhmmToMinutes(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmtCache = new Map();
function fmt(opts) {
  const k = JSON.stringify(opts);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...opts }));
  return fmtCache.get(k);
}
export function fmtDay(dn, opts = { day: 'numeric', month: 'short', year: 'numeric' }) { return fmt(opts).format(new Date(dn * DAY_MS)); }
export function fmtDayShort(dn) { return fmtDay(dn, { day: 'numeric', month: 'short' }); }
export function fmtMonthYear(dn) { return fmtDay(dn, { month: 'short', year: 'numeric' }); }
export function fmtWeekdayDate(dn) { return fmtDay(dn, { weekday: 'short', day: 'numeric', month: 'short' }); }

export function relativeDay(dn, today) {
  const d = dn - today;
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  if (d > 1 && d < 7) return WEEKDAYS[weekday(dn)];
  return fmtWeekdayDate(dn);
}
export function durationWords(days) {
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `${months} months`;
  const years = days / 365.25;
  return `${years.toFixed(years < 10 ? 1 : 0).replace(/\.0$/, '')} years`;
}
