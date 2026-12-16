import test from 'node:test';
import assert from 'node:assert/strict';
import { syncHealth, syncedAgo } from '../js/import/healthSync.js';
import { derive } from '../js/engine/derive.js';
import { dayNum } from '../js/core/dates.js';

function memStore(workouts = [], kv = {}) {
  const w = new Map(workouts.map((x) => [x.id, x])), k = new Map(Object.entries(kv));
  return {
    async getAllWorkouts() { return [...w.values()]; },
    async applyWorkoutChanges(put = [], remove = []) { for (const id of remove) w.delete(id); for (const x of put) w.set(x.id, x); },
    async getKV(key) { return k.get(key); },
    async setKV(key, v) { k.set(key, v); },
    async getAllKV() { return Object.fromEntries(k); },
    w, k,
  };
}
const run = (date, hh, mins, km, extra = {}) => {
  const startMs = Date.parse(`${date}T${hh}:00:00Z`);
  const dur = mins * 60;
  return { id: `hk-${startMs}-${dur}`, externalId: `UUID-${date}-${hh}`, source: 'apple-health', sourceName: 'Apple Watch', startMs, tzOffsetMin: 0,
    localDate: date, localMinutes: Number(hh) * 60, durationSec: dur, durationKind: 'moving', distanceM: km * 1000, avgHR: 150, cadence: 162, cadenceKind: 'derived-steps', elevationGainM: null, indoor: false, route: null, ...extra };
};
function fakeHealth(pages) {
  const calls = [];
  return { calls, async fetchRuns(opts) { calls.push(opts); return pages.shift() || { runs: [], deleted: [], anchor: 'A-end' }; } };
}

test('first sync reads everything, stores anchor, later syncs are incremental', async () => {
  const store = memStore();
  const hk = fakeHealth([{ runs: [run('2026-12-01', '07', 30, 5), run('2026-12-03', '07', 32, 5.2)], deleted: [], anchor: 'A1' }, { runs: [run('2026-12-05', '08', 25, 4)], deleted: [], anchor: 'A2' }]);
  const now = Date.parse('2026-12-06T10:00:00Z');
  const r1 = await syncHealth(store, hk, { now });
  assert.equal(r1.last.added, 2); assert.equal(r1.anchor, 'A1'); assert.equal(r1.connected, true); assert.equal(r1.last.full, true);
  assert.deepEqual(hk.calls[0], {});
  const r2 = await syncHealth(store, hk, { now: now + 1000 });
  assert.deepEqual(hk.calls[1], { anchor: 'A1' });
  assert.equal(r2.last.added, 1); assert.equal(store.w.size, 3); assert.equal(r2.firstAt, now);
});

test('no runs back (permission not granted) keeps doing full reads', async () => {
  const store = memStore();
  const hk = fakeHealth([{ runs: [], deleted: [], anchor: 'A0' }, { runs: [run('2026-12-01', '07', 30, 5)], deleted: [], anchor: 'A1' }]);
  const r1 = await syncHealth(store, hk);
  assert.equal(r1.anchor, null);
  await syncHealth(store, hk);
  assert.deepEqual(hk.calls[1], {});
  assert.equal(store.w.size, 1);
});

test('deletions in Health remove only Health-sourced runs with that UUID', async () => {
  const a = run('2026-12-01', '07', 30, 5), b = run('2026-12-03', '07', 32, 5.2);
  const manual = { ...run('2026-12-04', '07', 20, 3), id: 'm1', source: 'manual', externalId: a.externalId };
  const store = memStore([a, b, manual], { healthSync: { connected: true, anchor: 'A1', runsSeen: 2 } });
  const r = await syncHealth(store, fakeHealth([{ runs: [], deleted: [a.externalId], anchor: 'A2' }]));
  assert.equal(r.last.deleted, 1);
  assert.ok(!store.w.has(a.id)); assert.ok(store.w.has(b.id)); assert.ok(store.w.has('m1'));
});

test('a run already imported from an export file is matched, not duplicated, and gains its UUID', async () => {
  const fromFile = { ...run('2026-12-01', '07', 30, 5), externalId: undefined, avgHR: null, reflection: { enjoyment: 4, notes: 'felt good', updatedAt: 1 } };
  delete fromFile.externalId;
  const store = memStore([fromFile]);
  const r = await syncHealth(store, fakeHealth([{ runs: [run('2026-12-01', '07', 30, 5)], deleted: [], anchor: 'A1' }]));
  assert.equal(r.last.added, 0); assert.equal(store.w.size, 1);
  const w = [...store.w.values()][0];
  assert.equal(w.externalId, 'UUID-2026-12-01-07'); assert.equal(w.avgHR, 150); assert.equal(w.reflection.notes, 'felt good');
});

test('implausible HealthKit values are dropped, never kept', async () => {
  const store = memStore();
  await syncHealth(store, fakeHealth([{ runs: [run('2026-12-01', '07', 30, 5, { avgHR: 400 }), { ...run('2026-12-02', '07', 30, 5), durationSec: 0 }], deleted: [], anchor: 'A1' }]));
  assert.equal(store.w.size, 1);
  assert.equal([...store.w.values()][0].avgHR, null);
});

test('sync date extends the known data range so a recent gap is real inactivity, not missing data', async () => {
  const store = memStore();
  const now = Date.parse('2026-12-16T09:00:00');
  await syncHealth(store, fakeHealth([{ runs: [run('2026-10-01', '07', 30, 5), run('2026-10-03', '07', 30, 5), run('2026-10-06', '07', 30, 5)], deleted: [], anchor: 'A1' }]), { now });
  const d = derive({ workouts: await store.getAllWorkouts(), kv: { ...(await store.getAllKV()), profile: { onboarded: true } } }, { todayDn: dayNum('2026-12-16'), nowMinutes: 600 });
  assert.equal(d.analysis.dataStale, false);
  assert.equal(d.analysis.state, 'on-break');
});

test('syncedAgo wording', () => {
  const n = Date.parse('2026-12-16T12:00:00Z');
  assert.equal(syncedAgo(n - 10000, n), 'just now');
  assert.equal(syncedAgo(n - 5 * 60000, n), '5 min ago');
  assert.equal(syncedAgo(n - 3600000, n), '1 hour ago');
});
