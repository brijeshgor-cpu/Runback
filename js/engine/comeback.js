// Comeback detection: finds periods of consistent running, gaps without recorded runs,
// and the most recent return. Gaps are only ever "no recorded runs" — the user confirms
// whether they were a real break, and the data window (export date) is respected.
import { median, mean } from './stats.js';

export const COMEBACK_DEFAULTS = { breakDays: 28, minPeriodRuns: 6, minPeriodDays: 28, minPerWeek: 0.75, longReturnDays: 365 };

export function segmentRuns(runs, breakDays) {
  const segments = [], gaps = [];
  let cur = null;
  for (const r of runs) {
    if (!cur) { cur = { runs: [r], startDn: r.dn, endDn: r.dn }; continue; }
    const gap = r.dn - cur.endDn;
    if (gap >= breakDays) {
      segments.push(cur);
      gaps.push({ lastRunDn: cur.endDn, nextRunDn: r.dn, days: gap });
      cur = { runs: [r], startDn: r.dn, endDn: r.dn };
    } else { cur.runs.push(r); cur.endDn = r.dn; }
  }
  if (cur) segments.push(cur);
  return { segments, gaps };
}

export function describePeriod(runs, startDn, endDn) {
  const spanDays = Math.max(7, endDn - startDn + 1);
  const withPace = runs.filter((r) => r.pace != null && r.indoor !== true);
  return {
    startDn, endDn, count: runs.length, spanDays,
    perWeek: runs.length / (spanDays / 7),
    medianDistM: median(runs.map((r) => r.distanceM)),
    distN: runs.filter((r) => r.distanceM != null).length,
    medianPace: median(withPace.map((r) => r.pace)),
    paceN: withPace.length,
    medianDurationSec: median(runs.map((r) => r.durationSec)),
    indoorShare: runs.length ? runs.filter((r) => r.indoor === true).length / runs.length : 0,
    meanHR: mean(runs.map((r) => r.avgHR)),
  };
}

export function isConsistent(seg, o = COMEBACK_DEFAULTS) {
  const span = seg.endDn - seg.startDn + 1;
  return seg.runs.length >= o.minPeriodRuns && span >= o.minPeriodDays && seg.runs.length / (span / 7) >= o.minPerWeek;
}

/**
 * @param runs sorted, enriched runs
 * @param opts {breakDays, todayDn, dataEndDn} dataEndDn = last day the data is known to cover.
 */
export function analyseHistory(runs, opts) {
  const o = { ...COMEBACK_DEFAULTS, ...opts };
  const todayDn = o.todayDn;
  const dataEndDn = Math.min(todayDn, o.dataEndDn ?? todayDn);
  const res = { state: 'no-data', segments: [], gaps: [], periods: [], lastRegular: null, suggestedStartDn: null, firstRunBackDn: null, breakLengthDays: null, lastRunBeforeBreakDn: null, daysSinceLast: null, dataEndDn, dataStale: todayDn - dataEndDn > 7 };
  if (!runs.length) return res;

  const { segments, gaps } = segmentRuns(runs, o.breakDays);
  res.segments = segments; res.gaps = gaps;
  res.periods = segments.filter((s) => isConsistent(s, o)).map((s) => ({ ...describePeriod(s.runs, s.startDn, s.endDn), consistent: true }));
  const last = runs[runs.length - 1];
  res.daysSinceLast = dataEndDn - last.dn;
  const latest = segments[segments.length - 1];
  const pickRegular = (before) => {
    const prior = segments.filter((s) => s.endDn < before);
    const cons = prior.filter((s) => isConsistent(s, o));
    const seg = cons[cons.length - 1] || prior[prior.length - 1];
    if (!seg) return null;
    return { ...describePeriod(seg.runs, seg.startDn, seg.endDn), consistent: isConsistent(seg, o) };
  };

  if (res.daysSinceLast >= o.breakDays) {
    // No runs recorded for a while: the comeback starts with the next run.
    res.state = 'on-break';
    res.lastRegular = pickRegular(todayDn + 1);
    res.lastRunBeforeBreakDn = last.dn;
    res.breakLengthDays = res.daysSinceLast;
    res.suggestedStartDn = todayDn;
    return res;
  }
  const latestSpan = latest.endDn - latest.startDn + 1;
  if (segments.length > 1) {
    if (latestSpan > o.longReturnDays && isConsistent(latest, o)) {
      res.state = 'continuous';
      res.lastRegular = { ...describePeriod(latest.runs, latest.startDn, latest.endDn), consistent: true };
      return res;
    }
    const gap = gaps[gaps.length - 1];
    res.state = 'returning';
    res.suggestedStartDn = latest.startDn;
    res.firstRunBackDn = latest.startDn;
    res.breakLengthDays = gap.days;
    res.lastRunBeforeBreakDn = gap.lastRunDn;
    res.lastRegular = pickRegular(latest.startDn);
    return res;
  }
  // A single uninterrupted stretch of data: we can't see what came before it.
  if (latestSpan > o.longReturnDays && isConsistent(latest, o)) {
    res.state = 'continuous';
    res.lastRegular = { ...describePeriod(latest.runs, latest.startDn, latest.endDn), consistent: true };
    return res;
  }
  res.state = 'limited-history';
  res.suggestedStartDn = latest.startDn;
  res.firstRunBackDn = latest.startDn;
  return res;
}

/** Self-reported baseline from onboarding answers (used when there is no imported history). */
export const PREV_FREQUENCY = { '1': 1, '2': 2, '3': 3, '4': 4.5 };
export const PREV_DISTANCE = { lt3: 2500, '3to5': 4000, '5to10': 7000, '10plus': 11000 };
export function selfReportedBaseline(profile) {
  if (!profile?.prevFrequency && !profile?.prevDistance) return null;
  return { selfReported: true, perWeek: PREV_FREQUENCY[profile.prevFrequency] ?? null, typicalDistM: PREV_DISTANCE[profile.prevDistance] ?? null, distanceLabel: profile.prevDistance };
}
