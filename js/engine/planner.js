// Smart running planner: finds realistic run windows around the availability the user entered.
// No calendar or weather data is used in the web beta.
import { weekday, weekIndex, WEEKDAYS, minutesToHHMM, hhmmToMinutes } from '../core/dates.js';

export const DEFAULT_AVAILABILITY = {
  workDays: [0, 1, 2, 3, 4], workStart: '09:00', workEnd: '17:30', officeDays: [0, 1, 3], commuteMin: 30,
  dayStart: '06:30', dayEnd: '21:00', preferredTimes: ['morning', 'evening'], sessionMinutes: 30, commitments: [],
};
export const TIME_BANDS = { morning: [0, 11 * 60], midday: [11 * 60, 14 * 60], afternoon: [14 * 60, 17 * 60], evening: [17 * 60, 24 * 60] };
export const TIME_BAND_LABEL = { morning: 'Morning', midday: 'Lunchtime', afternoon: 'Afternoon', evening: 'Evening' };
export function bandOfMinutes(m) { return Object.keys(TIME_BANDS).find((k) => m >= TIME_BANDS[k][0] && m < TIME_BANDS[k][1]); }

const BUFFER = 15; // minutes to change, warm up or get out of the door

/** Free windows for a given day (minutes since midnight). */
export function freeWindows(av, dn, { nowMinutes = null } = {}) {
  const wd = weekday(dn);
  let dayStart = hhmmToMinutes(av.dayStart) ?? 390, dayEnd = hhmmToMinutes(av.dayEnd) ?? 1260;
  if (nowMinutes != null) dayStart = Math.max(dayStart, nowMinutes + BUFFER);
  const busy = [];
  if (av.workDays.includes(wd)) {
    const office = (av.officeDays || []).includes(wd);
    const c = office ? av.commuteMin || 0 : 0;
    busy.push({ s: (hhmmToMinutes(av.workStart) ?? 540) - c, e: (hhmmToMinutes(av.workEnd) ?? 1050) + c, what: office ? 'office' : 'work' });
  }
  for (const cm of av.commitments || []) {
    if (cm.days?.includes(wd)) busy.push({ s: hhmmToMinutes(cm.start), e: hhmmToMinutes(cm.end), what: cm.label || 'commitment' });
  }
  busy.sort((a, b) => a.s - b.s);
  const wins = [];
  let t = dayStart;
  for (const b of busy) {
    const s = b.s - BUFFER;
    if (s > t) wins.push({ s: t, e: Math.min(s, dayEnd), before: b.what });
    t = Math.max(t, b.e + BUFFER);
  }
  if (dayEnd > t) wins.push({ s: t, e: dayEnd, before: null });
  return wins.filter((w) => w.e - w.s > 0).map((w) => ({ ...w, after: busy.find((b) => b.e + BUFFER === w.s)?.what || null }));
}

function describe(win, av, dn, slotStart) {
  const wd = weekday(dn);
  const work = av.workDays.includes(wd);
  const mins = win.e - win.s;
  const band = bandOfMinutes(slotStart);
  let context;
  if (!work) context = mins >= 120 ? `flexible ${TIME_BAND_LABEL[band].toLowerCase()}` : `${TIME_BAND_LABEL[band].toLowerCase()} window`;
  else if (win.before === 'office' || win.before === 'work') context = 'before work';
  else if (win.after === 'office' || win.after === 'work') context = 'after work';
  else if (band === 'midday') context = 'lunchtime';
  else context = `${TIME_BAND_LABEL[band].toLowerCase()} window`;
  return context;
}

/**
 * Suggest run opportunities over the next `days` days.
 * @returns {{suggestions:Array, alternatives:Array, needed:number}}
 */
