// Unit conversion and formatting. Internally: metres, seconds.
export const M_PER_MI = 1609.344;

export function lengthToMeters(value, unit) {
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const u = String(unit || '').trim().toLowerCase();
  switch (u) {
    case 'km': return v * 1000;
    case 'm': return v;
    case 'cm': return v / 100;
    case 'mi': case 'mile': case 'miles': return v * M_PER_MI;
    case 'yd': case 'yard': case 'yards': return v * 0.9144;
    case 'ft': case 'foot': case 'feet': return v * 0.3048;
    default: return null;
  }
}
export function durationToSeconds(value, unit) {
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const u = String(unit || 'min').trim().toLowerCase();
  switch (u) {
    case 's': case 'sec': case 'second': case 'seconds': return v;
    case 'ms': return v / 1000;
    case 'min': case 'minute': case 'minutes': return v * 60;
    case 'h': case 'hr': case 'hour': case 'hours': return v * 3600;
    default: return null;
  }
}

export function distLabel(units) { return units === 'mi' ? 'mi' : 'km'; }
export function toDisplayDist(m, units) { return units === 'mi' ? m / M_PER_MI : m / 1000; }
export function fromDisplayDist(v, units) { return units === 'mi' ? v * M_PER_MI : v * 1000; }
export function fmtDist(m, units, digits = 1) {
  if (m == null) return '—';
  return `${toDisplayDist(m, units).toFixed(digits)} ${distLabel(units)}`;
}
export function fmtDistNum(m, units, digits = 1) { return m == null ? '—' : toDisplayDist(m, units).toFixed(digits); }

/** pace in seconds per km */
export function paceSecPerKm(distanceM, durationSec) {
  if (!distanceM || distanceM < 200 || !durationSec) return null;
  return durationSec / (distanceM / 1000);
}
export function fmtPace(secPerKm, units) {
  if (secPerKm == null) return '—';
  const s = units === 'mi' ? secPerKm * (M_PER_MI / 1000) : secPerKm;
  let mm = Math.floor(s / 60), ss = Math.round(s - mm * 60);
  if (ss === 60) { mm += 1; ss = 0; }
  return `${mm}:${String(ss).padStart(2, '0')} /${distLabel(units)}`;
}
export function fmtPaceDelta(deltaSecPerKm, units) {
  const s = Math.abs(units === 'mi' ? deltaSecPerKm * (M_PER_MI / 1000) : deltaSecPerKm);
  return `${Math.round(s)} s/${distLabel(units)}`;
}
export function fmtDuration(sec) {
  if (sec == null) return '—';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtMinutes(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
/** Parse "mm:ss", "h:mm:ss" or plain minutes into seconds */
export function parseDurationInput(s) {
  s = String(s || '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) * 60;
  const parts = s.split(':').map((p) => p.trim());
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  const n = parts.map(Number);
  if (n.length === 2) return n[1] < 60 ? n[0] * 60 + n[1] : null;
  if (n.length === 3) return n[1] < 60 && n[2] < 60 ? n[0] * 3600 + n[1] * 60 + n[2] : null;
  return null;
}
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export function numWord(n) { return n >= 0 && n <= 10 && Number.isInteger(n) ? WORDS[n] : String(n); }
export function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }
