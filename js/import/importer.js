// Main-thread orchestration of an Apple Health import: runs the worker, reports progress,
// merges, and persists. The original export file is never stored.
import { mergeWorkouts } from './merge.js';

export function parseHealthExport(file, { includeRoutes = false, onProgress } = {}) {
  let worker;
  const promise = new Promise((resolve, reject) => {
    worker = new Worker(new URL('./importWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m);
      else if (m.type === 'done') { worker.terminate(); resolve(m); }
      else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'The importer stopped unexpectedly.')); };
    worker.postMessage({ file, includeRoutes });
  });
  promise.cancel = () => worker?.terminate();
  return promise;
}

export async function importHealthFile(store, file, opts) {
  const parsed = await parseHealthExport(file, opts);
  const existing = await store.getAllWorkouts();
  const { put, remove, summary } = mergeWorkouts(existing, parsed.runs);
  await store.applyWorkoutChanges(put, remove);
  const invalidFromParse = parsed.stats.invalid;
  for (const [k, v] of Object.entries(invalidFromParse)) summary.invalid[k] = (summary.invalid[k] || 0) + v;
  const record = {
    at: Date.now(), fileName: file.name, fileKind: parsed.fileKind, exportDate: parsed.exportDate,
    workoutsSeen: parsed.stats.workoutsSeen, otherTypes: parsed.stats.otherTypes, runsFound: parsed.stats.runsFound,
    routesAttached: parsed.stats.routesAttached, ...summary,
  };
  const log = (await store.getKV('imports')) || [];
  log.push(record);
  await store.setKV('imports', log.slice(-20));
  return record;
}
