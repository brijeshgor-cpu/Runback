// Insights: plain-language observations with the amount of data behind each one.
// Thresholds keep conclusions honest: no insight is shown without enough supporting runs.
import { weekday, WEEKDAYS, weekIndex, weekStartDn } from '../core/dates.js';
import { median, mean, bandOf, BANDS } from './stats.js';
import { bandOfMinutes, TIME_BAND_LABEL } from './planner.js';
import { fmtPace, fmtPaceDelta, fmtDist } from '../core/units.js';
import { fmtDayShort } from '../core/dates.js';

export const REASON_LABELS = { time: 'Short on time', work: 'Work', family: 'Family', tired: 'Tired', weather: 'Weather', motivation: 'Low motivation', unwell: 'Unwell or sore', other: 'Something else' };

export function buildInsights({ runs, allRuns, plans = [], units = 'km', weeklyGoal = 2, todayDn }) {
  const out = [];
  const pool = runs.length >= 6 ? runs : allRuns;
  const scope = runs.length >= 6 ? 'since returning' : 'across your history';

  // Favourite days
  if (pool.length >= 6) {
    const c = Array(7).fill(0);
    pool.forEach((r) => c[weekday(r.dn)]++);
    const max = Math.max(...c);
    const top = c.map((v, i) => [v, i]).filter(([v]) => v === max).map(([, i]) => WEEKDAYS[i]);
    if (max / pool.length >= 0.2) out.push({ id: 'days', kind: 'time', title: top.length === 1 ? `${top[0]}s are your running day` : `You run most on ${top.join(' and ')}`,
      body: `${max} of ${pool.length} runs ${scope} were on ${top.length === 1 ? 'a ' + top[0] : 'those days'}.`, n: pool.length, chart: { type: 'days', values: c } });
  }
  // Time of day
  const timed = pool.filter((r) => r.localMinutes != null);
  if (timed.length >= 6) {
    const c = {}; timed.forEach((r) => { const b = bandOfMinutes(r.localMinutes); c[b] = (c[b] || 0) + 1; });
    const [band, v] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    if (v / timed.length >= 0.4) out.push({ id: 'time', kind: 'time', title: `You’re mostly a${band === 'evening' || band === 'afternoon' ? 'n' : ''} ${TIME_BAND_LABEL[band].toLowerCase()} runner`,
      body: `${v} of ${timed.length} runs ${scope} started in the ${band === 'midday' ? 'middle of the day' : TIME_BAND_LABEL[band].toLowerCase()}. The planner favours this time where your schedule allows.`, n: timed.length });
  }
  // Most consistent stretch since returning
  if (runs.length >= 4) {
    const th = Math.max(1, Math.min(2, weeklyGoal));
    const counts = new Map(); runs.forEach((r) => counts.set(weekIndex(r.dn), (counts.get(weekIndex(r.dn)) || 0) + 1));
    const ws = [...counts.keys()].sort((a, b) => a - b);
    let best = { len: 0 }, cur = null;
    for (let wi = ws[0]; wi <= weekIndex(todayDn); wi++) {
      if ((counts.get(wi) || 0) >= th) { cur = cur ? { ...cur, len: cur.len + 1, end: wi } : { len: 1, start: wi, end: wi }; if (cur.len > best.len) best = cur; }
      else cur = null;
    }
    if (best.len >= 2) out.push({ id: 'stretch', kind: 'habit', title: `Your steadiest stretch: ${best.len} weeks`,
      body: `${fmtDayShort(weekStartDn(best.start))} – ${fmtDayShort(weekStartDn(best.end) + 6)}, with ${th}+ runs every week.`, n: runs.length });
  }
  // Frequency trend (first half vs second half of comeback, at least 6 weeks)
  if (runs.length >= 4) {
    const start = runs[0].dn, span = todayDn - start + 1;
    if (span >= 42) {
      const mid = start + Math.floor(span / 2);
      const a = runs.filter((r) => r.dn < mid).length / (((mid - start)) / 7);
      const b = runs.filter((r) => r.dn >= mid).length / ((todayDn - mid + 1) / 7);
      const diff = b - a;
      out.push({ id: 'freq', kind: 'habit', title: Math.abs(diff) < 0.25 ? 'Your rhythm is steady' : diff > 0 ? 'You’re running more often' : 'Your running has eased off a little',
        body: `${a.toFixed(1)} runs a week in the first half of your comeback, ${b.toFixed(1)} in the second half.${diff < -0.25 ? ' The planner can help find windows that fit.' : ''}`, n: runs.length });
    }
  }
  // Typical distance change
  const dRuns = runs.filter((r) => r.distanceM != null);
  if (dRuns.length >= 8) {
    const k = Math.min(5, Math.floor(dRuns.length / 2));
    const a = median(dRuns.slice(0, k).map((r) => r.distanceM)), b = median(dRuns.slice(-k).map((r) => r.distanceM));
    const pct = (b - a) / a;
    if (Math.abs(pct) >= 0.1) out.push({ id: 'dist', kind: 'progress', title: pct > 0 ? 'Your runs are getting longer' : 'Your runs are a little shorter lately',
      body: `Typical distance of your first ${k} runs back: ${fmtDist(a, units)}. Your latest ${k}: ${fmtDist(b, units)}.`, n: k * 2 });
  }
  // Pace change across comparable runs (same band, outdoor)
  for (const band of BANDS) {
    const rs = runs.filter((r) => r.pace != null && r.indoor !== true && bandOf(r.distanceM) === band.key);
    if (rs.length >= 6) {
      const k = Math.floor(rs.length / 2);
      const a = median(rs.slice(0, k).map((r) => r.pace)), b = median(rs.slice(-k).map((r) => r.pace));
      const d = b - a;
      if (Math.abs(d) >= 5) out.push({ id: `pace-${band.key}`, kind: 'progress', title: d < 0 ? `${band.label}: you’re getting quicker` : `${band.label}: you’re taking it easier`,
        body: `Median pace moved from ${fmtPace(a, units)} to ${fmtPace(b, units)} (${fmtPaceDelta(d, units)} ${d < 0 ? 'faster' : 'slower'}), comparing ${k} earlier and ${rs.length - k} later outdoor runs of ${band.range}.`, n: rs.length });
      break;
    }
  }
  // Reasons for plans that didn't happen
  const reasons = plans.filter((p) => p.status === 'missed' && p.reason);
  if (reasons.length >= 3) {
    const c = {}; reasons.forEach((p) => (c[p.reason] = (c[p.reason] || 0) + 1));
    const [r, v] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    out.push({ id: 'reasons', kind: 'reflection', title: `What gets in the way: ${REASON_LABELS[r]?.toLowerCase() || r}`,
      body: `${v} of ${reasons.length} planned runs that didn’t happen were down to ${REASON_LABELS[r]?.toLowerCase() || r}.${r === 'time' || r === 'work' ? ' Shorter sessions in the planner can make these easier to fit.' : ''}`, n: reasons.length });
  }
  // Reflections: mood before/after
  const refl = allRuns.filter((r) => r.reflection);
  const moods = refl.filter((r) => r.reflection.before != null && r.reflection.after != null);
  if (moods.length >= 4) {
    const better = moods.filter((r) => r.reflection.after > r.reflection.before).length;
    const same = moods.filter((r) => r.reflection.after === r.reflection.before).length;
    out.push({ id: 'mood', kind: 'reflection', title: better / moods.length >= 0.5 ? 'Running lifts your mood' : 'How running leaves you feeling',
      body: `You felt better afterwards in ${better} of ${moods.length} reflections${same ? `, and about the same in ${same}` : ''}.`, n: moods.length });
  }
  // Enjoyment by time of day / by distance
  const enj = refl.filter((r) => r.reflection.enjoyment != null);
  const groupInsight = (keyFn, labelFn, id, phrase) => {
    const g = {};
    enj.forEach((r) => { const k = keyFn(r); if (k) (g[k] ||= []).push(r.reflection.enjoyment); });
    const groups = Object.entries(g).filter(([, v]) => v.length >= 3).map(([k, v]) => ({ k, m: mean(v), n: v.length }));
    if (groups.length < 2) return;
    groups.sort((a, b) => b.m - a.m);
    const hi = groups[0], lo = groups[groups.length - 1];
    if (hi.m - lo.m >= 0.6) out.push({ id, kind: 'reflection', title: `${labelFn(hi.k)} tend to feel best`,
      body: `Average enjoyment ${hi.m.toFixed(1)}/5 for ${phrase(hi.k)} vs ${lo.m.toFixed(1)}/5 for ${phrase(lo.k)} (${hi.n + lo.n} reflections). A pattern, not a rule.`, n: hi.n + lo.n });
  };
  if (enj.length >= 6) {
    groupInsight((r) => (r.localMinutes != null ? bandOfMinutes(r.localMinutes) : null), (k) => `${TIME_BAND_LABEL[k]} runs`, 'enjoy-time', (k) => `${TIME_BAND_LABEL[k].toLowerCase()} runs`);
    groupInsight((r) => bandOf(r.distanceM), (k) => BANDS.find((b) => b.key === k).label, 'enjoy-dist', (k) => BANDS.find((b) => b.key === k).label.toLowerCase());
  }
  return out;
}
