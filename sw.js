// Offline support: cache the app shell. Data lives in IndexedDB and is never sent anywhere.
const CACHE = 'runback-v8';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './icons/icon.svg', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
  './js/app.js', './js/music.js',
  './js/core/dates.js', './js/core/units.js', './js/core/model.js', './js/core/storage.js',
  './js/import/healthParser.js', './js/import/zip.js', './js/import/exportReader.js', './js/import/importWorker.js', './js/import/importer.js', './js/import/merge.js', './js/import/healthSync.js', './js/native/health.js',
  './js/engine/stats.js', './js/engine/comeback.js', './js/engine/thenNow.js', './js/engine/goals.js', './js/engine/momentum.js', './js/engine/planner.js', './js/engine/motivation.js', './js/engine/achievements.js', './js/engine/insights.js', './js/engine/derive.js', './js/engine/checkin.js',
  './js/demo/demoData.js',
  './js/ui/dom.js', './js/ui/sheets.js', './js/ui/charts.js', './js/ui/onboarding.js', './js/ui/today.js', './js/ui/journey.js', './js/ui/progress.js', './js/ui/insightsView.js', './js/ui/settings.js', './js/ui/plannerView.js', './js/ui/runs.js', './js/ui/importView.js', './js/ui/achievementsView.js', './js/ui/wheel.js',
];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// Network first (so updates arrive), falling back to the cache when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
