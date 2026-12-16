// Comeback Journey: the story of the return — then, the break, the first run back, and every week since.
import { icon, esc, uid } from './dom.js';
import { barChart } from './charts.js';
import { achievementGrid, bindAchievementGrid } from './achievementsView.js';
import { goalTitle, goalDescription, GOAL_TYPES } from '../engine/goals.js';
import { fmtDay, fmtDayShort, fmtMonthYear, durationWords, weekIndex, weekStartDn, dateStr } from '../core/dates.js';
import { fmtDist, fmtDistNum, distLabel, fmtPace } from '../core/units.js';
import { PREV_FREQUENCY } from '../engine/comeback.js';
import { bindRunRows } from './runs.js';

const FREQ_TEXT = { '1': 'about once a week', '2': 'twice a week', '3': 'three times a week', '4': 'four or more times a week' };
const LR_TEXT = { lt3m: 'within the last 3 months', '3to6m': '3–6 months ago', '6to12m': '6–12 months ago', '1to2y': '1–2 years ago', gt2y: 'more than 2 years ago' };

export function historyChartSpec(d, u) {
  const runs = d.runs;
  if (!runs.length) return null;
  const useDist = runs.filter((r) => r.distanceM != null).length / runs.length >= 0.7;
  const firstWi = weekIndex(runs[0].dn), lastWi = weekIndex(d.todayDn);
  const monthly = lastWi - firstWi > 110;
  const buckets = [];
  const keyOf = (dn) => (monthly ? dateStr(dn).slice(0, 7) : weekIndex(dn));
  if (monthly) {
    let [y, m] = dateStr(runs[0].dn).split('-').map(Number);
    const end = dateStr(d.todayDn).slice(0, 7);
    for (;;) { const k = `${y}-${String(m).padStart(2, '0')}`; buckets.push({ key: k, startDn: Math.floor(Date.UTC(y, m - 1, 1) / 864e5), runs: 0, dist: 0 }); if (k === end) break; m++; if (m > 12) { m = 1; y++; } }
  } else for (let wi = firstWi; wi <= lastWi; wi++) buckets.push({ key: wi, startDn: weekStartDn(wi), runs: 0, dist: 0 });
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const r of runs) { const b = buckets[idx.get(keyOf(r.dn))]; if (b) { b.runs++; b.dist += r.distanceM || 0; } }
  const startIdx = idx.get(keyOf(d.comebackStartDn));
  const val = (b) => (useDist ? Number(fmtDistNum(b.dist, u, 1)) : b.runs);
  const shades = [];
  if (d.lastBeforeComeback && d.breakDaysLen >= d.settings.breakDays) {
    const a = idx.get(keyOf(d.lastBeforeComeback.dn)) + 1, b = (startIdx ?? buckets.length) - 1;
    if (b >= a) shades.push({ from: a, to: b, label: 'Break' });
  }
  if (d.analysis.state === 'on-break' && !d.comebackRuns.length && d.analysis.lastRunBeforeBreakDn != null) {
    const a = idx.get(keyOf(d.analysis.lastRunBeforeBreakDn)) + 1;
    if (a < buckets.length) shades.push({ from: a, to: buckets.length - 1, label: 'Break' });
  }
  const unit = useDist ? distLabel(u) : 'runs';
  const per = monthly ? 'month' : 'week';
  const label = (b) => (monthly ? fmtMonthYear(b.startDn) : `Week of ${fmtDayShort(b.startDn)}`);
  return {
    height: 190, label: `${useDist ? 'Distance' : 'Runs'} per ${per} across your running history`,
    bars: buckets.map((b, i) => ({ value: val(b), cls: startIdx != null && i >= startIdx ? 'bar-now' : 'bar-then', tip: `<b>${label(b)}</b><br>${b.runs} run${b.runs === 1 ? '' : 's'}${useDist && b.runs ? ` · ${fmtDistNum(b.dist, u)} ${distLabel(u)}` : ''}` })),
    shades, markers: startIdx != null && d.comebackRuns.length ? [{ at: startIdx, label: 'Back' }] : [],
    xLabels: buckets.map((b, i) => ({ at: i, text: monthly ? (dateStr(b.startDn).slice(5, 7) === '01' || i === 0 ? dateStr(b.startDn).slice(0, 4) : '') : fmtMonthYear(b.startDn) })).filter((l) => l.text && (monthly || buckets[l.at - 1] == null || fmtMonthYear(buckets[l.at - 1].startDn) !== l.text)),
    labelSpacing: 64, yFormat: (v) => (useDist ? Math.round(v) : Math.round(v)),
    legend: [{ color: 'var(--bar-muted)', label: 'Before' }, { color: 'var(--accent)', label: 'Since returning' }],
    table: { head: [monthly ? 'Month' : 'Week', 'Runs', useDist ? `Distance (${distLabel(u)})` : ''].filter(Boolean), rows: buckets.filter((b) => b.runs).map((b) => [label(b), String(b.runs), ...(useDist ? [fmtDistNum(b.dist, u)] : [])]) },
    unit,
  };
}

function weeklyMilestones(d, u) {
  const weeks = [];
  const startWi = weekIndex(d.comebackStartDn), curWi = weekIndex(d.todayDn);
  for (let wi = startWi; wi <= curWi; wi++) {
    const rs = d.comebackRuns.filter((r) => weekIndex(r.dn) === wi);
    const ach = d.achievements.filter((a) => a.earned && weekIndex(a.dn) === wi);
    weeks.push({ wi, n: wi - startWi + 1, runs: rs, dist: rs.reduce((s, r) => s + (r.distanceM || 0), 0), ach, paused: d.pausedWeeks.includes(wi) });
  }
  return weeks;
}

export const title = () => 'Journey';
export function render(app) {
  const d = app.d, u = app.units;
  const spec = historyChartSpec(d, u);
  const b = d.baseline, sr = d.selfReported;
  const weeks = weeklyMilestones(d, u);
  const first = d.comebackRuns[0];
  const gp = d.journeyProgress;
  const cur = gp[gp.length - 1];
  const items = [];
  if (b && d.baselineRuns.length) items.push({ cls: 'on', when: `${fmtMonthYear(b.startDn)} – ${fmtMonthYear(b.endDn)}`, what: b.consistent ? 'Your regular running' : 'Your running before the break', detail: `${b.count} runs, about ${b.perWeek.toFixed(1)} a week${b.medianDistM ? `, typically ${fmtDist(b.medianDistM, u)}` : ''}.` });
  else if (sr) items.push({ cls: 'on', when: d.profile.lastRegular ? `Last regular ${LR_TEXT[d.profile.lastRegular]}` : 'Before', what: 'Your regular running', detail: `You ran ${FREQ_TEXT[d.profile.prevFrequency] || 'regularly'}${d.profile.prevDistance ? `, usually ${{ lt3: 'under 3 km', '3to5': '3–5 km', '5to10': '5–10 km', '10plus': '10 km or more' }[d.profile.prevDistance]}` : ''}. (Self-reported.)` });
  if (d.lastBeforeComeback && d.breakDaysLen >= 7) items.push({ cls: 'gap', when: `${fmtDay(d.lastBeforeComeback.dn)} – ${fmtDay(d.comebackStartDn - 1)}`, what: `A break of ${durationWords(d.breakDaysLen)}`, detail: 'No runs recorded. Life happens — what matters is the return.' });
  else if (d.analysis.state === 'on-break' && !first && d.analysis.lastRunBeforeBreakDn != null) items.push({ cls: 'gap', when: `Since ${fmtDay(d.analysis.lastRunBeforeBreakDn)}`, what: `${durationWords(d.analysis.daysSinceLast)} without recorded runs`, detail: 'Your comeback begins with your next run.' });
  if (first) items.push({ cls: 'on', when: fmtDay(first.dn), what: 'First run back', detail: `${first.distanceM != null ? fmtDist(first.distanceM, u) + ' in ' : ''}${Math.round(first.durationSec / 60)} minutes. The hardest step.` });
  else items.push({ cls: 'future', when: 'Next', what: 'Your first run back', detail: 'Any distance, any pace. It all counts.' });
  return `<h1 class="large-title">Your journey</h1><p class="subtitle">${first ? `Back running since ${fmtDay(first.dn)} · week ${d.weekOfComeback}` : 'Every comeback has a first step.'}</p>
    ${spec ? `<section class="section"><div class="section-head"><h2 class="section-title">Then, the break, and now</h2><span class="small faint">${spec.unit} per ${spec.bars.length > 0 && spec.label.includes('month') ? 'month' : 'week'}</span></div>${barChart(spec)}</section>` : ''}
    <section class="section"><div class="section-head"><h2 class="section-title">The story so far</h2></div>
      <ol class="timeline">${items.map((i) => `<li class="${i.cls}"><div class="when">${esc(i.when)}</div><div class="what">${esc(i.what)}</div><div class="detail">${esc(i.detail)}</div></li>`).join('')}
      ${weeks.slice(-10).map((w) => `<li class="${w.runs.length ? 'on' : ''}"><div class="when">Week ${w.n} · ${fmtDayShort(weekStartDn(w.wi))}</div><div class="what">${w.paused ? 'Paused week' : w.runs.length ? `${w.runs.length} run${w.runs.length > 1 ? 's' : ''}${w.dist ? ` · ${fmtDist(w.dist, u)}` : ''}` : w.wi === weekIndex(d.todayDn) ? 'This week' : 'A quieter week'}</div>${w.ach.length ? `<div class="detail accent">${w.ach.map((a) => esc(a.title)).join(' · ')}</div>` : ''}</li>`).join('')}
      ${cur ? `<li class="${cur.progress?.achievedDn != null ? 'on' : 'future'}"><div class="when">${cur.progress?.achievedDn != null ? fmtDay(cur.progress.achievedDn) : 'Goal'}</div><div class="what">${esc(goalTitle(cur.journey.goal))}</div><div class="detail">${esc(cur.progress?.label || '')}${cur.progress?.achievedDn != null ? ' — achieved!' : ''}</div></li>` : ''}
      </ol>
      ${weeks.length > 10 ? `<p class="small faint">Showing the latest 10 of ${weeks.length} weeks.</p>` : ''}
      ${cur?.progress?.achievedDn != null ? `<div class="focus" style="margin-top:8px"><div class="eyebrow">Goal achieved</div><h2>Ready for what’s next?</h2><p class="muted">Start a new journey — your comeback and its achievements stay right here.</p><button class="btn btn-primary btn-block" style="margin-top:12px" data-new-journey>Start a new journey</button></div>` : ''}
    </section>
    <section class="section"><div class="section-head"><h2 class="section-title">Achievements</h2><span class="small faint">${d.achievements.filter((a) => a.earned).length} of ${d.achievements.length}</span></div>${achievementGrid(d.achievements)}</section>
    ${gp.length > 1 ? `<section class="section"><div class="section-head"><h2 class="section-title">Journeys</h2></div><div class="list">${gp.slice().reverse().map((j, i) => `<div class="list-row"><span class="ic">${icon.flag}</span><div class="grow"><div class="t">${esc(goalTitle(j.journey.goal))}${i === 0 ? ' <span class="tag accent">Current</span>' : ''}</div><div class="s">From ${fmtDay(j.journey.startDn)} · ${j.runs.length} runs · ${esc(j.progress?.label || '')}${j.progress?.achievedDn != null ? ` · achieved ${fmtDay(j.progress.achievedDn)}` : ''}</div></div></div>`).join('')}</div></section>` : ''}
    <section class="section"><div class="list"><button class="list-row" data-all-runs><span class="ic">${icon.run}</span><div class="grow"><div class="t">All runs</div><div class="s">${d.runs.length} recorded · add reflections or edit logged runs</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button>
      <button class="list-row" data-new-journey><span class="ic">${icon.sparkle}</span><div class="grow"><div class="t">Start a new journey</div><div class="s">Maintain, run more consistently, 5K, 10K or your own challenge</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button></div></section>`;
}
export function mount(root, app) {
  bindAchievementGrid(root, app);
  root.querySelector('[data-all-runs]').onclick = () => app.push('runs');
  root.querySelectorAll('[data-new-journey]').forEach((b) => b.onclick = () => app.push('newJourney'));
  bindRunRows(root, app);
}

