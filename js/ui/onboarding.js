// Short onboarding. Imported history answers the "how did you used to run" questions for the user.
import { brand, icon, esc, uid } from './dom.js';
import { mountImporter, mountHealthConnect, HOW_TO_EXPORT, PRIVACY_NOTE, HEALTH_PRIVACY_NOTE } from './importView.js';
import { healthKitAvailable } from '../native/health.js';
import { WEEKDAYS_SHORT, fmtDay, durationWords, dateStr, dayNum, isValidDateStr } from '../core/dates.js';
import { fmtDist, fmtPace } from '../core/units.js';
import { DEFAULT_AVAILABILITY } from '../engine/planner.js';
import { GOAL_TYPES } from '../engine/goals.js';
import { buildDemo } from '../demo/demoData.js';

export const BARRIERS = { motivation: 'Motivation', time: 'Lack of time', work: 'Work commitments', family: 'Family commitments', routine: 'Lost my routine', injury: 'Injury or illness', confidence: 'Confidence', other: 'Something else' };
const LAST_REGULAR = { lt3m: 'Within the last 3 months', '3to6m': '3–6 months ago', '6to12m': '6–12 months ago', '1to2y': '1–2 years ago', gt2y: 'More than 2 years ago' };
const FREQ = { '1': 'About once a week', '2': 'Twice a week', '3': 'Three times a week', '4': 'Four or more times a week' };
const DIST = { lt3: 'Under 3 km', '3to5': '3–5 km', '5to10': '5–10 km', '10plus': '10 km or more' };

let ob = null;
const fresh = () => ({ step: 'welcome', name: '', dataMode: null, imported: null, lastRegular: null, prevFrequency: null, prevDistance: null, startedAgain: null, startDate: null,
  barriers: [], preferredDays: [], weeklyGoal: 2, sessionMinutes: 30, goalType: 'consistency', goalWeeks: 8, customTarget: 20, customMetric: 'runs', customTitle: '', units: 'km', history: [] });

function flow() {
  const s = ['welcome', 'name', 'data'];
  if (ob.dataMode === 'import') s.push('import', 'detected');
  else s.push('lastRegular', 'frequency', 'distance', 'restarted');
  s.push('barriers', 'days', 'time', 'goal', 'ready');
  return s;
}

