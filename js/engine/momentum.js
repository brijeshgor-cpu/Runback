// Momentum Score (0–100): engagement with the routine the user chose — not fitness.
// Uses complete calendar weeks within the last 28 days since the journey began.
// Extra runs, longer runs and faster runs never add points; paused weeks are left out.
import { weekIndex, weekStartDn, weekday } from '../core/dates.js';

export const MOMENTUM_WEIGHTS = { weekly: 40, days: 25, consistency: 20, bounce: 15 };

export function momentumScore({ runs, todayDn, startDn, weeklyGoal = 2, preferredDays = [], pausedWeeks = [] }) {
  const paused = new Set(pausedWeeks);
  const curWi = weekIndex(todayDn);
  const startWi = weekIndex(startDn);
  const windowStart = todayDn - 27;
  const byWeek = new Map();
  for (const r of runs) { const wi = weekIndex(r.dn); if (!byWeek.has(wi)) byWeek.set(wi, []); byWeek.get(wi).push(r); }
  const count = (wi) => (byWeek.get(wi) || []).length;

  // Eligible weeks: complete weeks overlapping the 28-day window, on/after the journey start, not paused.
  // A week the journey started part-way through counts only if the journey began on its Monday–Wednesday.
  const eligible = [];
  for (let wi = weekIndex(windowStart); wi < curWi; wi++) {
    if (wi < startWi || paused.has(wi)) continue;
    if (wi === startWi && weekday(startDn) > 2) continue;
    eligible.push(wi);
  }
  // The current week counts only once its goal is already met — an unfinished week never lowers the score.
  if (!paused.has(curWi) && curWi >= startWi && count(curWi) >= weeklyGoal) eligible.push(curWi);

  if (todayDn - startDn < 13 || eligible.length < 2) {
    return { score: null, reason: 'Your Momentum Score appears after two full weeks of your comeback.', eligibleWeeks: eligible.length };
  }
  if (!eligible.some((wi) => count(wi) > 0)) {
    return { score: null, reason: 'Your Momentum Score appears once you’ve logged a run in the last four weeks.', eligibleWeeks: eligible.length };
  }

  const comps = [];
  const goalFrac = eligible.map((wi) => Math.min(1, count(wi) / weeklyGoal));
  const weeklyRatio = goalFrac.reduce((s, v) => s + v, 0) / eligible.length;
  comps.push({ key: 'weekly', label: 'Weekly goal', max: MOMENTUM_WEIGHTS.weekly, ratio: weeklyRatio,
    detail: `${goalFrac.filter((f) => f >= 1).length} of ${eligible.length} weeks reached ${weeklyGoal} run${weeklyGoal > 1 ? 's' : ''}` });

  if (preferredDays.length) {
    let slots = 0, hit = 0;
    for (const wi of eligible) {
      const used = new Set();
      const weekRuns = byWeek.get(wi) || [];
      for (const d of [...preferredDays].sort()) {
        const dn = weekStartDn(wi) + d;
        if (dn > todayDn) continue;
        slots++;
        // A run on the chosen day, or the day after, counts — life moves things around.
        const r = weekRuns.find((x) => !used.has(x.id) && (x.dn === dn || x.dn === dn + 1));
        if (r) { used.add(r.id); hit++; }
      }
    }
    comps.push({ key: 'days', label: 'Your chosen days', max: MOMENTUM_WEIGHTS.days, ratio: slots ? hit / slots : 0,
      detail: `${hit} of ${slots} chosen days had a run (or the day after)` });
  }

  const activeCount = eligible.filter((wi) => count(wi) > 0).length;
  comps.push({ key: 'consistency', label: 'Consistency', max: MOMENTUM_WEIGHTS.consistency, ratio: activeCount / eligible.length,
    detail: `${activeCount} of ${eligible.length} weeks included at least one run` });

  // Returning after an interruption: weeks below goal followed by a run in the next week.
  const look = eligible.filter((wi) => count(wi) < weeklyGoal && wi < curWi);
  let interruptions = 0, returned = 0;
  for (const wi of look) {
    let next = wi + 1;
    while (paused.has(next) && next < curWi) next++;
    if (next > curWi) continue;
    if (next === curWi && count(curWi) === 0) continue; // still to play for — not counted either way
    interruptions++;
    if (count(next) > 0) returned++;
  }
  comps.push({ key: 'bounce', label: 'Coming back', max: MOMENTUM_WEIGHTS.bounce, ratio: interruptions ? returned / interruptions : 1,
    detail: interruptions ? `Came back after ${returned} of ${interruptions} quieter weeks` : 'No interruptions to come back from' });

  const maxTotal = comps.reduce((s, c) => s + c.max, 0);
  for (const c of comps) { c.points = Math.round(c.ratio * c.max * (100 / maxTotal) * 10) / 10; c.scaledMax = Math.round(c.max * (100 / maxTotal) * 10) / 10; }
  const score = Math.round(comps.reduce((s, c) => s + c.ratio * c.max, 0) / maxTotal * 100);
  return { score, components: comps, eligibleWeeks: eligible.length, pausedExcluded: [...paused].filter((wi) => wi >= weekIndex(windowStart) && wi <= curWi).length };
}
