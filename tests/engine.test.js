import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayNum, dateStr, weekday, weekIndex, weekStartDn, DAY_MS } from '../js/core/dates.js';
import { normaliseWorkout, enrich } from '../js/core/model.js';
import { analyseHistory } from '../js/engine/comeback.js';
import { compareThenNow } from '../js/engine/thenNow.js';
import { momentumScore } from '../js/engine/momentum.js';
import { suggestRuns, freeWindows, DEFAULT_AVAILABILITY } from '../js/engine/planner.js';
import { goalProgress } from '../js/engine/goals.js';
import { computeAchievements } from '../js/engine/achievements.js';
import { motivationMessages } from '../js/engine/motivation.js';
import { derive } from '../js/engine/derive.js';
import { buildDemo } from '../js/demo/demoData.js';
import { parseDurationInput, fmtPace } from '../js/core/units.js';

const T = dayNum('2026-12-16'); // a Wednesday
let seq = 0;
function run(dn, km = 5, paceSec = 330, extra = {}) {
  const r = normaliseWorkout({ id: `t${seq++}`, source: 'manual', startMs: dn * DAY_MS + 8 * 3600e3, localDate: dateStr(dn), localMinutes: 480, durationSec: km ? km * paceSec : 1800, distanceM: km ? km * 1000 : null, ...extra });
  assert.ok(r.ok, JSON.stringify(r.errors));
  return enrich(r.workout);
}

test('calendar helpers', () => {
  assert.equal(weekday(T), 2);
  assert.equal(weekday(dayNum('2026-12-14')), 0);
  assert.equal(weekStartDn(weekIndex(T)), dayNum('2026-12-14'));
  assert.equal(parseDurationInput('25:30'), 1530);
  assert.equal(parseDurationInput('1:02:03'), 3723);
  assert.equal(parseDurationInput('30'), 1800);
  assert.equal(parseDurationInput('5:75'), null);
  assert.equal(fmtPace(300, 'km'), '5:00 /km');
  assert.equal(fmtPace(300, 'mi'), '8:03 /mi');
});

test('validation removes implausible values instead of inventing others', () => {
  const r = normaliseWorkout({ id: 'x', startMs: 0, localDate: '2026-01-01', durationSec: 600, distanceM: 20000, avgHR: 400 });
  assert.equal(r.workout.distanceM, null);
  assert.equal(r.workout.avgHR, null);
  assert.ok(r.workout.flags.includes('distance_implausible'));
  assert.equal(normaliseWorkout({ id: 'y', startMs: 0, localDate: '2026-02-30', durationSec: 600 }).ok, false);
});

function history() {
  const runs = [];
  for (let dn = T - 700; dn <= T - 300; dn++) if ([1, 3, 6].includes(weekday(dn))) runs.push(run(dn, 5.5, 320, { avgHR: 148 }));
  for (let dn = T - 41; dn <= T; dn++) if ([1, 5].includes(weekday(dn))) runs.push(run(dn, 4.8, 370, { avgHR: 158 }));
  return runs;
}

test('comeback detection: returning after a break', () => {
  const runs = history();
  const a = analyseHistory(runs, { todayDn: T, breakDays: 28 });
  assert.equal(a.state, 'returning');
  assert.equal(a.firstRunBackDn, runs.find((r) => r.dn >= T - 41).dn);
  assert.ok(a.breakLengthDays > 250);
  assert.ok(a.lastRegular.consistent);
  assert.ok(Math.abs(a.lastRegular.perWeek - 3) < 0.15);
  assert.equal(a.lastRegular.medianDistM, 5500);
});

test('comeback detection: on a break, threshold is configurable, missing data is respected', () => {
  const runs = history().filter((r) => r.dn < T - 300);
  const a = analyseHistory(runs, { todayDn: T, breakDays: 28 });
  assert.equal(a.state, 'on-break');
  assert.equal(a.suggestedStartDn, T);
  // Export that ends right after the last run => not treated as a break; data flagged stale
  const b = analyseHistory(runs, { todayDn: T, breakDays: 28, dataEndDn: runs.at(-1).dn + 2 });
  assert.notEqual(b.state, 'on-break');
  assert.equal(b.dataStale, true);
  // Gaps shorter than the threshold don't split periods
  const g = [run(T - 60), run(T - 40), run(T - 20), run(T - 1)];
  assert.equal(analyseHistory(g, { todayDn: T, breakDays: 28 }).segments.length, 1);
  assert.equal(analyseHistory(g, { todayDn: T, breakDays: 14 }).segments.length, 4);
  assert.equal(analyseHistory([], { todayDn: T }).state, 'no-data');
});

