// Progress: Momentum Score (engagement, not fitness) and Then vs Now (like-for-like comparisons).
import { icon, esc } from './dom.js';
import { barChart, ring } from './charts.js';
import { fmtDay, fmtMonthYear, fmtDayShort, weekIndex, weekStartDn } from '../core/dates.js';
import { fmtDist, fmtDistNum, distLabel, fmtPace, fmtPaceDelta, fmtDuration } from '../core/units.js';
import { goalTitle, goalDescription } from '../engine/goals.js';
import { MOMENTUM_WEIGHTS } from '../engine/momentum.js';

const bl = (b) => b.label.toLowerCase().replace('5k', '5K');
function compareRow(k, sub, then, now) { return `<div class="compare-row"><div class="k">${k}${sub ? `<small>${sub}</small>` : ''}</div><div class="then">${then}</div><div class="now">${now}</div></div>`; }

function thenNowSection(d, u) {
  const t = d.thenNow, b = d.baseline;
  if (!t.hasBaseline) return `<p class="muted">Then vs Now compares your past running with today. Import your Apple Health history, or tell Runback about your previous running in Settings, to see it.</p>`;
  const f = t.frequency, dist = t.distance, p = t.pace;
  const thenLabel = d.baselineRuns.length ? `${fmtMonthYear(b.startDn)} – ${fmtMonthYear(b.endDn)}` : 'Self-reported';
  const rows = [];
  rows.push(compareRow('Runs per week', f.now != null ? `last ${Math.round(f.nowWindowDays / 7)} weeks` : 'appears after two weeks', f.then != null ? `${f.thenSelfReported ? '~' : ''}${f.then.toFixed(1)}` : '—', f.now != null ? f.now.toFixed(1) : '—'));
  rows.push(compareRow('Typical distance', `median${dist.thenSelfReported ? ' · then is self-reported' : ''}`, dist.then != null ? `${dist.thenSelfReported ? '~' : ''}${fmtDist(dist.then, u)}` : '—', dist.now != null ? fmtDist(dist.now, u) : '—'));
  if (p) rows.push(compareRow('Typical pace', `${bl(p.band)} (${p.band.range}), ${p.env === 'indoor' ? 'treadmill' : 'outdoors'} · ${p.thenN} vs ${p.nowN} runs`, fmtPace(p.then, u), fmtPace(p.now, u)));
  for (const extra of t.paceBands.slice(1, 3)) rows.push(compareRow(`Pace: ${bl(extra.band)}`, `${extra.band.range}, ${extra.env === 'indoor' ? 'treadmill' : 'outdoors'} · ${extra.thenN} vs ${extra.nowN} runs`, fmtPace(extra.then, u), fmtPace(extra.now, u)));
  if (t.fiveK.then || t.fiveK.now) rows.push(compareRow('5K-distance runs', 'median time of runs 4.98–5.25 km', t.fiveK.then ? `${fmtDuration(t.fiveK.then.medianSec)}<br><span class="xsmall">${t.fiveK.then.n} runs</span>` : '—', t.fiveK.now ? `${fmtDuration(t.fiveK.now.medianSec)}<br><span class="xsmall faint">${t.fiveK.now.n} run${t.fiveK.now.n > 1 ? 's' : ''}</span>` : '—'));
  if (t.hr) rows.push(compareRow('Average heart rate', t.hr.comparable ? `at a similar pace (${bl(t.hr.band)})` : `${bl(t.hr.band)} — paces differ, so not like-for-like`, `${Math.round(t.hr.then)} bpm`, `${Math.round(t.hr.now)} bpm`));
  if (t.elevation) rows.push(compareRow('Climbing per km', 'median', `${Math.round(t.elevation.then)} m`, `${Math.round(t.elevation.now)} m`));
  if (t.indoor.then != null && t.indoor.now != null && (t.indoor.then > 0 || t.indoor.now > 0)) rows.push(compareRow('Treadmill runs', 'share of runs', `${Math.round(t.indoor.then * 100)}%`, `${Math.round(t.indoor.now * 100)}%`));

  // Encouraging, honest summary
  const lines = [];
  if (f.now != null && f.then) {
    const pct = Math.round((f.now / f.then) * 100);
    lines.push(pct >= 95 ? 'You’re running as often as you used to. That rhythm is the foundation of everything else.' : `You’re running ${f.now.toFixed(1)} times a week — about ${pct}% of your old rhythm, and every week builds on the last.`);
  }
  if (p) {
    const delta = p.now - p.then;
    if (Math.abs(delta) < 5) lines.push(`On ${bl(p.band)}, your typical pace is right where it was.`);
    else if (delta < 0) lines.push(`On ${bl(p.band)}, you’re ${fmtPaceDelta(delta, u)} quicker than before.`);
    else lines.push(`On ${bl(p.band)}, your typical pace is ${fmtPaceDelta(delta, u)} slower than before — completely normal while rebuilding. Consistency comes first; pace follows in its own time.`);
  }
  if (t.hr?.comparable) { const dh = t.hr.now - t.hr.then; lines.push(Math.abs(dh) < 3 ? 'At a similar pace, your heart rate is about the same as before.' : `At a similar pace, your average heart rate is ${Math.round(Math.abs(dh))} bpm ${dh < 0 ? 'lower' : 'higher'} than before.`); }
  return `<div class="compare" role="table" aria-label="Then versus now"><div class="compare-row compare-head" role="row"><div></div><div class="then">Then<br><span style="text-transform:none;letter-spacing:0">${thenLabel}</span></div><div class="now" style="font-weight:400">Now<br><span style="text-transform:none;letter-spacing:0">since ${fmtDayShort(d.comebackStartDn)}</span></div></div>${rows.join('')}</div>
    ${lines.length ? `<div class="panel" style="margin-top:16px">${lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('')}</div>` : ''}
    ${t.notes.length ? `<div class="banner">${icon.info}<div>${t.notes.map(esc).join(' ')}</div></div>` : ''}
    <p class="xsmall faint" style="margin-top:12px">Comparisons use medians of similar runs, never single best efforts. Times shown are actual recorded times — nothing is estimated from longer runs. There’s no deadline to match your past self.</p>`;
}

