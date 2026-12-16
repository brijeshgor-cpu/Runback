import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHKDate, parseWorkoutElement, WorkoutScanner, parseAttrs } from '../js/import/healthParser.js';
import { processFile } from '../js/import/exportReader.js';
import { readZipDirectory, pickExportXml } from '../js/import/zip.js';
import { mergeWorkouts } from '../js/import/merge.js';

const fx = (n) => new File([readFileSync(new URL(`./fixtures/${n}`, import.meta.url))], n);

test('dates keep local wall-clock day and convert to UTC', () => {
  const d = parseHKDate('2026-11-20 23:30:00 -0500');
  assert.equal(d.localDate, '2026-11-20');
  assert.equal(d.localMinutes, 23 * 60 + 30);
  assert.equal(new Date(d.ms).toISOString(), '2026-11-21T04:30:00.000Z');
  assert.equal(d.tzOffsetMin, -300);
  assert.equal(parseHKDate('nonsense'), null);
  assert.equal(parseHKDate('2026-13-01 10:00:00 +0000'), null);
});

test('legacy workout in miles with elevation in cm', () => {
  const xml = '<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" totalDistance="3.1" totalDistanceUnit="mi" sourceName="A &amp; B" startDate="2024-01-01 07:00:00 +0000" endDate="2024-01-01 07:30:00 +0000"><MetadataEntry key="HKElevationAscended" value="4500 cm"/><MetadataEntry key="HKIndoorWorkout" value="0"/></Workout>';
  const r = parseWorkoutElement(xml);
  assert.equal(r.status, 'run');
  assert.ok(Math.abs(r.workout.distanceM - 4988.97) < 0.1);
  assert.equal(r.workout.durationSec, 1800);
  assert.equal(r.workout.elevationGainM, 45);
  assert.equal(r.workout.indoor, false);
  assert.equal(r.workout.sourceName, 'A & B');
  assert.equal(r.workout.avgHR, null, 'never fabricates heart rate');
  assert.equal(r.workout.cadence, null);
});

test('modern workout uses WorkoutStatistics; route metadata is not mistaken for workout metadata', () => {
  const xml = `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="1800" durationUnit="s" sourceName="Watch" startDate="2026-10-12 18:30:00 +0100" endDate="2026-10-12 19:00:00 +0100">
  <MetadataEntry key="HKIndoorWorkout" value="1"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="5.2" unit="km"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="151.6" unit="count/min"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierStepCount" sum="4920" unit="count"/>
  <WorkoutRoute sourceName="Watch"><MetadataEntry key="HKIndoorWorkout" value="0"/><FileReference path="/workout-routes/r.gpx"/></WorkoutRoute>
  </Workout>`;
  const r = parseWorkoutElement(xml);
  assert.equal(r.workout.distanceM, 5200);
  assert.equal(r.workout.avgHR, 151.6);
  assert.equal(r.workout.cadence, 164);
  assert.equal(r.workout.indoor, true);
  assert.equal(r.routeRef, '/workout-routes/r.gpx');
  assert.equal(r.workout.localDate, '2026-10-12');
});

test('non-running and invalid workouts are classified, not imported', () => {
  assert.equal(parseWorkoutElement('<Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="3"/>').status, 'other');
  assert.equal(parseWorkoutElement('<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="3" startDate="bad"/>').status, 'invalid');
  const noDur = parseWorkoutElement('<Workout workoutActivityType="HKWorkoutActivityTypeRunning" startDate="2024-01-01 07:00:00 +0000" endDate="2024-01-01 07:31:00 +0000"/>');
  assert.equal(noDur.workout.durationSec, 1860);
  assert.equal(noDur.workout.durationKind, 'elapsed');
  assert.equal(noDur.workout.distanceM, null);
});

test('scanner finds workouts regardless of chunk boundaries', () => {
  const xml = readFileSync(new URL('./fixtures/export.xml', import.meta.url), 'utf8');
  const count = (size) => {
    let n = 0; const s = new WorkoutScanner(() => n++);
    for (let i = 0; i < xml.length; i += size) s.push(xml.slice(i, i + size));
    return n;
  };
  const whole = count(xml.length);
  for (const size of [1, 7, 64, 1000, 65536]) assert.equal(count(size), whole, `chunk ${size}`);
  assert.ok(whole > 200);
});

test('XML and ZIP (incl. ZIP64) give identical results', async () => {
  const a = await processFile(fx('export.xml'), false);
  const b = await processFile(fx('export.zip'), true);
  const c = await processFile(fx('export64.zip'), false);
  assert.equal(a.runs.length, 215);
  assert.equal(b.runs.length, 215);
  assert.equal(c.runs.length, 215);
  assert.equal(a.exportDate, '2026-12-10');
  assert.equal(b.stats.routesAttached, 6);
  assert.ok(b.runs.filter((r) => r.route).every((r) => r.route.points.length <= 150 && r.route.n === 400));
  assert.ok(a.stats.otherTypes.Cycling > 50);
  assert.equal(Object.values(a.stats.invalid).reduce((s, v) => s + v, 0), 2);
  assert.deepEqual(a.runs.map((r) => r.id), c.runs.map((r) => r.id));
  const dir = await readZipDirectory(fx('export64.zip'));
  assert.equal(pickExportXml(dir).name, 'apple_health_export/export.xml');
});

test('rejects files that are not Health exports; empty export gives zero runs', async () => {
  await assert.rejects(processFile(fx('not-health.xml'), false), /doesn’t look like an Apple Health export/);
  const e = await processFile(fx('empty-health.xml'), false);
  assert.equal(e.runs.length, 0);
});

test('merge: re-import adds nothing, overlap from second app is skipped, diary is preserved', async () => {
  const a = await processFile(fx('export.xml'), false);
  const first = mergeWorkouts([], a.runs, { now: 1 });
  assert.equal(first.summary.added + first.summary.overlapSkipped, 215);
  assert.equal(first.summary.overlapSkipped, 1, 'second-app duplicate collapsed');
  const stored = first.put.map((w) => (w.localDate === '2026-10-12' ? { ...w, reflection: { enjoyment: 5, updatedAt: 1 } } : w));
  const again = mergeWorkouts(stored, a.runs, { now: 2 });
  assert.equal(again.summary.added, 0);
  assert.equal(again.put.length, 0);
  assert.equal(again.remove.length, 0);
  // Manual entry replaced by the imported version of the same run, keeping the reflection
  const manual = { id: 'm-1', source: 'manual', startMs: Date.parse('2026-10-12T17:30:00Z'), localDate: '2026-10-12', localMinutes: 1110, durationSec: 1200, distanceM: 3000, reflection: { enjoyment: 4, updatedAt: 1 }, flags: [] };
  const m = mergeWorkouts([manual], a.runs.filter((r) => r.localDate === '2026-10-12'), { now: 3 });
  assert.equal(m.summary.replacedManual, 1);
  assert.deepEqual(m.remove, ['m-1']);
  assert.equal(m.put.find((w) => w.source === 'apple-health').reflection.enjoyment, 4);
});

test('attribute parser handles single quotes and entities', () => {
  assert.deepEqual(parseAttrs(`<X a='1' b="&lt;x&gt;" c="&#8217;"/>`), { a: '1', b: '<x>', c: '’' });
});
