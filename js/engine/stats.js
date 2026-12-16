// Small, dependency-free statistics helpers shared by every analytics module.
import { weekIndex } from '../core/dates.js';

export function median(arr) {
  const a = arr.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
export function mean(arr) {
  const a = arr.filter((v) => v != null && Number.isFinite(v));
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
}
export function sum(arr) { return arr.reduce((s, v) => s + (v || 0), 0); }
export function sortRuns(runs) { return [...runs].sort((a, b) => a.startMs - b.startMs); }

/** Map weekIndex -> {runs:[], distanceM, count} */
export function groupByWeek(runs) {
  const m = new Map();
  for (const r of runs) {
    const wi = weekIndex(r.dn);
    if (!m.has(wi)) m.set(wi, { wi, runs: [], distanceM: 0, count: 0 });
    const g = m.get(wi);
    g.runs.push(r); g.count++; g.distanceM += r.distanceM || 0;
  }
  return m;
}
export function runsBetween(runs, fromDn, toDn) { return runs.filter((r) => r.dn >= fromDn && r.dn <= toDn); }

// Distance bands used to compare like with like.
export const BANDS = [
  { key: 'short', label: 'Short runs', range: 'under 4 km', min: 0, max: 4000 },
  { key: '5k', label: 'Around 5K', range: '4–6.5 km', min: 4000, max: 6500 },
  { key: 'mid', label: 'Medium runs', range: '6.5–12 km', min: 6500, max: 12000 },
  { key: 'long', label: 'Long runs', range: '12 km+', min: 12000, max: Infinity },
];
export function bandOf(distanceM) {
  if (distanceM == null) return null;
  return BANDS.find((b) => distanceM >= b.min && distanceM < b.max)?.key ?? null;
}
// A run that covered (about) 5 km. 4.98 km tolerates rounding of a 5.0 km display.
export const FIVE_K_MIN = 4980;
