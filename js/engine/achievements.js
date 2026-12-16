// Achievements: meaningful comeback milestones, computed from the workout records every time,
// so they always agree with the data (editing or deleting a run updates them).
import { activeWeeks } from './goals.js';
import { FIVE_K_MIN } from './stats.js';

export const ACHIEVEMENTS = [
  { id: 'first-step', title: 'First Step', desc: 'Your first run back.' },
  { id: 'back-in-rhythm', title: 'Back in Rhythm', desc: 'Your first active week.' },
  { id: 'making-time', title: 'Making Time', desc: 'Completed a run you planned.' },
  { id: 'high-five', title: 'High Five', desc: 'Your first 5K since returning.' },
  { id: 'momentum', title: 'Momentum', desc: 'Ten runs completed.' },
  { id: 'runner-again', title: 'Runner Again', desc: 'Eight active weeks.' },
  { id: 'full-circle', title: 'Full Circle', desc: 'Comeback goal achieved.' },
];

/** runs: since comeback start, sorted. goalAchievedDn from goalProgress of the first journey. */
export function computeAchievements({ runs, weeklyGoal, goalAchievedDn = null, plans = [] }) {
  const earned = {};
  if (runs.length) earned['first-step'] = runs[0].dn;
  const aw = activeWeeks(runs, weeklyGoal);
  const th = Math.max(1, Math.min(2, weeklyGoal || 2));
  if (aw.length >= 1) earned['back-in-rhythm'] = aw[0].runs.sort((a, b) => a.startMs - b.startMs)[th - 1].dn;
  if (aw.length >= 8) earned['runner-again'] = aw[7].runs.sort((a, b) => a.startMs - b.startMs)[th - 1].dn;
  const five = runs.find((r) => (r.distanceM || 0) >= FIVE_K_MIN);
  if (five) earned['high-five'] = five.dn;
  if (runs.length >= 10) earned['momentum'] = runs[9].dn;
  const planned = runs.filter((r) => r.plannedId && plans.some((p) => p.id === r.plannedId));
  if (planned.length) earned['making-time'] = planned[0].dn;
  if (goalAchievedDn != null) earned['full-circle'] = goalAchievedDn;
  return ACHIEVEMENTS.map((a) => ({ ...a, earned: earned[a.id] != null, dn: earned[a.id] ?? null }));
}
