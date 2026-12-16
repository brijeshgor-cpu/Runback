// Validated workout data model. Every workout stored by Runback passes through
// normaliseWorkout(); implausible values are removed (set to null), never invented.
import { isValidDateStr, dayNum } from './dates.js';
import { paceSecPerKm } from './units.js';

export const SOURCES = ['apple-health', 'manual', 'demo'];

/**
 * @typedef {Object} Workout
 * @property {string} id
 * @property {'apple-health'|'manual'|'demo'} source
 * @property {string|null} sourceName   app/device that recorded it
 * @property {string|null} externalId   HealthKit workout UUID (iOS app sync only)
 * @property {number} startMs           UTC epoch ms
 * @property {number|null} tzOffsetMin offset of the recorded local time
 * @property {string} localDate         YYYY-MM-DD as experienced by the runner
 * @property {number} localMinutes      minutes after local midnight
 * @property {number} durationSec
 * @property {'moving'|'elapsed'|'manual'} durationKind
 * @property {number|null} distanceM
 * @property {number|null} avgHR
 * @property {number|null} cadence       steps per minute
 * @property {number|null} elevationGainM
 * @property {boolean|null} indoor
 * @property {{points:number[][], n:number}|null} route
 * @property {Object|null} reflection
 * @property {string[]} flags
 */

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function normaliseWorkout(input) {
  const errors = [];
  const flags = [...(input.flags || [])];
  if (!input.id) errors.push('missing id');
  if (!isValidDateStr(input.localDate || '')) errors.push('invalid date');
  const startMs = num(input.startMs);
  if (startMs == null) errors.push('invalid start time');
  let durationSec = num(input.durationSec);
  if (durationSec == null || durationSec <= 0) errors.push('missing duration');
  else if (durationSec > 24 * 3600) errors.push('implausible duration');
  if (errors.length) return { ok: false, errors };

  let distanceM = num(input.distanceM);
  if (distanceM != null && (distanceM <= 0 || distanceM > 300000)) { distanceM = null; flags.push('distance_removed'); }
  if (distanceM != null) {
    const pace = paceSecPerKm(distanceM, durationSec);
    // Faster than 2:00/km or slower than 30:00/km is not a plausible running record.
    if (pace != null && (pace < 120 || pace > 1800)) { distanceM = null; flags.push('distance_implausible'); }
  }
  let avgHR = num(input.avgHR);
  if (avgHR != null && (avgHR < 30 || avgHR > 230)) { avgHR = null; flags.push('hr_removed'); }
  let cadence = num(input.cadence);
  if (cadence != null && (cadence < 60 || cadence > 260)) { cadence = null; flags.push('cadence_removed'); }
  let elevationGainM = num(input.elevationGainM);
  if (elevationGainM != null && (elevationGainM < 0 || elevationGainM > 10000)) { elevationGainM = null; flags.push('elevation_removed'); }
  let localMinutes = num(input.localMinutes);
  if (localMinutes == null || localMinutes < 0 || localMinutes >= 1440) localMinutes = null;

  const w = {
    id: String(input.id),
    source: SOURCES.includes(input.source) ? input.source : 'manual',
    sourceName: input.sourceName ? String(input.sourceName).slice(0, 80) : null,
    externalId: input.externalId ? String(input.externalId).slice(0, 64) : null,
    startMs,
    tzOffsetMin: num(input.tzOffsetMin),
    localDate: input.localDate,
    localMinutes,
    durationSec,
    durationKind: ['moving', 'elapsed', 'manual'].includes(input.durationKind) ? input.durationKind : 'manual',
    distanceM,
    avgHR,
    cadence,
    cadenceKind: cadence != null ? input.cadenceKind || null : null,
    elevationGainM,
    indoor: input.indoor === true ? true : input.indoor === false ? false : null,
    route: input.route && Array.isArray(input.route.points) ? { points: input.route.points.slice(0, 400), n: num(input.route.n) } : null,
    reflection: normaliseReflection(input.reflection),
    plannedId: input.plannedId || null,
    flags: [...new Set(flags)],
    importedAt: num(input.importedAt),
    updatedAt: num(input.updatedAt) ?? Date.now(),
  };
  return { ok: true, workout: w };
}

export function normaliseReflection(r) {
  if (!r || typeof r !== 'object') return null;
  const scale = (v, max) => { const n = num(v); return n != null && n >= 1 && n <= max ? Math.round(n) : null; };
  const out = {
    before: scale(r.before, 5), after: scale(r.after, 5),
    enjoyment: scale(r.enjoyment, 5), effort: scale(r.effort, 5),
    notes: r.notes ? String(r.notes).slice(0, 2000) : '',
  };
  if (out.before == null && out.after == null && out.enjoyment == null && out.effort == null && !out.notes) return null;
  out.updatedAt = num(r.updatedAt) ?? Date.now();
  return out;
}

/** Convenience fields derived on load (never stored). */
export function enrich(w) {
  const dn = dayNum(w.localDate);
  return Object.assign(w, {
    dn,
    pace: paceSecPerKm(w.distanceM, w.durationSec),
    endMs: w.startMs + w.durationSec * 1000,
  });
}
export function stripDerived(w) {
  const { dn, pace, endMs, ...rest } = w;
  return rest;
}
/** How much useful data a record carries – used to choose between overlapping records. */
export function richness(w) {
  return (w.distanceM != null ? 3 : 0) + (w.avgHR != null ? 1 : 0) + (w.cadence != null ? 1 : 0) +
    (w.elevationGainM != null ? 1 : 0) + (w.indoor != null ? 1 : 0) + (w.route ? 1 : 0) + (w.durationKind === 'moving' ? 1 : 0);
}
