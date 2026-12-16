// Reads an Apple Health export (ZIP or XML) as a stream. Shared by the worker and the tests.
import { isZip, readZipDirectory, pickExportXml, entryStream, readEntryText } from './zip.js';
import { WorkoutScanner, parseWorkoutElement, parseGpxPoints } from './healthParser.js';

export async function processFile(file, includeRoutes, progress = () => {}) {
  const stats = { workoutsSeen: 0, otherTypes: {}, invalid: {}, runsFound: 0, routesAttached: 0, routesMissing: 0, oversized: 0 };
  const runs = [];
  const scanner = new WorkoutScanner((xml) => {
    stats.workoutsSeen++;
    let r;
    try { r = parseWorkoutElement(xml); } catch { r = { status: 'invalid', reason: 'Unreadable workout record' }; }
    if (r.status === 'run') { stats.runsFound++; runs.push({ ...r.workout, _routeRef: r.routeRef }); }
    else if (r.status === 'other') { const t = r.type.replace('HKWorkoutActivityType', '') || 'Unknown'; stats.otherTypes[t] = (stats.otherTypes[t] || 0) + 1; }
    else stats.invalid[r.reason] = (stats.invalid[r.reason] || 0) + 1;
  });

  let stream, total, entries = null, zipMode = await isZip(file);
  if (zipMode) {
    progress('Reading archive', 0);
    entries = await readZipDirectory(file);
    const xmlEntry = pickExportXml(entries);
    if (!xmlEntry) throw new Error('No Apple Health export.xml was found in this ZIP file.');
    total = xmlEntry.compSize || 1;
    stream = await entryStream(file, xmlEntry, (n) => progress('Scanning workouts', n / total));
  } else {
    total = file.size || 1;
    let read = 0;
    stream = file.stream().pipeThrough(new TransformStream({ transform(c, ctrl) { read += c.byteLength; progress('Scanning workouts', read / total); ctrl.enqueue(c); } }));
  }

  const reader = stream.pipeThrough(new TextDecoderStream('utf-8')).getReader();
  let checkedHeader = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    scanner.push(value);
    if (!checkedHeader && scanner.headerScanned > 50000) {
      checkedHeader = true;
      if (!scanner.sawHealthData) { await reader.cancel(); throw new Error('This file doesn’t look like an Apple Health export. Choose export.zip or export.xml.'); }
    }
  }
  scanner.end();
  if (!scanner.sawHealthData) throw new Error('This file doesn’t look like an Apple Health export. Choose export.zip or export.xml.');
  stats.oversized = scanner.oversized;

  // Route shapes (opt-in, ZIP only, as GPX files referenced by the workout).
  if (includeRoutes && zipMode) {
    const byName = new Map(entries.map((en) => [en.name.replace(/^[^/]*\//, '/'), en]));
    let k = 0;
    const withRoutes = runs.filter((r) => r._routeRef);
    for (const r of withRoutes) {
      const en = byName.get(r._routeRef) || entries.find((x) => x.name.endsWith(r._routeRef));
      if (en && /\.gpx$/i.test(en.name)) {
        try { r.route = parseGpxPoints(await readEntryText(file, en)); stats.routesAttached++; } catch { stats.routesMissing++; }
      } else stats.routesMissing++;
      progress('Reading routes', ++k / withRoutes.length);
    }
  }
  for (const r of runs) delete r._routeRef;
  progress('Finishing', 1);
  return { runs, stats, exportDate: scanner.exportDate?.localDate || null, fileKind: zipMode ? 'zip' : 'xml' };
}