export const title = () => 'Progress';
export function render(app) {
  const d = app.d, u = app.units;
  const m = d.momentum;
  const startWi = weekIndex(d.comebackStartDn), curWi = weekIndex(d.todayDn);
  const weekBars = [];
  for (let wi = Math.max(startWi, curWi - 25); wi <= curWi; wi++) {
    const rs = d.comebackRuns.filter((r) => weekIndex(r.dn) === wi);
    const paused = d.pausedWeeks.includes(wi);
    weekBars.push({ wi, n: rs.length, dist: rs.reduce((s, r) => s + (r.distanceM || 0), 0), paused });
  }
  const freqSpec = { height: 150, label: 'Runs per week since returning', minMax: d.weeklyGoal,
    bars: weekBars.map((w) => ({ value: w.n, tip: `<b>Week of ${fmtDayShort(weekStartDn(w.wi))}</b><br>${w.n} run${w.n === 1 ? '' : 's'}${w.paused ? ' · paused' : ''}` })),
    xLabels: weekBars.map((w, i) => ({ at: i, text: fmtDayShort(weekStartDn(w.wi)) })), labelSpacing: 70,
    table: { head: ['Week of', 'Runs', `Distance (${distLabel(u)})`], rows: weekBars.map((w) => [fmtDayShort(weekStartDn(w.wi)), String(w.n), fmtDistNum(w.dist, u)]) } };
  const distSpec = { height: 150, label: 'Distance per week since returning',
    bars: weekBars.map((w) => ({ value: Number(fmtDistNum(w.dist, u)), tip: `<b>Week of ${fmtDayShort(weekStartDn(w.wi))}</b><br>${fmtDistNum(w.dist, u)} ${distLabel(u)}` })),
    xLabels: weekBars.map((w, i) => ({ at: i, text: fmtDayShort(weekStartDn(w.wi)) })), labelSpacing: 70 };
  return `<h1 class="large-title">Progress</h1><p class="subtitle">Your routine, and how today compares with before.</p>
    <section class="section"><div class="section-head"><h2 class="section-title">Momentum</h2><button class="link-btn" data-how>How it works</button></div>
      ${m.score == null ? `<div class="panel"><p style="margin:0">${esc(m.reason)}</p><p class="small faint" style="margin:8px 0 0">Momentum measures how well running fits into the routine you chose — not speed or fitness.</p></div>` : `
      <div class="score"><span class="num" data-score>${m.score}</span><span class="of">/ 100</span></div>
      <p class="muted small" style="margin-top:6px">Engagement with your routine over the last four weeks${m.pausedExcluded ? ` · ${m.pausedExcluded} paused week${m.pausedExcluded > 1 ? 's' : ''} left out` : ''}.</p>
      <div style="margin-top:12px">${m.components.map((c) => `<div class="comp"><div><div style="font-weight:500">${esc(c.label)}</div><div class="small faint">${esc(c.detail)}</div></div><div class="small" style="font-variant-numeric:tabular-nums">${Math.round(c.points)} / ${Math.round(c.scaledMax)}</div><div class="bar"><i style="width:${c.ratio * 100}%"></i></div></div>`).join('')}</div>`}
    </section>
    ${d.goal ? `<section class="section"><div class="section-head"><h2 class="section-title">Goal</h2></div><div class="goal-row">${ring(d.goal.fraction)}<div><div style="font-weight:600">${esc(goalTitle(d.journey.goal))}</div><div class="muted small">${esc(goalDescription(d.journey.goal))}</div><div class="small" style="margin-top:2px">${esc(d.goal.label)}</div></div></div></section>` : ''}
    <section class="section"><div class="section-head"><h2 class="section-title">Then vs Now</h2></div>${thenNowSection(d, u)}</section>
    ${d.comebackRuns.length ? `<div class="two-col"><section class="section"><div class="section-head"><h2 class="section-title">Runs per week</h2><span class="small faint">goal ${d.weeklyGoal}</span></div>${barChart(freqSpec)}</section>
    <section class="section"><div class="section-head"><h2 class="section-title">Distance per week</h2><span class="small faint">${distLabel(u)}</span></div>${barChart(distSpec)}</section></div>` : ''}`;
}
export function mount(root, app) {
  root.querySelector('[data-how]').onclick = () => import('./sheets.js').then(({ openSheet }) => openSheet({
    title: 'How Momentum works',
    body: `<p class="muted">A score from 0 to 100 for how well running fits into the routine <i>you</i> chose. It looks at complete weeks in the last 28 days since your comeback began.</p>
      <dl class="kv" style="margin:16px 0"><dt>Weekly goal reached</dt><dd>${MOMENTUM_WEIGHTS.weekly}</dd><dt>Running on your chosen days (or the day after)</dt><dd>${MOMENTUM_WEIGHTS.days}</dd><dt>Weeks with at least one run</dt><dd>${MOMENTUM_WEIGHTS.consistency}</dd><dt>Coming back after a quieter week</dt><dd>${MOMENTUM_WEIGHTS.bounce}</dd></dl>
      <ul class="muted small" style="padding-left:18px"><li>Extra runs, longer runs and faster runs don’t add points — consistency matters, not volume.</li><li>Paused weeks are left out entirely.</li><li>The current week only counts once its goal is met, so an unfinished week never lowers your score.</li><li>If you haven’t chosen preferred days, the other parts are scaled up to 100.</li><li>No score is shown until there are two full weeks to look at.</li></ul>`,
  }));
}
