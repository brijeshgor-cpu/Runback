// Comeback goals and progress. Weeks are counted, not streaks: a quiet week never resets progress.
import { weekIndex, weekStartDn } from '../core/dates.js';
import { groupByWeek, sum } from './stats.js';

export const GOAL_TYPES = {
  consistency: { label: 'Run regularly again', describe: (g) => `${g.perWeek} run${g.perWeek > 1 ? 's' : ''} a week, for ${g.weeks} weeks` },
  fiveK: { label: 'Run 5K again', describe: () => 'Complete a 5 km run' },
  tenK: { label: 'Work towards 10K', describe: () => 'Complete a 10 km run' },
  maintain: { label: 'Maintain my running routine', describe: (g) => `${g.perWeek} run${g.perWeek > 1 ? 's' : ''} a week, for ${g.weeks} weeks` },
  custom: { label: 'Personal challenge', describe: (g) => g.metric === 'distance' ? `${g.target} km in total` : `${g.target} runs in total` },
};
export function goalTitle(g) { return g?.type === 'custom' && g.title ? g.title : GOAL_TYPES[g?.type]?.label || 'Your goal'; }
export function goalDescription(g) { return GOAL_TYPES[g?.type]?.describe(g) || ''; }

/** runs: enriched & sorted runs since the journey started */
export function goalProgress(goal, runs) {
  if (!goal) return null;
  if (goal.type === 'consistency' || goal.type === 'maintain') {
    const weeks = [...groupByWeek(runs).values()].sort((a, b) => a.wi - b.wi);
    let done = 0, achievedDn = null;
    for (const w of weeks) {
      if (w.count >= goal.perWeek) {
        done++;
        if (done === goal.weeks && achievedDn == null) achievedDn = w.runs.sort((a, b) => a.startMs - b.startMs)[goal.perWeek - 1].dn;
      }
    }
    return { fraction: Math.min(1, done / goal.weeks), value: Math.min(done, goal.weeks), target: goal.weeks, label: `${Math.min(done, goal.weeks)} of ${goal.weeks} weeks`, unit: 'weeks', achievedDn };
  }
  if (goal.type === 'fiveK' || goal.type === 'tenK') {
    const target = goal.type === 'fiveK' ? 5000 : 10000;
    const tol = target - 20;
    const longest = Math.max(0, ...runs.map((r) => r.distanceM || 0));
    const hit = runs.find((r) => (r.distanceM || 0) >= tol);
    return { fraction: Math.min(1, longest / target), value: longest, target, label: longest ? `Longest run: ${(longest / 1000).toFixed(1)} of ${target / 1000} km` : 'No distance recorded yet', unit: 'distance', achievedDn: hit ? hit.dn : null };
  }
  if (goal.type === 'custom') {
    if (goal.metric === 'distance') {
      let acc = 0, achievedDn = null;
      for (const r of runs) { acc += r.distanceM || 0; if (achievedDn == null && acc >= goal.target * 1000) achievedDn = r.dn; }
      return { fraction: Math.min(1, acc / (goal.target * 1000)), value: acc, target: goal.target * 1000, label: `${(acc / 1000).toFixed(1)} of ${goal.target} km`, unit: 'distance', achievedDn };
    }
    const n = runs.length;
    return { fraction: Math.min(1, n / goal.target), value: n, target: goal.target, label: `${Math.min(n, goal.target)} of ${goal.target} runs`, unit: 'runs', achievedDn: n >= goal.target ? runs[goal.target - 1].dn : null };
  }
  return null;
}

/** An "active week" has at least min(2, weekly goal) runs. Used by milestones and insights. */
export function activeThreshold(weeklyGoal) { return Math.max(1, Math.min(2, weeklyGoal || 2)); }
export function activeWeeks(runs, weeklyGoal) {
  const th = activeThreshold(weeklyGoal);
  return [...groupByWeek(runs).values()].filter((w) => w.count >= th).sort((a, b) => a.wi - b.wi);
}
export function weekRange(wi) { const s = weekStartDn(wi); return [s, s + 6]; }
export { weekIndex, sum };
