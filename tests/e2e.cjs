// End-to-end check in Chromium. Run with the app served at BASE (default http://localhost:8765).
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8765/index.html';
const FX = path.join(__dirname, 'fixtures');
const SHOTS = process.env.SHOTS || null;

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const shot = async (n, full = true) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: full });
  const step = (s) => console.log('✓', s);
  await p.goto(BASE);

  // --- Onboarding is manual-first: no Health step ---
  await p.click('text=Get started');
  await p.fill('[data-name]', 'Sam');
  await p.click('[data-next]');
  assert.equal(await p.$('[data-mode]'), null, 'no Apple Health choice during onboarding');
  await p.click('[data-lr="6to12m"]');
  await p.click('[data-fq="3"]');
  await p.click('[data-ds="5to10"]');
  await p.click('[data-sa="no"]');
  await p.click('[data-br="time"]'); await p.click('[data-br="work"]');
  await p.click('[data-next]');
  await p.click('[data-day="1"]'); await p.click('[data-day="3"]'); await p.click('[data-day="5"]');
  await p.click('[data-next]');
  await p.click('[data-wg="2"]'); await p.click('[data-next]');
  await p.click('[data-goal="fiveK"]'); await p.click('[data-next]');
  await p.click('[data-finish]');
  await p.waitForSelector('[data-total-runs]');
  assert.match(await p.textContent('.data-status'), /Manual logging/);
  step('onboarding finished without an import step');

  // --- Apple Health import from Settings ---
  await p.click('.topbar [data-open-settings]');
  await p.click('[data-p="import"]');
  await p.setInputFiles('[data-importer] input[type=file]', path.join(FX, 'export.zip'));
  await p.waitForSelector('[data-import-summary]', { timeout: 30000 });
  const added = Number(await p.textContent('[data-added]'));
  assert.equal(added, 214, 'imported runs (215 minus one cross-app duplicate)');
  await shot('e2e-import-summary');
  step(`import from Settings: ${added} runs`);
  await p.click('text=Review your comeback');
  await p.click('[data-use-suggested]');
  await p.click('[data-save]');
  await p.waitForFunction(() => window.runback.d.comebackStartDn === window.runback.d.analysis.suggestedStartDn);
  const startStr = await p.evaluate(() => new Date(window.runback.d.comebackStartDn * 86400000).toISOString().slice(0, 10));
  assert.equal(startStr, '2026-10-12');
  step('detected comeback start adopted: 2026-10-12');
  await p.click('[data-tab="today"]');
  await p.waitForSelector('[data-total-runs]');

  // --- Consistency: Today numbers equal records ---
  const check = await p.evaluate(() => {
    const d = window.runback.d;
    const fromRecords = d.runs.filter((r) => r.dn >= d.comebackStartDn);
    return { shown: document.querySelector('[data-total-runs]').textContent, expected: fromRecords.length, dist: fromRecords.reduce((s, r) => s + (r.distanceM || 0), 0), totalDist: d.totals.distanceM, state: d.analysis.state, noDist: d.totals.runsWithoutDistance };
  });
  assert.equal(Number(check.shown), check.expected);
  assert.equal(check.dist, check.totalDist);
  assert.equal(check.noDist, 1, 'treadmill-app run without distance is counted but not given a distance');
  await shot('e2e-today');
  step(`today totals consistent (${check.expected} runs, ${(check.dist / 1000).toFixed(1)} km)`);

  // --- Re-import the same export (XML this time): nothing duplicated ---
  await p.click('.topbar [data-open-settings]');
  await p.click('[data-p="import"]');
  await p.setInputFiles('[data-importer] input[type=file]', path.join(FX, 'export.xml'));
  await p.waitForSelector('[data-import-summary]');
  assert.equal(Number(await p.textContent('[data-added]')), 0);
  const count = await p.evaluate(() => window.runback.state.workouts.length);
  assert.equal(count, 214);
  step('re-import added 0 runs, still 214 stored');

  // --- Bad file is handled gracefully ---
  await p.click('.back-btn'); await p.click('[data-p="import"]');
  await p.setInputFiles('[data-importer] input[type=file]', path.join(FX, 'not-health.xml'));
  await p.waitForSelector('[role=alert]');
  assert.match(await p.textContent('[role=alert]'), /doesn’t look like an Apple Health export/);
  step('non-Health file rejected with a clear message');

  // --- Log a manual run with a reflection ---
  await p.click('[data-tab="today"]');
  await p.click('[data-log]');
  await p.evaluate((v) => document.querySelector('[data-wheel="dur"]').wheel.set(v, false), { h: 0, m: 31, s: 10 });
  await p.fill('#ldi', '5.02');
  await p.click('form details summary');
  await p.click('[data-scale="enjoyment"] [data-v="5"]');
  await p.click('[data-scale="before"] [data-v="2"]');
  await p.click('[data-scale="after"] [data-v="4"]');
  await p.click('form [type=submit]');
  await p.waitForTimeout(900);
  const afterLog = await p.evaluate(() => { const d = window.runback.d; return { runs: d.totals.runs, ach: d.achievements.filter((a) => a.earned).map((a) => a.id), goal: d.goal }; });
  assert.equal(afterLog.runs, check.expected + 1);
  assert.ok(afterLog.ach.includes('high-five'));
  assert.ok(afterLog.goal.achievedDn != null, '5K goal achieved by a 5.02 km run');
  await shot('e2e-celebrate', false);
  step(`manual run logged; achievements: ${afterLog.ach.join(', ')}`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);

  // --- Validation of bad manual input ---
  await p.click('[data-log]');
  await p.evaluate((v) => document.querySelector('[data-wheel="dur"]').wheel.set(v, false), { h: 0, m: 3, s: 0 }); await p.fill('#ldi', '10');
  await p.click('form [type=submit]');
  assert.match(await p.textContent('[data-err]'), /don’t look right/);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  step('implausible manual entry refused');

  // --- Planner: accept a suggestion ---
  await p.click('[data-planner]');
  await p.waitForSelector('[data-accept]');
  await shot('e2e-planner');
  await p.click('[data-accept] >> nth=0');
  await p.waitForTimeout(300);
  const planned = await p.evaluate(() => window.runback.d.plans.filter((x) => x.status === 'planned').length);
  assert.equal(planned, 1);
  step('planner suggestion accepted');

  // --- Each tab renders without errors ---
  for (const t of ['journey', 'progress', 'insights']) { await p.click(`[data-tab="${t}"]`); await p.waitForTimeout(300); await shot(`e2e-${t}`); }
  step('all tabs render');

  // --- Backup, delete all, restore ---
  await p.click('.topbar [data-open-settings]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-backup]')]);
  const backupPath = await dl.path();
  await p.click('[data-wipe]'); await p.click('[data-yes]');
  await p.waitForSelector('.welcome');
  assert.equal(await p.evaluate(() => window.runback.state.workouts.length), 0);
  step('delete all data returns to onboarding');
  await p.setInputFiles('[data-restore-file]', backupPath);
  await p.waitForSelector('[data-total-runs]');
  assert.equal(await p.evaluate(() => window.runback.state.workouts.length), 215);
  step('backup restored (215 runs)');

  // --- Fresh manual onboarding with no data ---
  await p.evaluate(() => window.runback.wipeEverything());
  await p.waitForSelector('.welcome');
  await p.click('text=Get started');
  await p.fill('[data-name]', 'Jo'); await p.click('[data-next]');
  await p.click('[data-lr="1to2y"]'); await p.waitForTimeout(250);
  await p.click('[data-fq="3"]'); await p.waitForTimeout(250);
  await p.click('[data-ds="5to10"]'); await p.waitForTimeout(250);
  await p.click('[data-sa="no"]'); await p.waitForTimeout(250);
  await p.click('[data-next]');
  await p.click('[data-day="2"]'); await p.click('[data-next]');
  await p.click('[data-next]'); await p.click('[data-next]');
  await p.click('[data-finish]');
  await p.waitForSelector('[data-total-runs]');
  assert.equal(await p.textContent('[data-total-runs]'), '0');
  assert.match(await p.textContent('.quote'), /starts with one run/);
  await shot('e2e-empty-today');
  await p.click('[data-tab="progress"]'); await p.waitForTimeout(200);
  assert.match(await p.textContent('#view'), /appears after two full weeks/);
  await shot('e2e-empty-progress');
  await p.click('[data-tab="insights"]'); await p.waitForTimeout(200);
  assert.match(await p.textContent('#view'), /Insights are on their way/);
  step('empty dataset: honest empty states, no score');

  assert.deepEqual(errs, [], 'no console errors');
  step('no console errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
