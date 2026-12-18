// Simulated iOS app: a fake Capacitor bridge stands in for the native HealthKit plugin, so the
// native-only screens (Connect Apple Health, sync status, incremental sync, deletions) can be tested in Chromium.
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8765/index.html';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => {
    const mk = (date, hh, mins, km) => {
      const startMs = Date.parse(`${date}T${hh}:00:00`); const dur = mins * 60;
      return { id: `hk-${startMs}-${dur}`, externalId: `U-${date}`, source: 'apple-health', sourceName: 'Apple Watch', startMs, tzOffsetMin: -new Date(startMs).getTimezoneOffset(), localDate: date, localMinutes: Number(hh) * 60,
        durationSec: dur, durationKind: 'moving', distanceM: km * 1000, avgHR: 152, cadence: 164, cadenceKind: 'derived-steps', elevationGainM: 20, indoor: false, route: null };
    };
    const day = (s, add) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + add); return d.toISOString().slice(0, 10); };
    const all = [];
    for (let i = 0; i < 60; i += 2) all.push(mk(day('2026-03-02', i), '07', 30, 5)); // regular spring running
    for (let i = 0; i < 10; i += 3) all.push(mk(day('2026-11-25', i), '07', 25, 3.5)); // back since late November
    const state = window.__hk = { calls: [], pending: [], deleted: [] };
    window.Capacitor = {
      isNativePlatform: () => true,
      isPluginAvailable: (n) => n === 'RunbackHealth',
      nativePromise: async (plugin, method, opts) => {
        state.calls.push([method, opts]);
        if (method === 'isAvailable') return { available: true };
        if (method === 'requestAuthorization') return { requested: true };
        if (method === 'fetchRuns') {
          if (!opts.anchor) return { runs: all, deleted: [], anchor: 'A1' };
          const r = { runs: state.pending, deleted: state.deleted, anchor: `A${state.calls.length}` }; state.pending = []; state.deleted = []; return r;
        }
        throw new Error('unknown method');
      },
      __mk: mk,
    };
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const step = (s) => console.log('✓', s);
  await p.goto(BASE);

  await p.click('text=Get started');
  await p.fill('[data-name]', 'Sam');
  await p.click('[data-next]');
  assert.equal(await p.$('[data-mode]'), null, 'no Health step in onboarding');
  await p.click('[data-lr="6to12m"]'); await p.waitForTimeout(250);
  await p.click('[data-fq="3"]'); await p.waitForTimeout(250);
  await p.click('[data-ds="5to10"]'); await p.waitForTimeout(250);
  await p.click('[data-sa="no"]'); await p.waitForTimeout(250);
  await p.click('[data-br="time"]'); await p.click('[data-next]');
  await p.click('[data-day="1"]'); await p.click('[data-next]');
  await p.click('[data-wg="2"]'); await p.click('[data-next]');
  await p.click('[data-goal="consistency"]'); await p.click('[data-next]');
  await p.click('[data-finish]');
  await p.waitForSelector('[data-total-runs]');
  assert.match(await p.textContent('.data-status'), /Manual logging/);
  assert.deepEqual(await p.evaluate(() => window.__hk.calls), [], 'nothing read from Health until the user connects');
  step('onboarding is manual; Health untouched');

  await p.click('.topbar [data-open-settings]');
  assert.match(await p.textContent('[data-p="import"]'), /Not connected/);
  await p.click('[data-p="import"]');
  await p.waitForSelector('[data-health] [data-connect]');
  assert.equal(await p.$('[data-importer]'), null, 'no file importer in the app');
  await p.click('[data-connect]');
  await p.waitForSelector('[data-health] [data-sync]');
  const calls = await p.evaluate(() => window.__hk.calls.map((c) => c[0]));
  assert.deepEqual(calls, ['requestAuthorization', 'fetchRuns']);
  assert.match(await p.textContent('[data-health]'), /34 new runs/);
  step('connect from Settings: permission requested, 34 runs read');
  await p.click('[data-tab="today"]');
  await p.waitForSelector('[data-total-runs]');
  assert.match(await p.textContent('.data-status'), /Apple Health · synced just now/);
  assert.equal(await p.$('[data-checkin]'), null, 'no check-in while Health sync is on');
  step('today shows sync status; no manual check-in');
  const before = Number(await p.textContent('[data-total-runs]'));

  // A run recorded on the watch appears after the app comes back to the foreground.
  await p.evaluate(() => {
    const t = new Date(); const ds = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    window.__hk.pending.push(window.Capacitor.__mk(ds, '06', 28, 4.1));
    window.runback.state.kv.healthSync.lastAt -= 120000; // past the 60 s throttle
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p.waitForFunction((n) => document.querySelector('[data-total-runs]')?.textContent === String(n + 1), before);
  const lastCall = await p.evaluate(() => window.__hk.calls.at(-1));
  assert.deepEqual(lastCall, ['fetchRuns', { anchor: 'A1' }]);
  step('return to app: incremental sync with anchor, new run shown');
  await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('.sheet [data-close], .sheet-close')?.click());
  await p.keyboard.press('Escape');

  // Deleted in Health -> removed here; Sync now from Settings.
  await p.evaluate(() => { window.__hk.deleted.push('U-2026-11-25'); });
  await p.click('.topbar [data-open-settings]');
  assert.match(await p.textContent('[data-p="import"]'), /Connected · synced/);
  await p.click('[data-p="import"]');
  await p.click('[data-health] [data-sync]');
  await p.waitForFunction(() => /removed \(deleted in Health\)/.test(document.querySelector('[data-health]').textContent));
  assert.equal(await p.evaluate(() => window.runback.state.workouts.length), 34);
  step('sync now: run deleted in Health is removed');

  assert.deepEqual(errs, []);
  step('no console errors');
  await b.close();
})().catch((e) => { console.error('✗', e); process.exit(1); });
