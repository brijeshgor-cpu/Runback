// Merges newly parsed workouts with stored ones. Pure function: easy to test.
// Rules:
//  • Same id (same start time + duration) => already imported; fill in fields that were missing.
//  • Overlapping in time by >= 50% with another run => the same run recorded by two apps/devices.
//    Keep the richer record; a user's diary reflection is always carried over.
//  • A manual entry overlapped by an imported workout is replaced by the imported one.
import { normaliseWorkout, richness } from '../core/model.js';

const FILLABLE = ['distanceM', 'avgHR', 'cadence', 'cadenceKind', 'elevationGainM', 'indoor', 'route', 'sourceName', 'externalId'];

function overlapFraction(a, b) {
  const aEnd = a.startMs + a.durationSec * 1000, bEnd = b.startMs + b.durationSec * 1000;
  const ov = Math.min(aEnd, bEnd) - Math.max(a.startMs, b.startMs);
  if (ov <= 0) return 0;
  return ov / Math.min(a.durationSec * 1000, b.durationSec * 1000);
}

export function mergeWorkouts(existing, incoming, { now = Date.now() } = {}) {
  const byId = new Map(existing.map((w) => [w.id, w]));
  const sorted = [...existing].sort((a, b) => a.startMs - b.startMs);
  const put = new Map();       // id -> workout to write
  const remove = new Set();    // ids to delete
  const summary = { parsed: incoming.length, added: 0, updated: 0, alreadyImported: 0, overlapSkipped: 0, replacedManual: 0, invalid: {}, rangeStart: null, rangeEnd: null };

  // Valid incoming, richest first within overlapping groups
  const valid = [];
  for (const raw of incoming) {
    const res = normaliseWorkout({ ...raw, importedAt: now, updatedAt: now });
    if (!res.ok) { for (const e of res.errors) summary.invalid[e] = (summary.invalid[e] || 0) + 1; continue; }
    valid.push(res.workout);
  }
  valid.sort((a, b) => a.startMs - b.startMs);

  // Bucket live records by UTC day so overlap checks stay fast for thousands of runs.
  const DAY = 86400000;
  const buckets = new Map();
  const addB = (w) => { const k = Math.floor(w.startMs / DAY); if (!buckets.has(k)) buckets.set(k, new Map()); buckets.get(k).set(w.id, w); };
  const delB = (w) => buckets.get(Math.floor(w.startMs / DAY))?.delete(w.id);
  sorted.forEach(addB);
  const nearby = (w) => { const k = Math.floor(w.startMs / DAY); const out = []; for (const d of [k - 1, k, k + 1]) for (const x of buckets.get(d)?.values() || []) out.push(x); return out; };
  for (const w of valid) {
    if (!summary.rangeStart || w.localDate < summary.rangeStart) summary.rangeStart = w.localDate;
    if (!summary.rangeEnd || w.localDate > summary.rangeEnd) summary.rangeEnd = w.localDate;

    const same = put.get(w.id) || (!remove.has(w.id) && byId.get(w.id));
    if (same) {
      let changed = false;
      const merged = { ...same };
      for (const f of FILLABLE) if ((merged[f] == null) && w[f] != null) { merged[f] = w[f]; changed = true; }
      if (changed) { merged.updatedAt = now; put.set(merged.id, merged); summary.updated++; }
      else summary.alreadyImported++;
      continue;
    }
    // Look for an overlapping run within ±1 day
    const near = nearby(w).filter((x) => overlapFraction(x, w) >= 0.5);
    if (near.length) {
      const other = near[0];
      if (other.source === 'manual') {
        remove.add(other.id); put.delete(other.id); delB(other);
        const nw = { ...w, reflection: other.reflection || w.reflection, plannedId: other.plannedId || w.plannedId };
        put.set(w.id, nw); addB(nw);
        summary.replacedManual++;
      } else if (richness(w) > richness(other)) {
        remove.add(other.id); put.delete(other.id); delB(other);
        const nw = { ...w, reflection: other.reflection || w.reflection, plannedId: other.plannedId || w.plannedId };
        put.set(w.id, nw); addB(nw);
        summary.overlapSkipped++;
      } else summary.overlapSkipped++;
      continue;
    }
    put.set(w.id, w); addB(w);
    summary.added++;
  }
  // "added" counts runs new to the library; replacements of richer duplicates are counted as overlaps.
  return { put: [...put.values()], remove: [...remove].filter((id) => !put.has(id)), summary };
}
