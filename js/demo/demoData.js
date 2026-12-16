// Fictional demo dataset, generated relative to today so the story always reads correctly.
// "Alex" is not a real person. Clearly labelled as demo data throughout the app.
import { dateStr, weekday, DAY_MS } from '../core/dates.js';
import { normaliseWorkout } from '../core/model.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function buildDemo(todayDn) {
  const rand = rng(42);
  const workouts = [];
  const mk = (dn, minutes, distKm, paceSec, extra = {}) => {
    const durationSec = Math.round(distKm * paceSec);
    const startMs = dn * DAY_MS + minutes * 60000 - 60 * 60000; // fictional UTC+1 runner
    const r = normaliseWorkout({
      id: `demo-${dn}-${minutes}`, source: 'demo', sourceName: 'Demo data', startMs, tzOffsetMin: 60,
      localDate: dateStr(dn), localMinutes: minutes, durationSec, durationKind: 'moving', distanceM: Math.round(distKm * 1000),
      avgHR: extra.hr ?? null, cadence: extra.cadence ?? null, cadenceKind: extra.cadence ? 'derived-steps' : null,
      elevationGainM: extra.elev ?? null, indoor: extra.indoor ?? false, reflection: extra.reflection ?? null, plannedId: extra.plannedId ?? null,
    });
    if (r.ok) workouts.push(r.workout);
  };
  // Earlier running years: ~3 runs a week (Tue, Thu, Sun) with some variation
  const histStart = todayDn - 3 * 365 - 60, histEnd = todayDn - 300;
  for (let dn = histStart; dn <= histEnd; dn++) {
    const wd = weekday(dn);
    const planned = wd === 1 || wd === 3 || wd === 6;
    if (!planned || rand() < 0.18) continue;
    const long = wd === 6;
    const dist = long ? 7 + rand() * 3.5 : 4.9 + rand() * 1.1;
    const pace = (long ? 335 : 318) + rand() * 25;
    const indoor = !long && rand() < 0.12;
    mk(dn, long ? 8 * 60 + 30 : 18 * 60 + 15, dist, pace, { hr: Math.round(146 + rand() * 8), cadence: Math.round(166 + rand() * 6), elev: indoor ? null : Math.round(dist * (6 + rand() * 6)), indoor });
  }
  // Break, then a comeback that started seven weeks ago
  const back = todayDn - 7 * 7 + 1;
  const feel = (b, a, e, ef, notes = '') => ({ before: b, after: a, enjoyment: e, effort: ef, notes });
  const comeback = [
    [0, 18 * 60 + 20, 3.0, 405, feel(2, 4, 3, 4, 'Slow and steady. Glad I went.')], [3, 9 * 60, 3.2, 398, feel(3, 4, 4, 3)],
    [8, 18 * 60 + 10, 3.4, 392, feel(2, 4, 3, 3)], [12, 8 * 60 + 40, 4.0, 390, feel(3, 5, 4, 3, 'Sunny morning loop.')],
    [16, 18 * 60 + 30, 3.6, 384, feel(2, 3, 3, 4)], [19, 8 * 60 + 45, 4.5, 383, feel(3, 4, 4, 3)],
    [23, 18 * 60 + 15, 4.0, 376, feel(3, 4, 3, 3)], [29, 6 * 60 + 50, 3.8, 372, feel(3, 5, 5, 2, 'Before work for the first time.')],
    [33, 9 * 60 + 5, 5.0, 374, feel(3, 5, 5, 4, 'Five kilometres again!')], [37, 18 * 60 + 25, 4.2, 368, feel(2, 4, 4, 3)],
    [40, 8 * 60 + 50, 5.1, 366, feel(4, 5, 5, 3)], [44, 18 * 60 + 5, 4.4, 362, null], [47, 9 * 60, 5.6, 364, feel(3, 4, 4, 3)],
  ];
  for (const [off, min, d, p, refl] of comeback) {
    const dn = back + off;
    if (dn > todayDn) continue;
    mk(dn, min, d, p + Math.round(rand() * 6), { hr: Math.round(155 + rand() * 6), cadence: Math.round(162 + rand() * 5), elev: Math.round(d * (6 + rand() * 6)), reflection: refl, plannedId: off === 29 ? 'demo-plan-1' : null });
  }
  const profile = {
    name: 'Alex', units: 'km', onboarded: true, onboardedAt: Date.now(), dataMode: 'apple-health',
    barriers: ['time', 'work', 'routine'], preferredDays: [1, 3, 6], weeklyGoal: 2, sessionMinutes: 30,
  };
  const journeys = [{ id: 'j-demo', startDn: back, goal: { type: 'consistency', perWeek: 2, weeks: 8 }, createdAt: Date.now() }];
  const plans = [
    { id: 'demo-plan-1', dn: back + 29, start: 6 * 60 + 45, end: 7 * 60 + 15, status: 'done' },
    { id: 'demo-plan-2', dn: back + 26, start: 18 * 60 + 10, end: 18 * 60 + 40, status: 'missed', reason: 'work' },
    { id: 'demo-plan-3', dn: back + 10, start: 18 * 60 + 10, end: 18 * 60 + 40, status: 'missed', reason: 'time' },
    { id: 'demo-plan-4', dn: back + 42, start: 18 * 60, end: 18 * 60 + 30, status: 'missed', reason: 'work' },
  ];
  const availability = {
    workDays: [0, 1, 2, 3, 4], workStart: '08:45', workEnd: '17:30', officeDays: [0, 1, 3], commuteMin: 35,
    dayStart: '06:30', dayEnd: '21:00', preferredTimes: ['morning', 'evening'], sessionMinutes: 30,
    commitments: [{ id: 'c1', label: 'School pick-up', days: [2, 4], start: '15:00', end: '16:00' }, { id: 'c2', label: 'Swimming lessons', days: [5], start: '09:30', end: '11:00' }],
  };
  const playlists = [{ id: 'p1', title: 'Comeback Mix (example link)', url: 'https://music.apple.com/', preRun: true }];
  return { workouts, kv: { profile, journeys, plans, availability, playlists, settings: { breakDays: 28 }, imports: [{ at: Date.now(), fileName: 'Demo data (fictional)', exportDate: dateStr(todayDn), added: workouts.length, demo: true }] } };
}