test('then vs now uses comparable runs and refuses thin comparisons', () => {
  const runs = history();
  const base = runs.filter((r) => r.dn < T - 100), cur = runs.filter((r) => r.dn >= T - 41);
  const c = compareThenNow({ baselineRuns: base, baselineStartDn: base[0].dn, baselineEndDn: base.at(-1).dn, currentRuns: cur, currentStartDn: cur[0].dn, todayDn: T });
  assert.equal(c.pace.band.key, '5k');
  assert.equal(c.pace.then, 320);
  assert.equal(c.pace.now, 370);
  assert.ok(Math.abs(c.frequency.then - 3) < 0.15);
  assert.ok(c.frequency.now > 1.5 && c.frequency.now <= 2.2);
  assert.equal(c.fiveK.then, null, '5.5 km runs are not presented as 5K times');
  assert.equal(c.hr.comparable, false, 'paces differ by >4% so HR is not compared as like-for-like');
  // Too little data -> no pace comparison, a note instead
  const thin = compareThenNow({ baselineRuns: base, baselineStartDn: base[0].dn, baselineEndDn: base.at(-1).dn, currentRuns: cur.slice(0, 2), currentStartDn: T - 5, todayDn: T });
  assert.equal(thin.pace, null);
  assert.equal(thin.frequency.now, null);
  assert.ok(thin.notes.length >= 2);
  // Treadmill runs are compared separately from outdoor ones
  const tm = compareThenNow({ baselineRuns: base, baselineStartDn: base[0].dn, baselineEndDn: base.at(-1).dn, currentRuns: cur.map((r) => ({ ...r, indoor: true })), currentStartDn: cur[0].dn, todayDn: T });
  assert.equal(tm.pace, null);
});

test('momentum: not shown early, capped, paused weeks excluded', () => {
  const start = T - 30;
  const early = momentumScore({ runs: [run(T - 3)], todayDn: T, startDn: T - 10, weeklyGoal: 2 });
  assert.equal(early.score, null);
  // Exactly meeting goal on preferred days every week => 100
  const runs = [];
  for (let dn = start; dn <= T; dn++) if ([1, 5].includes(weekday(dn))) runs.push(run(dn));
  const m = momentumScore({ runs, todayDn: T, startDn: start, weeklyGoal: 2, preferredDays: [1, 5] });
  assert.equal(m.score, 100);
  // Running every day doesn't score more than the routine
  const lots = []; for (let dn = start; dn <= T; dn++) lots.push(run(dn));
  assert.ok(momentumScore({ runs: lots, todayDn: T, startDn: start, weeklyGoal: 2, preferredDays: [1, 5] }).score <= 100);
  // A paused week without runs doesn't lower the score
  const wPause = weekIndex(T) - 2;
  const withGap = runs.filter((r) => weekIndex(r.dn) !== wPause);
  const unpaused = momentumScore({ runs: withGap, todayDn: T, startDn: start, weeklyGoal: 2, preferredDays: [1, 5] });
  const paused = momentumScore({ runs: withGap, todayDn: T, startDn: start, weeklyGoal: 2, preferredDays: [1, 5], pausedWeeks: [wPause] });
  assert.ok(unpaused.score < 100);
  assert.equal(paused.score, 100);
  // Components add up to the score
  const sum = unpaused.components.reduce((s, c) => s + c.points, 0);
  assert.ok(Math.abs(sum - unpaused.score) <= 1);
});

