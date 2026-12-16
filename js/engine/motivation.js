// Rules-based motivation engine. Every message is derived from recorded data and is
// phrased positively: no guilt, no comparisons with old speed, rest counts.
import { weekIndex } from '../core/dates.js';
import { numWord, fmtDist } from '../core/units.js';
import { FIVE_K_MIN } from './stats.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * ctx: { runs (since comeback start, sorted), todayDn, weeklyGoal, pausedWeeks, units, plannedToday, state }
 * returns [{id, text, priority}], highest priority first.
 */
export function motivationMessages(ctx) {
  const { runs, todayDn, weeklyGoal = 2, pausedWeeks = [], units = 'km', plannedToday = false } = ctx;
  const msgs = [];
  const add = (id, priority, text) => msgs.push({ id, priority, text });
  const n = runs.length;
  if (!n) {
    add('start', 50, 'Your comeback starts with one run. Ten easy minutes counts.');
    add('start-2', 10, 'There’s no catching up to do — just a first step.');
    return msgs;
  }
  const last = runs[n - 1];
  const daysSinceLast = todayDn - last.dn;
  const curWi = weekIndex(todayDn);
  const thisWeek = runs.filter((r) => weekIndex(r.dn) === curWi).length;

  if (n === 1 && daysSinceLast <= 7) add('first', 90, 'First run back — done. That’s often the hardest one.');
  if (n >= 2) add('count', 40 + Math.min(n, 20), `You’ve completed ${numWord(n)} runs since returning.`);

  // Consecutive active weeks (paused weeks bridge the run; the current week may still be in progress)
  const weeksWithRuns = new Set(runs.map((r) => weekIndex(r.dn)));
  const paused = new Set(pausedWeeks);
  let streak = 0;
  let wi = weeksWithRuns.has(curWi) ? curWi : curWi - 1;
  while (weeksWithRuns.has(wi) || paused.has(wi)) { if (weeksWithRuns.has(wi)) streak++; wi--; }
  if (streak >= 2) add('weeks', 60 + streak, `You’ve been active for ${numWord(streak)} weeks in a row.`);

  if (n >= 3 && last.distanceM != null && daysSinceLast <= 3) {
    const prevMax = Math.max(0, ...runs.slice(0, -1).map((r) => r.distanceM || 0));
    if (last.distanceM > prevMax * 1.02 && prevMax > 0) add('longest', 80, 'That’s your longest run since restarting.');
  }
  if (last.distanceM >= FIVE_K_MIN && daysSinceLast <= 3 && runs.filter((r) => r.distanceM >= FIVE_K_MIN).length === 1) add('first5k', 85, 'Your first 5K since coming back. That’s a real milestone.');

  if (thisWeek >= weeklyGoal) add('goalmet', 75, thisWeek > weeklyGoal
    ? `${cap(numWord(thisWeek))} runs this week — your goal is met. Rest is part of the plan too.`
    : 'That’s your weekly goal met. Anything more is a bonus — rest counts too.');
  else if (thisWeek >= 1) add('thisweek', 55, `You’ve already made time for ${numWord(thisWeek)} run${thisWeek > 1 ? 's' : ''} this week.`);

  if (n >= 2) {
    const prev = runs[n - 2];
    if (last.dn - prev.dn >= 7 && daysSinceLast <= 3) add('back', 82, 'Welcome back. Returning after a pause is what a comeback is made of.');
  }
  if (daysSinceLast === 1 && !plannedToday) add('rest', 45, 'Yesterday’s run is done. Today’s rest is part of the plan.');
  if (daysSinceLast >= 7 && daysSinceLast < 60) add('gentle', 70, 'Whenever you’re ready, a short easy run is a great way back in.');

  const total = runs.reduce((s, r) => s + (r.distanceM || 0), 0);
  if (total >= 10000) add('distance', 30, `You’ve covered ${fmtDist(total, units, 0)} since returning.`);

  const refl = runs.filter((r) => r.reflection?.enjoyment != null).slice(-3);
  if (refl.length === 3 && refl.every((r) => r.reflection.enjoyment >= 4)) add('enjoy', 65, 'Your last three runs felt good. Enjoying it is the best sign there is.');
  const moods = runs.filter((r) => r.reflection?.before != null && r.reflection?.after != null);
  const better = moods.filter((r) => r.reflection.after > r.reflection.before).length;
  if (moods.length >= 4 && better / moods.length >= 0.6) add('mood', 50, `You’ve felt better after ${better} of ${moods.length} runs you reflected on.`);

  return msgs.sort((a, b) => b.priority - a.priority);
}