export function renderOnboarding(root, app) {
  if (!ob) ob = fresh();
  const steps = flow();
  const idx = steps.indexOf(ob.step);
  const pct = Math.round((idx / (steps.length - 1)) * 100);
  const S = STEPS[ob.step];
  root.innerHTML = `<div class="ob">
    ${ob.step === 'welcome' ? '' : `<div class="ob-top"><button class="icon-btn" data-prev aria-label="Back">${icon.back}</button><div class="ob-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div><span style="width:44px"></span></div>`}
    <div class="ob-body">${S.render(app)}</div>
    <div class="ob-foot">${S.foot ? S.foot(app) : `<button class="btn btn-primary btn-block" data-next ${S.valid && !S.valid() ? 'disabled' : ''}>Continue</button>`}</div>
  </div>`;
  const next = () => {
    if (S.valid && !S.valid()) return;
    S.save?.(root);
    ob.history.push(ob.step);
    ob.step = steps[steps.indexOf(ob.step) + 1] || flow()[flow().indexOf(ob.step) + 1];
    renderOnboarding(root, app);
    scrollTo(0, 0);
  };
  root.querySelector('[data-prev]')?.addEventListener('click', () => { ob.step = ob.history.pop() || 'welcome'; renderOnboarding(root, app); });
  root.querySelector('[data-next]')?.addEventListener('click', next);
  const refreshNext = () => { const b = root.querySelector('[data-next]'); if (b && S.valid) b.disabled = !S.valid(); };
  S.mount?.(root, app, { next, refreshNext, rerender: () => renderOnboarding(root, app) });
}

const chips = (map, selected, attr, multi = true) => `<div class="chips">${Object.entries(map).map(([k, v]) => `<button class="chip" data-${attr}="${k}" aria-pressed="${multi ? selected.includes(k) : selected === k}">${esc(v)}</button>`).join('')}</div>`;
const choices = (map, selected, attr, sub = {}) => `<div class="choice-list" role="list">${Object.entries(map).map(([k, v]) => `<button class="choice" data-${attr}="${k}" aria-pressed="${selected === k}"><div class="grow"><div>${esc(v)}</div>${sub[k] ? `<div class="s">${esc(sub[k])}</div>` : ''}</div></button>`).join('')}</div>`;
function bindSingle(root, attr, key, ctx, autoNext = true) {
  root.querySelectorAll(`[data-${attr}]`).forEach((b) => b.addEventListener('click', () => {
    ob[key] = b.dataset[attr];
    root.querySelectorAll(`[data-${attr}]`).forEach((x) => x.setAttribute('aria-pressed', x === b));
    ctx.refreshNext();
    if (autoNext) setTimeout(ctx.next, 180);
  }));
}

const STEPS = {
  welcome: {
    render: () => `<div class="welcome">${brand('xl')}<p class="tagline">Other running apps help you become a better runner. <span class="accent">Runback helps you become a runner again.</span></p><p class="muted">A calm place to restart, find time to run, and see how far you’ve come. Everything stays on this device.</p></div>`,
    foot: () => `<button class="btn btn-primary btn-block" data-next>Get started</button><button class="btn btn-ghost btn-block" data-demo>Explore with demo data</button><button class="link-btn" data-restore style="justify-self:center">Restore from a backup</button><input type="file" accept=".json,application/json" data-restore-file hidden>`,
    mount: (root, app) => {
      root.querySelector('[data-demo]').addEventListener('click', async () => {
        await app.switchMode('demo');
        if (!app.kv.profile?.onboarded) { const demo = buildDemo(app.d.todayDn); await app.store.replaceAll(demo); await app.reloadAll(); }
        ob = null;
      });
      const fileIn = root.querySelector('[data-restore-file]');
      root.querySelector('[data-restore]').onclick = () => fileIn.click();
      fileIn.onchange = async () => {
        const f = fileIn.files[0]; if (!f) return;
        try {
          const { parseBackup } = await import('./settings.js');
          const parsed = parseBackup(await f.text());
          await app.store.replaceAll(parsed); ob = null; await app.reloadAll();
          app.toast(`Restored ${parsed.workouts.length} runs`);
        } catch (e) { app.toast(e.message); }
      };
    },
  },
  name: {
    render: () => `<h1>What should we call you?</h1><p class="lead">Just a first name is fine.</p><input class="input" data-name maxlength="40" autocomplete="given-name" placeholder="Your name" value="${esc(ob.name)}" autofocus aria-label="Your name">`,
    valid: () => ob.name.trim().length > 0,
    mount: (root, app, ctx) => { const i = root.querySelector('[data-name]'); i.focus(); i.addEventListener('input', () => { ob.name = i.value; ctx.refreshNext(); }); i.addEventListener('keydown', (e) => e.key === 'Enter' && ctx.next()); },
  },
  data: {
    render: () => { const hk = healthKitAvailable(); return `<h1>Bring your running history?</h1><p class="lead">If you used an iPhone or Apple Watch to record runs, Runback can read ${hk ? 'them from Apple Health' : 'your Apple Health export'} to understand your past running — and skip several questions.</p>
      <div class="choice-list"><button class="choice" data-mode="import" aria-pressed="${ob.dataMode === 'import'}"><span class="ic">${icon.heart}</span><div class="grow"><div>${hk ? 'Connect Apple Health' : 'Import Apple Health data'}</div><div class="s">${hk ? 'New runs appear automatically. Stays on this iPhone.' : 'Processed on this device. Nothing is uploaded.'}</div></div></button>
      <button class="choice" data-mode="manual" aria-pressed="${ob.dataMode === 'manual'}"><span class="ic">${icon.edit}</span><div class="grow"><div>Continue without ${hk ? 'connecting' : 'importing'}</div><div class="s">Answer a few quick questions and log runs yourself. You can ${hk ? 'connect' : 'import'} later.</div></div></button></div>`; },
    valid: () => !!ob.dataMode,
    mount: (root, app, ctx) => root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { ob.dataMode = b.dataset.mode; ctx.rerender(); setTimeout(() => root.querySelector('[data-next]')?.click(), 150); })),
  },
  import: {
    render: () => (healthKitAvailable()
      ? `<h1>Connect Apple Health</h1>${HEALTH_PRIVACY_NOTE}<div style="margin-top:18px" data-health></div>`
      : `<h1>Import Apple Health</h1>${PRIVACY_NOTE}<details style="margin:18px 0"><summary class="link-btn" style="list-style:none">How do I export from my iPhone?</summary>${HOW_TO_EXPORT}</details><div data-importer></div>`),
    valid: () => !!ob.imported,
    foot: () => `<button class="btn btn-primary btn-block" data-next ${ob.imported ? '' : 'disabled'}>Continue</button><button class="btn btn-ghost btn-block" data-skip>Continue without ${healthKitAvailable() ? 'connecting' : 'importing'}</button>`,
    mount: (root, app, ctx) => {
      const onDone = (rec) => { ob.imported = rec; ctx.refreshNext(); };
      if (healthKitAvailable()) mountHealthConnect(root.querySelector('[data-health]'), app, { onDone });
      else mountImporter(root.querySelector('[data-importer]'), app, { onDone });
      root.querySelector('[data-skip]').onclick = () => { ob.dataMode = 'manual'; ob.step = 'lastRegular'; ctx.rerender(); };
    },
  },
  detected: {
    render: (app) => {
      const d = app.d, a = d.analysis, u = ob.units;
      if (!d.runs.length) return `<h1>No runs found</h1><p class="lead">That export didn’t contain any running workouts. No problem — we’ll start fresh, and you can log runs as you go.</p>`;
      const reg = a.lastRegular;
      const start = ob.startDate ?? a.suggestedStartDn ?? d.todayDn;
      const story = {
        'on-break': `Your last recorded run was ${durationWords(a.daysSinceLast)} ago. Your comeback starts with your next run.`,
        returning: `It looks like you’ve already started again — welcome back. Your first run back appears to be ${fmtDay(a.firstRunBackDn)}, after ${durationWords(a.breakLengthDays)} without recorded runs.`,
        continuous: 'You’ve been running fairly steadily, with no long gap we can see. You can still set a starting point for a fresh comeback.',
        'limited-history': `Your recorded running starts on ${fmtDay(a.firstRunBackDn)}, so we can’t see what came before. We’ll treat that as the start of your comeback unless you choose otherwise.`,
      }[a.state] || '';
      return `<h1>Here’s what we found</h1><p class="lead">${d.runs.length} runs between ${fmtDay(d.runs[0].dn)} and ${fmtDay(d.runs[d.runs.length - 1].dn)}.</p>
        ${reg ? `<div class="panel"><div class="section-title" style="margin-bottom:10px">${reg.consistent ? 'Your last regular running' : 'Your most recent running before the gap'}</div>
          <div style="font-weight:600">${fmtDay(reg.startDn, { month: 'short', year: 'numeric' })} – ${fmtDay(reg.endDn, { month: 'short', year: 'numeric' })}</div>
          <div class="stats" style="margin-top:12px"><div class="stat"><div class="v">${reg.perWeek.toFixed(1)}</div><div class="l">runs a week</div></div><div class="stat"><div class="v">${reg.medianDistM ? fmtDist(reg.medianDistM, u).replace(/ (km|mi)/, '<small>$1</small>') : '—'}</div><div class="l">typical run</div></div><div class="stat"><div class="v" style="font-size:22px;padding-top:6px">${reg.medianPace ? fmtPace(reg.medianPace, u) : '—'}</div><div class="l">typical pace</div></div></div></div>` : ''}
        <p style="margin-top:18px">${story}</p>
        <p class="small faint">Gaps only mean no runs were recorded — not necessarily that you stopped. Adjust anything that doesn’t look right.</p>
        <div class="field" style="margin-top:18px"><label for="ob-start">Comeback start date</label><input class="input" type="date" id="ob-start" value="${dateStr(start)}" max="${dateStr(d.todayDn)}"></div>`;
    },
    save: (root) => { const v = root.querySelector('#ob-start')?.value; if (v && isValidDateStr(v)) ob.startDate = dayNum(v); },
  },
  lastRegular: {
    render: () => `<h1>When did you last run regularly?</h1><p class="lead">Roughly is fine.</p>${choices(LAST_REGULAR, ob.lastRegular, 'lr')}`,
    valid: () => !!ob.lastRegular, mount: (root, app, ctx) => bindSingle(root, 'lr', 'lastRegular', ctx),
  },
  frequency: {
    render: () => `<h1>How often did you run back then?</h1>${choices(FREQ, ob.prevFrequency, 'fq')}`,
    valid: () => !!ob.prevFrequency, mount: (root, app, ctx) => bindSingle(root, 'fq', 'prevFrequency', ctx),
  },
  distance: {
    render: () => `<h1>How far did you usually run?</h1>${choices(DIST, ob.prevDistance, 'ds')}`,
    valid: () => !!ob.prevDistance, mount: (root, app, ctx) => bindSingle(root, 'ds', 'prevDistance', ctx),
  },
  restarted: {
    render: (app) => `<h1>Have you been for a run yet?</h1><p class="lead">Your comeback can start today, or from a run you’ve already done.</p>
      ${choices({ no: 'Not yet — I’m starting now', yes: 'Yes, I’ve started again' }, ob.startedAgain, 'sa')}
      ${ob.startedAgain === 'yes' ? `<div class="field" style="margin-top:18px"><label for="ob-start">Date of your first run back</label><input class="input" type="date" id="ob-start" value="${dateStr(ob.startDate ?? app.d.todayDn)}" max="${dateStr(app.d.todayDn)}"></div><p class="small faint">You can log that run, and any since, once you’re set up.</p>` : ''}`,
    valid: () => !!ob.startedAgain,
    mount: (root, app, ctx) => root.querySelectorAll('[data-sa]').forEach((b) => b.addEventListener('click', () => { ob.startedAgain = b.dataset.sa; if (ob.startedAgain === 'no') { ob.startDate = null; ctx.next(); } else ctx.rerender(); })),
    save: (root) => { const v = root.querySelector('#ob-start')?.value; if (ob.startedAgain === 'yes' && v && isValidDateStr(v)) ob.startDate = dayNum(v); },
  },
  barriers: {
    render: () => `<h1>What’s made running harder lately?</h1><p class="lead">Choose any that apply. This helps Runback focus on what matters to you.</p>${chips(BARRIERS, ob.barriers, 'br')}`,
    mount: (root) => root.querySelectorAll('[data-br]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.br; ob.barriers = ob.barriers.includes(k) ? ob.barriers.filter((x) => x !== k) : [...ob.barriers, k]; b.setAttribute('aria-pressed', ob.barriers.includes(k)); })),
  },
  days: {
    render: () => `<h1>Which days suit you best?</h1><p class="lead">Pick your preferred running days. They’re a guide, not a rule.</p><div class="chips days">${WEEKDAYS_SHORT.map((d, i) => `<button class="chip" data-day="${i}" aria-pressed="${ob.preferredDays.includes(i)}">${d}</button>`).join('')}</div>`,
    valid: () => ob.preferredDays.length > 0,
    mount: (root, app, ctx) => root.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { const k = Number(b.dataset.day); ob.preferredDays = ob.preferredDays.includes(k) ? ob.preferredDays.filter((x) => x !== k) : [...ob.preferredDays, k].sort(); b.setAttribute('aria-pressed', ob.preferredDays.includes(k)); ctx.refreshNext(); })),
  },
  time: {
    render: () => `<h1>How much time can you realistically give it?</h1><p class="lead">Be kind to yourself — small and steady works best.</p>
      <div class="field"><div class="label">Runs per week</div><div class="chips">${[1, 2, 3, 4].map((n) => `<button class="chip" data-wg="${n}" aria-pressed="${ob.weeklyGoal === n}">${n}</button>`).join('')}</div></div>
      <div class="field"><div class="label">Time per run</div><div class="chips">${[15, 20, 30, 45, 60].map((n) => `<button class="chip" data-sm="${n}" aria-pressed="${ob.sessionMinutes === n}">${n} min</button>`).join('')}</div></div>
      <p class="muted small">That’s about ${ob.weeklyGoal * ob.sessionMinutes} minutes a week.</p>`,
    mount: (root, app, ctx) => {
      root.querySelectorAll('[data-wg]').forEach((b) => b.addEventListener('click', () => { ob.weeklyGoal = Number(b.dataset.wg); ctx.rerender(); }));
      root.querySelectorAll('[data-sm]').forEach((b) => b.addEventListener('click', () => { ob.sessionMinutes = Number(b.dataset.sm); ctx.rerender(); }));
    },
  },
  goal: {
    render: () => {
      const opts = { consistency: `${ob.weeklyGoal} run${ob.weeklyGoal > 1 ? 's' : ''} a week, for a set number of weeks`, fiveK: 'Build back up to a 5 km run', tenK: 'Build gradually towards 10 km', custom: 'Set your own number of runs or kilometres' };
      return `<h1>What would you like to achieve?</h1><p class="lead">One goal for this comeback. You can change it later.</p>
      <div class="choice-list">${Object.entries(opts).map(([k, s]) => `<button class="choice" data-goal="${k}" aria-pressed="${ob.goalType === k}"><div class="grow"><div>${GOAL_TYPES[k].label}</div><div class="s">${s}</div></div></button>`).join('')}</div>
      ${ob.goalType === 'consistency' ? `<div class="field" style="margin-top:18px"><div class="label">For how many weeks?</div><div class="chips">${[4, 6, 8, 12].map((n) => `<button class="chip" data-gw="${n}" aria-pressed="${ob.goalWeeks === n}">${n} weeks</button>`).join('')}</div><p class="small faint" style="margin-top:8px">Weeks don’t need to be in a row.</p></div>` : ''}
      ${ob.goalType === 'custom' ? `<div class="field" style="margin-top:18px"><label for="ob-ct">Name your challenge</label><input class="input" id="ob-ct" maxlength="40" placeholder="e.g. 20 runs before spring" value="${esc(ob.customTitle)}"></div><div class="input-row"><div class="field"><label for="ob-cn">Target</label><input class="input" id="ob-cn" type="number" min="1" max="5000" inputmode="numeric" value="${ob.customTarget}"></div><div class="field"><label for="ob-cm">Measured in</label><select class="input" id="ob-cm"><option value="runs" ${ob.customMetric === 'runs' ? 'selected' : ''}>Runs</option><option value="distance" ${ob.customMetric === 'distance' ? 'selected' : ''}>Kilometres</option></select></div></div>` : ''}`;
    },
    mount: (root, app, ctx) => {
      root.querySelectorAll('[data-goal]').forEach((b) => b.addEventListener('click', () => { STEPS.goal.save(root); ob.goalType = b.dataset.goal; ctx.rerender(); }));
      root.querySelectorAll('[data-gw]').forEach((b) => b.addEventListener('click', () => { ob.goalWeeks = Number(b.dataset.gw); ctx.rerender(); }));
    },
    valid: () => ob.goalType !== 'custom' || ob.customTarget > 0,
    save: (root) => {
      if (root.querySelector('#ob-ct')) { ob.customTitle = root.querySelector('#ob-ct').value.trim(); ob.customTarget = Math.max(1, Number(root.querySelector('#ob-cn').value) || 0); ob.customMetric = root.querySelector('#ob-cm').value; }
    },
  },
  ready: {
    render: () => `<div class="welcome" style="min-height:50dvh"><div style="color:var(--accent-ink)">${icon.sparkle.replace('<svg', '<svg style="width:44px;height:44px"')}</div><h1>You’re all set, ${esc(ob.name.trim())}.</h1><p class="lead">No pressure, no catching up. Just the next run, whenever it fits.</p></div>`,
    foot: () => `<button class="btn btn-primary btn-block" data-finish>Start my comeback</button>`,
    mount: (root, app) => root.querySelector('[data-finish]').addEventListener('click', () => finish(app)),
  },
};

async function finish(app) {
  const d = app.d;
  const startDn = ob.startDate ?? (ob.dataMode === 'import' ? d.analysis.suggestedStartDn : null) ?? d.todayDn;
  const goal = ob.goalType === 'consistency' ? { type: 'consistency', perWeek: ob.weeklyGoal, weeks: ob.goalWeeks }
    : ob.goalType === 'custom' ? { type: 'custom', metric: ob.customMetric, target: ob.customTarget, title: ob.customTitle || null }
    : { type: ob.goalType };
  await app.setKV('availability', { ...DEFAULT_AVAILABILITY, sessionMinutes: ob.sessionMinutes }, { render: false });
  await app.setKV('journeys', [{ id: uid('j-'), startDn, goal, createdAt: Date.now() }], { render: false });
  await app.setKV('settings', { breakDays: 28, ...(app.kv.settings || {}) }, { render: false });
  const profile = {
    name: ob.name.trim(), units: ob.units, theme: app.kv.profile?.theme || 'dark', onboarded: true, onboardedAt: Date.now(), dataMode: ob.dataMode,
    lastRegular: ob.lastRegular, prevFrequency: ob.prevFrequency, prevDistance: ob.prevDistance,
    barriers: ob.barriers, preferredDays: ob.preferredDays, weeklyGoal: ob.weeklyGoal, sessionMinutes: ob.sessionMinutes,
  };
  ob = null;
  app.tab = 'today';
  await app.setKV('profile', profile);
}
export function resetOnboarding() { ob = null; }
