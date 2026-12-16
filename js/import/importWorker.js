// Web Worker: reads an Apple Health export (ZIP or XML) off the main thread.
// Only running workouts leave this worker; everything else in the export is discarded.
import { processFile } from './exportReader.js';

let lastPost = 0;
function progress(phase, fraction, extra = {}) {
  const now = Date.now();
  if (now - lastPost < 150 && fraction < 1) return;
  lastPost = now;
  postMessage({ type: 'progress', phase, fraction: Math.max(0, Math.min(1, fraction)), ...extra });
}

self.onmessage = async (e) => {
  const { file, includeRoutes } = e.data;
  try {
    const result = await processFile(file, includeRoutes, progress);
    postMessage({ type: 'done', ...result });
  } catch (err) {
    const msg = String(err?.message || err);
    postMessage({ type: 'error', message: msg === 'UNSUPPORTED_DECOMPRESSION'
      ? 'This browser cannot unzip the export. Unzip it on your device and choose the export.xml file inside instead.'
      : msg });
  }
};
