// Apple Health sync for the iOS app. The native plugin returns running workouts added or deleted since the
// last sync (an opaque HealthKit anchor); they go through the same validation and de-duplication as a file import.
import { mergeWorkouts } from './merge.js';
import { dateStr, todayDn } from '../core/dates.js';

/**
 * @param store    Runback store (openStore)
 * @param health   { fetchRuns({anchor}) -> {runs, deleted, anchor} }
 * @returns the saved healthSync record, with this sync's summary under `last`.
 */
export async function syncHealth(store, health, { now = Date.now(), full = false } = {}) {
  const prev = (await store.getKV('healthSync')) || {};
  const res = await health.fetchRuns(full || !prev.anchor ? {} : { anchor: prev.anchor });
  const incoming = Array.isArray(res?.runs) ? res.runs : [];
  const existing = await store.getAllWorkouts();

  const { put, remove, summary } = mergeWorkouts(existing, incoming, { now });

  // Runs deleted in Apple Health are removed here too — only Health-sourced records, matched by HealthKit UUID.
  const gone = new Set(Array.isArray(res?.deleted) ? res.deleted : []);
  let deleted = 0;
  if (gone.size) {
    for (const w of existing) if (w.source === 'apple-health' && w.externalId && gone.has(w.externalId)) { remove.push(w.id); deleted++; }
    for (let i = put.length - 1; i >= 0; i--) if (put[i].externalId && gone.has(put[i].externalId)) put.splice(i, 1);
  }
  await store.applyWorkoutChanges(put, remove);

  const runsSeen = (prev.runsSeen || 0) + incoming.length;
  const record = {
    connected: true,
    firstAt: prev.firstAt || now,
    lastAt: now,
    lastDate: dateStr(todayDn(new Date(now))),
    // iOS doesn't say whether read access was granted: until a run has ever come back, keep doing full reads
    // so runs appear as soon as the user allows access in Settings.
    anchor: runsSeen > 0 ? res?.anchor || null : null,
    runsSeen,
    last: { ...summary, deleted, full: full || !prev.anchor },
  };
  await store.setKV('healthSync', record);
  return record;
}

/** "just now", "5 min ago", "3 hours ago", else a date. */
export function syncedAgo(at, now = Date.now()) {
  const m = Math.round((now - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