export function suggestRuns({ av, todayDn, nowMinutes, days = 7, weeklyGoal = 2, preferredDays = [], runDays = new Set(), plannedDays = new Set(), dismissed = new Set(), pausedWeeks = [] }) {
  const session = av.sessionMinutes || 30;
  const cands = [];
  for (let dn = todayDn; dn < todayDn + days; dn++) {
    if (runDays.has(dn) || plannedDays.has(dn) || pausedWeeks.includes(weekIndex(dn))) continue;
    for (const w of freeWindows(av, dn, { nowMinutes: dn === todayDn ? nowMinutes : null })) {
      if (w.e - w.s < session) continue;
      // Pick a sensible start inside the window
      let start;
      const isWork = av.workDays.includes(weekday(dn));
      if (w.before && isWork) start = w.e - session;           // just before work/commitment
      else if (w.after) start = w.s;                            // straight after
      else if (!isWork) start = Math.max(w.s, Math.min(w.e - session, 8 * 60 + 30)); // relaxed weekend morning
      else start = w.s;
      // Respect preferred time bands where the window allows
      const prefs = av.preferredTimes || [];
      if (prefs.length && !prefs.includes(bandOfMinutes(start))) {
        for (const p of prefs) {
          const [bs, be] = TIME_BANDS[p];
          const s = Math.max(w.s, bs), e = Math.min(w.e, be);
          if (e - s >= session) { start = p === 'evening' ? s : Math.max(s, e - session); break; }
        }
      }
      start = Math.round(start / 5) * 5;
      if (start < w.s) start += 5;
      if (start + session > w.e) continue;
      const id = `${dn}-${start}`;
      if (dismissed.has(id)) continue;
      const band = bandOfMinutes(start);
      let score = 0;
      const reasons = [];
      if (preferredDays.includes(weekday(dn))) { score += 3; reasons.push('one of your running days'); }
      if (prefs.includes(band)) { score += 2; reasons.push(`${TIME_BAND_LABEL[band].toLowerCase()} suits you`); }
      if (isWork && !(av.officeDays || []).includes(weekday(dn))) { score += 1; reasons.push('home-working day'); }
      if (!isWork) score += 1;
      score += Math.min(2, (w.e - w.s - session) / 60); // breathing room
      cands.push({ id, dn, start, end: start + session, windowMin: w.e - w.s, session, context: describe(w, av, dn, start), reasons, score, weekday: WEEKDAYS[weekday(dn)] });
    }
  }
  // Best per day, then choose days with spacing
  const bestPerDay = new Map();
  for (const c of cands) if (!bestPerDay.has(c.dn) || bestPerDay.get(c.dn).score < c.score) bestPerDay.set(c.dn, c);
  const thisWeek = weekIndex(todayDn);
  const runsThisWeek = [...runDays].filter((d) => weekIndex(d) === thisWeek).length;
  const plannedThisWeek = [...plannedDays].filter((d) => weekIndex(d) === thisWeek && d >= todayDn).length;
  const plannedAhead = [...plannedDays].filter((d) => d >= todayDn && d < todayDn + days).length;
  const needed = Math.max(0, weeklyGoal - plannedAhead);
  const busyDays = new Set([...runDays, ...plannedDays]);
  const picks = [];
  const pool = [...bestPerDay.values()];
  while (picks.length < needed && pool.length) {
    pool.forEach((c) => { c.adj = c.score - ([...busyDays, ...picks.map((p) => p.dn)].some((d) => Math.abs(d - c.dn) === 1) ? 2.5 : 0); });
    pool.sort((a, b) => b.adj - a.adj || a.dn - b.dn);
    picks.push(pool.shift());
  }
  picks.sort((a, b) => a.dn - b.dn || a.start - b.start);
  const alternatives = cands.filter((c) => !picks.includes(c)).sort((a, b) => a.dn - b.dn || a.start - b.start);
  return { suggestions: picks, alternatives, plannedAhead, remainingThisWeek: Math.max(0, weeklyGoal - runsThisWeek - plannedThisWeek) };
}

export function freeText(c) { return c.windowMin >= 120 ? 'plenty of time' : `${c.windowMin} min free`; }
export function slotLabel(c) { return `${minutesToHHMM(c.start)}–${minutesToHHMM(c.end)}`; }

/** Next opportunity after a missed plan — never framed as a failure. */
export function nextOpportunity(args) {
  const { suggestions, alternatives } = suggestRuns({ ...args, weeklyGoal: 1 });
  return suggestions[0] || alternatives[0] || null;
}