const NEXT_GOALS = {
  maintain: { type: 'maintain', perWeek: 2, weeks: 8, s: 'Keep your current rhythm going' },
  consistency: { type: 'consistency', perWeek: 3, weeks: 8, s: 'Add a little more regularity' },
  fiveK: { type: 'fiveK', s: 'Complete a 5 km run' },
  tenK: { type: 'tenK', s: 'Build gradually towards 10 km' },
  custom: { type: 'custom', metric: 'runs', target: 20, s: 'Your own number of runs or kilometres' },
};
const NewJourneyPage = {
  title: () => 'New journey',
  render(app) {
    return `<h1 class="large-title">Start a new journey</h1><p class="subtitle">Your previous journeys and achievements are kept. The new one starts today.</p>
      <div class="choice-list" style="margin-top:20px">${Object.entries(NEXT_GOALS).map(([k, g]) => `<button class="choice" data-g="${k}" aria-pressed="false"><div class="grow"><div>${k === 'consistency' ? 'Run more consistently' : GOAL_TYPES[g.type].label}</div><div class="s">${g.s}</div></div></button>`).join('')}</div>
      <div data-params style="margin-top:18px"></div>
      <button class="btn btn-primary btn-block" data-start disabled style="margin-top:12px">Start journey</button>`;
  },
  mount(root, app) {
    let pick = null;
    const params = root.querySelector('[data-params]');
    root.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => {
      pick = { ...NEXT_GOALS[b.dataset.g] }; delete pick.s;
      root.querySelectorAll('[data-g]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      root.querySelector('[data-start]').disabled = false;
      params.innerHTML = pick.perWeek ? `<div class="input-row"><div class="field"><label for="pw">Runs per week</label><input class="input" id="pw" type="number" min="1" max="7" value="${pick.perWeek}"></div><div class="field"><label for="wk">Weeks</label><input class="input" id="wk" type="number" min="1" max="52" value="${pick.weeks}"></div></div>`
        : pick.type === 'custom' ? `<div class="field"><label for="ct">Name your challenge</label><input class="input" id="ct" maxlength="40" placeholder="e.g. 100 km before summer"></div><div class="input-row"><div class="field"><label for="cn">Target</label><input class="input" id="cn" type="number" min="1" value="20"></div><div class="field"><label for="cm">Measured in</label><select class="input" id="cm"><option value="runs">Runs</option><option value="distance">Kilometres</option></select></div></div>` : '';
    });
    root.querySelector('[data-start]').onclick = async () => {
      if (!pick) return;
      if (pick.perWeek) { pick.perWeek = Math.min(7, Math.max(1, Number(root.querySelector('#pw').value) || 2)); pick.weeks = Math.min(52, Math.max(1, Number(root.querySelector('#wk').value) || 8)); }
      if (pick.type === 'custom') { pick.title = root.querySelector('#ct').value.trim() || null; pick.target = Math.max(1, Number(root.querySelector('#cn').value) || 1); pick.metric = root.querySelector('#cm').value; }
      const journeys = [...(app.kv.journeys || []), { id: uid('j-'), startDn: app.d.todayDn, goal: pick, createdAt: Date.now() }];
      if (pick.perWeek) await app.updateProfile({ weeklyGoal: pick.perWeek }, { render: false });
      await app.setKV('journeys', journeys, { render: false });
      app.stack = []; app.go('journey'); app.toast('New journey started');
    };
  },
};
export const pages = { newJourney: NewJourneyPage };
