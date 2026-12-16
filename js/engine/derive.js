// Builds every figure the interface shows from the stored records in one place,
// so Today, Journey, Progress and Insights always agree with each other and with the data.
import { enrich } from '../core/model.js';
import { dayNum, weekIndex } from '../core/dates.js';
import { sortRuns, runsBetween } from './stats.js';
import { analyseHistory, isConsistent, describePeriod, selfReportedBaseline, COMEBACK_DEFAULTS } from './comeback.js';
import { compareThenNow } from './thenNow.js';
import { goalProgress } from './goals.js';
import { computeAchievements } from './achievements.js';
import { momentumScore } from './momentum.js';
import { motivationMessages } from './motivation.js';
import { buildInsights } from './insights.js';

export function baselineBefore(analysis, startDn, breakDays) {
  const prior = analysis.segments.filter((s) => s.endDn < startDn);
  const cons = prior.filter((s) => isConsistent(s, { ...COMEBACK_DEFAULTS, breakDays }));
  const seg = cons[cons.length - 1] || prior[prior.length - 1];
  return seg ? { ...describePeriod(seg.runs, seg.startDn, seg.endDn), consistent: isConsistent(seg) } : null;
}

export function derive({ workouts, kv }, { todayDn, nowMinutes = 12 * 60 }) {
  const profile = kv.profile || {};
  const units = profile.units || 'km';
  const settings = { breakDays: 28, ...(kv.settings || {}) };
  const weeklyGoal = profile.weeklyGoal || 2;
  const preferredDays = profile.preferredDays || [];
  const pausedWeeks = kv.pausedWeeks || [];
  const runs = sortRuns(workouts.map((w) => enrich({ ...w }))).filter((r) => r.dn <= todayDn + 1);

  // How far the data is known to reach: imports cover up to their export date; manual logs extend it.
  const imports = kv.imports || [];
  const exportDns = imports.filter((i) => i.exportDate).map((i) => dayNum(i.exportDate));
  // Apple Health sync (iOS app) covers everything up to the day it last ran.
  if (kv.healthSync?.lastDate) exportDns.push(dayNum(kv.healthSync.lastDate));
  const manualDns = runs.filter((r) => r.source === 'manual').map((r) => r.dn);
  const hasImport = imports.length > 0 || !!kv.healthSync?.lastDate;
  const dataEndDn = hasImport ? Math.max(...exportDns, ...manualDns, -Infinity) : todayDn;
  const analysis = analyseHistory(runs, { breakDays: settings.breakDays, todayDn, dataEndDn: Number.isFinite(dataEndDn) ? dataEndDn : todayDn });

  const journeys = kv.journeys || [];
  const journey = journeys[journeys.length - 1] || null;
  const comebackStartDn = journeys[0]?.startDn ?? analysis.suggestedStartDn ?? todayDn;
  const journeyStartDn = journey?.startDn ?? comebackStartDn;
  const comebackRuns = runs.filter((r) => r.dn >= comebackStartDn);
  const journeyRuns = runs.filter((r) => r.dn >= journeyStartDn);

  // Historical baseline: user override, else the last regular period before the comeback.
  let baseline = null;
  if (settings.baselineOverride?.startDn != null) {
    const { startDn, endDn } = settings.baselineOverride;
    const rs = runsBetween(runs, startDn, endDn);
    baseline = { ...describePeriod(rs, startDn, endDn), consistent: true, override: true };
  } else baseline = baselineBefore(analysis, comebackStartDn, settings.breakDays);
  const baselineRuns = baseline ? runsBetween(runs, baseline.startDn, baseline.endDn) : [];
  const selfReported = baselineRuns.length ? null : selfReportedBaseline(profile);
  const lastBeforeComeback = [...runs].reverse().find((r) => r.dn < comebackStartDn) || null;
  const breakDaysLen = lastBeforeComeback ? comebackStartDn - lastBeforeComeback.dn : null;

  const thenNow = compareThenNow({ baselineRuns, baselineStartDn: baseline?.startDn, baselineEndDn: baseline?.endDn, currentRuns: comebackRuns, currentStartDn: comebackStartDn, todayDn, selfReported });

  const journeyProgress = journeys.map((j, i) => {
    const end = journeys[i + 1]?.startDn ?? Infinity;
    const rs = runs.filter((r) => r.dn >= j.startDn && r.dn < end);
    return { journey: j, progress: goalProgress(j.goal, rs), runs: rs };
  });
  const goal = journeyProgress[journeyProgress.length - 1]?.progress || null;

  // Plans: a planned day with a recorded run counts as done; past ones without a run are open for rescheduling.
  const runDays = new Set(runs.map((r) => r.dn));
  const plans = (kv.plans || []).map((p) => {
    let status = p.status;
    if (status === 'planned' && (runDays.has(p.dn) || runs.some((r) => r.plannedId === p.id))) status = 'done';
    else if (status === 'planned' && p.dn < todayDn) status = 'unresolved';
    return { ...p, status };
  });

  const achievements = computeAchievements({ runs: comebackRuns, weeklyGoal, goalAchievedDn: journeyProgress[0]?.progress?.achievedDn ?? null, plans });
  const momentum = momentumScore({ runs: comebackRuns, todayDn, startDn: comebackStartDn, weeklyGoal, preferredDays, pausedWeeks });
  const plannedToday = plans.some((p) => p.dn === todayDn && p.status === 'planned');
  const messages = motivationMessages({ runs: journeyRuns, todayDn, weeklyGoal, pausedWeeks, units, plannedToday });
  const insights = buildInsights({ runs: comebackRuns, allRuns: runs, plans, units, weeklyGoal, todayDn });

  const totals = {
    runs: comebackRuns.length,
    distanceM: comebackRuns.reduce((s, r) => s + (r.distanceM || 0), 0),
    durationSec: comebackRuns.reduce((s, r) => s + r.durationSec, 0),
    runsWithoutDistance: comebackRuns.filter((r) => r.distanceM == null).length,
    thisWeek: comebackRuns.filter((r) => weekIndex(r.dn) === weekIndex(todayDn)).length,
  };

  return {
    todayDn, nowMinutes, units, profile, settings, weeklyGoal, preferredDays, pausedWeeks, runs, analysis, dataEndDn, hasImport,
    journeys, journey, journeyProgress, comebackStartDn, journeyStartDn, comebackRuns, journeyRuns,
    baseline, baselineRuns, selfReported, lastBeforeComeback, breakDaysLen, thenNow, goal, plans, runDays,
    achievements, momentum, messages, insights, totals,
    // Week numbers follow calendar weeks (Mon–Sun), matching the weekly milestones on the Journey timeline.
    weekOfJourney: weekIndex(todayDn) - weekIndex(journeyStartDn) + 1,
    weekOfComeback: weekIndex(todayDn) - weekIndex(comebackStartDn) + 1,
  };
}
