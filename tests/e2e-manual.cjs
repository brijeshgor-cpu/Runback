// Manual logging: quick durations, one-tap "Same as last run", and the "Did you run?" check-in.
const { chromium } = require('playwright');
const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8765/index.html';
const SHOTS = process.env.SHOTS;

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const step = (s) => console.log('✓', s);
  const count = () => p.evaluate(() => window.runback.state.workouts.length);
  await p.goto(BASE);

  await p.click('text=Get started');
  await p.fill('[data-name]', 'Pat'); await p.click('[data-next]');
  await p.click('[data-lr="1to2y"]'); await p.waitForTimeout(250);
  await p.click('[data-fq="2"]'); await p.waitForTimeout(250);
  await p.click('[data-ds="3to5"]'); await p.waitForTimeout(250);
  await p.click('[data-sa="no"]'); await p.waitForTimeout(250);
  await p.click('[data-next]');
  for (let i = 0; i < 7; i++) await p.click(`[data-day="${i}"]`);
  await p.click('[data-next]'); await p.click('[data-next]'); await p.click('[data-next]');
  await p.click('[data-finish]');
  await p.waitForSelector('[data-total-runs]');
  assert.equal(await p.$('[data-checkin]'), null, 'never asks about days before joining');
  step('manual onboarding; no check-in on day one');

  // Quick duration chip, distance optional
  await p.click('[data-log]');
  assert.equal(await p.$('[data-same]'), null, 'no "same as last" before any run');
  await p.click('[data-mins="30"]');
  assert.deepEqual(await p.evaluate(() => document.querySelector('[data-wheel="dur"]').wheel.get()), { h: 0, m: 30, s: 0 });
  await p.fill('#ldi', '4');
  await p.click('button[type=submit]');
  await p.waitForFunction(() => window.runback.state.workouts.length === 1);
  step('logged with the 30 min chip');
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // One-tap repeat
  await p.click('[data-log]');
  assert.match(await p.textContent('[data-same]'), /30 min · 4\.0 km/);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/log-sheet.png` });
  await p.click('[data-same]');
  await p.waitForFunction(() => window.runback.state.workouts.length === 2);
  const two = await p.evaluate(() => window.runback.state.workouts.map((w) => [w.durationSec, w.distanceM, w.source]));
  assert.deepEqual(two[1], [1800, 4000, 'manual']);
  step('"Same as last run" logged in one tap');
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // Pretend the runner joined 4 days ago: the check-in asks about recent usual days with nothing logged.
  await p.evaluate(async () => { await window.runback.updateProfile({ onboardedAt: Date.now() - 4 * 86400000 }); });
  await p.waitForSelector('[data-checkin]');
  assert.match(await p.textContent('[data-checkin]'), /Did you run yesterday\?/);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/checkin.png` });
  await p.click('[data-ci-same]');
  await p.waitForFunction(() => window.runback.state.workouts.length === 3);
  const y = await p.evaluate(() => { const d = window.runback.d; return d.runs.some((r) => r.dn === d.todayDn - 1); });
  assert.ok(y, 'run logged on yesterday');
  step('check-in "Yes · same as last" logs yesterday');

  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.waitForSelector('[data-checkin]');
  assert.match(await p.textContent('[data-checkin]'), /Did you run on \w+day\?/);
  await p.click('[data-ci-no]');
  await p.waitForFunction(() => Object.values(window.runback.kv.checkins || {}).includes('no'));
  step('"No, I didn’t" recorded; asks about the day before next');

  await p.waitForSelector('[data-checkin]');
  await p.click('[data-ci-log]');
  const want = await p.evaluate(() => { const d = window.runback.d; return new Date((d.todayDn - 3) * 86400000).toISOString().slice(0, 10); });
  assert.equal(await p.inputValue('#ld'), want, 'log sheet opens on the asked day');
  await p.click('[data-mins="20"]');
  await p.click('button[type=submit]');
  await p.waitForFunction(() => window.runback.state.workouts.length === 4);
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  assert.equal(await p.$('[data-checkin]'), null, 'check-in gone once recent days are answered');
  step('"Yes, log it" opens the sheet on that day; check-in clears');

  // Duration wheel: real interactions — scroll the minutes column, tap an hour, arrow-key the seconds.
  const durGet = () => p.evaluate(() => document.querySelector('[data-wheel="dur"]').wheel.get());
  await p.click('[data-log]');
  await p.waitForTimeout(400);
  { const g = await durGet(); assert.deepEqual(g, { h: 0, m: 30, s: 0 }, 'new runs start at 30 min: ' + JSON.stringify(g) + JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('[data-wheel="dur"] .wheel-col')].map((c) => [c.scrollTop, c.clientHeight, c.scrollHeight])))); }
  const minCol = p.locator('[data-wheel="dur"] .wheel-col[data-key="m"]');
  await minCol.evaluate((c) => { c.scrollTop = 5 * 34; });
  await p.waitForFunction(() => document.querySelector('[data-wheel="dur"]').wheel.get().m === 5);
  await p.locator('[data-wheel="dur"] .wheel-col[data-key="h"] .wheel-item[data-v="1"]').click();
  await p.waitForFunction(() => document.querySelector('[data-wheel="dur"]').wheel.get().h === 1);
  const secCol = p.locator('[data-wheel="dur"] .wheel-col[data-key="s"]');
  await secCol.focus();
  for (let i = 0; i < 30; i++) await p.keyboard.press('ArrowDown');
  assert.equal(await secCol.getAttribute('aria-valuenow'), '30');
  await p.waitForTimeout(400);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/wheel.png` });
  await p.click('button[type=submit]');
  await p.waitForFunction(() => window.runback.state.workouts.some((w) => w.durationSec === 3930));
  step('duration wheel: scroll, tap and arrow keys set 1:05:30');
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // A zero duration is refused
  await p.click('[data-log]'); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-wheel="dur"]').wheel.set({ h: 0, m: 0, s: 0 }, false));
  await p.click('button[type=submit]');
  assert.match(await p.textContent('[data-err]'), /at least 1 minute/);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  step('zero duration refused');

  // km / miles in the log sheet: converts what's typed, saves correctly, and becomes the preference
  await p.click('[data-log]'); await p.waitForTimeout(300);
  await p.fill('#ldi', '5');
  await p.click('[data-unit="mi"]');
  assert.equal(await p.inputValue('#ldi'), '3.11');
  assert.equal(await p.textContent('[data-unit-suffix]'), 'mi');
  await p.fill('#ldi', '3');
  await p.click('button[type=submit]');
  await p.waitForFunction(() => window.runback.state.workouts.some((w) => Math.abs(w.distanceM - 4828.032) < 0.01));
  assert.equal(await p.evaluate(() => window.runback.units), 'mi');
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('[data-log]'); await p.waitForTimeout(300);
  assert.equal(await p.getAttribute('[data-unit="mi"]', 'aria-pressed'), 'true');
  await p.click('[data-unit="km"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  step('km / miles switch: converts, saves 3 mi correctly, remembered app-wide');

  // Fixing mistakes: Undo straight after saving, and Edit / Delete on Today's "Run done" card
  const n0 = await count();
  await p.click('[data-log]'); await p.waitForTimeout(400);
  await p.click('button[type=submit]');
  await p.waitForFunction((n) => window.runback.state.workouts.length === n + 1, n0);
  await p.waitForSelector('.toast.show .toast-action');
  await p.click('.toast-action');
  await p.waitForFunction((n) => window.runback.state.workouts.length === n, n0);
  step('Undo on "Run saved" removes the run');
  await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  await p.waitForSelector('[data-focus="done"] [data-run-edit]');
  await p.click('[data-run-edit]');
  await p.waitForSelector('.sheet [data-wheel="dur"]');
  assert.match(await p.textContent('.sheet'), /Edit run/);
  await p.evaluate(() => document.querySelector('[data-wheel="dur"]').wheel.set({ h: 0, m: 22, s: 0 }, false));
  await p.click('button[type=submit]');
  await p.waitForFunction(() => window.runback.state.workouts.some((w) => w.durationSec === 1320));
  assert.equal(await count(), n0, 'editing does not add a run');
  step('Edit from Today changes the run in place');
  await p.waitForTimeout(500);

  const todays = await p.evaluate(() => window.runback.d.runs.filter((r) => r.dn === window.runback.d.todayDn).length);
  await p.click('[data-run-del]');
  await p.click('[data-yes]');
  await p.waitForFunction((n) => window.runback.state.workouts.length === n - 1, n0);
  step(`Delete from Today removes it (${todays} → ${todays - 1} runs today)`);
  await p.waitForTimeout(400);

  // Apple Health import is still available, in Settings
  await p.click('.topbar [data-open-settings]');
  await p.click('[data-p="import"]');
  await p.waitForSelector('[data-importer] input[type=file]', { state: 'attached' });
  step('Apple Health import available in Settings');

  assert.deepEqual(errs, []);
  step('no console errors');
  await b.close();
})().catch((e) => { console.error('✗', e); process.exit(1); });