test('planner finds windows around work and commitments', () => {
  const av = { ...DEFAULT_AVAILABILITY, commitments: [{ days: [2], start: '18:00', end: '19:30', label: 'Choir' }] };
  const wins = freeWindows(av, T); // Wednesday, home day (office Mon/Tue/Thu)
  assert.equal(wins.length, 2);
  // Work 09:00-17:30 (home) +15 buffer => free until 08:45 and from 17:45; choir 18:00-19:30 => 17:45-17:45 is too short
  assert.equal(wins[0].e, 8 * 60 + 45);
  assert.ok(wins.every((w) => w.s >= 390 && w.e <= 1260));
  const res = suggestRuns({ av, todayDn: T, nowMinutes: 7 * 60, weeklyGoal: 3, preferredDays: [2, 4, 6] });
  assert.equal(res.suggestions.length, 3);
  for (const s of res.suggestions) {
    const free = freeWindows(av, s.dn, { nowMinutes: s.dn === T ? 7 * 60 : null });
    assert.ok(free.some((w) => s.start >= w.s && s.end <= w.e), 'suggestion inside a free window');
  }
  const days = res.suggestions.map((s) => s.dn);
  assert.ok(days.every((d, i) => i === 0 || d - days[i - 1] >= 1));
});

test('goals and achievements agree with records', () => {
  const start = T - 63;
  const runs = [];
  for (let dn = start; dn <= T; dn++) if ([0, 3].includes(weekday(dn))) runs.push(run(dn, dn > T - 20 ? 5.0 : 3.5));
  const g = goalProgress({ type: 'consistency', perWeek: 2, weeks: 8 }, runs);
  assert.equal(g.value, 8);
  assert.ok(g.achievedDn != null);
  const ach = computeAchievements({ runs, weeklyGoal: 2, goalAchievedDn: g.achievedDn });
  const by = Object.fromEntries(ach.map((a) => [a.id, a]));
  assert.equal(by['first-step'].dn, runs[0].dn);
  assert.equal(by['momentum'].dn, runs[9].dn);
  assert.equal(by['high-five'].dn, runs.find((r) => r.distanceM >= 5000).dn);
  assert.equal(by['runner-again'].earned, true);
  assert.equal(by['making-time'].earned, false);
  const five = goalProgress({ type: 'fiveK' }, runs.slice(0, 3));
  assert.equal(five.achievedDn, null);
});

test('motivation messages are positive and data-backed', () => {
  assert.match(motivationMessages({ runs: [], todayDn: T })[0].text, /starts with one run/);
  const runs = [run(T - 8, 3), run(T - 5, 3.2), run(T - 1, 4)];
  const msgs = motivationMessages({ runs, todayDn: T, weeklyGoal: 2 });
  const text = msgs.map((m) => m.text).join(' ');
  assert.match(text, /three runs since returning/);
  assert.match(text, /longest run since restarting/);
  assert.doesNotMatch(text, /fail|missed|behind|should have|only/i);
});

test('demo dataset: every derived figure is consistent with the records', () => {
  const demo = buildDemo(T);
  const d = derive({ workouts: demo.workouts, kv: demo.kv }, { todayDn: T, nowMinutes: 600 });
  assert.equal(d.analysis.state, 'returning');
  assert.equal(d.comebackStartDn, demo.kv.journeys[0].startDn);
  assert.equal(d.totals.runs, d.comebackRuns.length);
  assert.equal(d.totals.distanceM, d.comebackRuns.reduce((s, r) => s + r.distanceM, 0));
  assert.ok(d.baselineRuns.length > 100);
  assert.ok(d.thenNow.pace);
  assert.ok(d.momentum.score != null && d.momentum.score <= 100);
  const ach = Object.fromEntries(d.achievements.map((a) => [a.id, a]));
  assert.equal(ach['first-step'].dn, d.comebackRuns[0].dn);
  assert.equal(ach['making-time'].earned, true);
  assert.ok(d.insights.length >= 4);
  assert.equal(d.weekOfComeback, 8);
});

test('empty dataset derives without errors', () => {
  const d = derive({ workouts: [], kv: { profile: { weeklyGoal: 2 } } }, { todayDn: T });
  assert.equal(d.totals.runs, 0);
  assert.equal(d.momentum.score, null);
  assert.equal(d.thenNow.pace, null);
  assert.equal(d.insights.length, 0);
  assert.ok(d.achievements.every((a) => !a.earned));
});
