// Today: "What should I focus on today?" — one clear focus, one clear action.
import { icon, esc } from './dom.js';
import { ring } from './charts.js';
import { openLogRun } from './runs.js';
import { confirmSheet } from './sheets.js';
import { getSuggestions, addPlan, dismissSuggestion, openLetGo, openReschedule, findNext } from './plannerView.js';
import { slotLabel, freeText } from '../engine/planner.js';
import { goalTitle } from '../engine/goals.js';
import { WEEKDAYS, WEEKDAYS_SHORT, weekday, weekIndex, weekStartDn, relativeDay, minutesToHHMM, fmtDay, dayNum, durationWords } from '../core/dates.js';
import { fmtDist, fmtDistNum, distLabel, fmtMinutes } from '../core/units.js';
import { preRunPlaylist, openPlaylist } from '../music.js';
import { healthKitAvailable } from '../native/health.js';
import { syncedAgo } from '../import/healthSync.js';
import { pendingCheckIn } from '../engine/checkin.js';
import { lastRun, lastRunLabel, logSameAsLast } from './runs.js';
import { todayDn as dnOf, dateStr } from '../core/dates.js';

/** A recent planned/usual run day with nothing logged. Not asked when Apple Health sync fills the gaps. */
function checkIn(app) {
  const d = app.d;
  if (app.kv.healthSync?.connected) return null;
  const at = d.profile.onboardedAt;
  return pendingCheckIn({ runs: d.runs, plans: d.plans, preferredDays: d.preferredDays, checkins: app.kv.checkins || {}, todayDn: d.todayDn, sinceDn: at ? dnOf(new Date(at)) : -Infinity });
}

function greeting(min) { return min < 12 * 60 ? 'Good morning' : min < 18 * 60 ? 'Good afternoon' : 'Good evening'; }

function focus(app) {
  const d = app.d;
  const today = d.todayDn;
  const ranToday = d.runs.filter((r) => r.dn === today);
  const planToday = d.plans.find((p) => p.dn === today && p.status === 'planned');
  const unresolved = d.plans.filter((p) => p.status === 'unresolved').sort((a, b) => b.dn - a.dn)[0];
  const upcoming = d.plans.filter((p) => p.status === 'planned' && p.dn > today).sort((a, b) => a.dn - b.dn || a.start - b.start)[0];
  const paused = d.pausedWeeks.includes(weekIndex(today));
  if (ranToday.length) {
    const r = ranToday[ranToday.length - 1];
    return { kind: 'done', eyebrow: 'Today', title: 'Run done. Nicely done.', text: `${r.distanceM != null ? fmtDist(r.distanceM, app.units) + ' · ' : ''}${fmtMinutes(r.durationSec)}${upcoming ? `. Next up: ${relativeDay(upcoming.dn, today)} at ${minutesToHHMM(upcoming.start)}.` : '. Rest and recovery are part of the plan.'}`, run: r };
  }
  if (planToday) return { kind: 'plan', eyebrow: 'Today’s run', title: `${planToday.end - planToday.start} minutes at ${minutesToHHMM(planToday.start)}`, text: planToday.context ? `${planToday.context[0].toUpperCase()}${planToday.context.slice(1)}. Easy pace is perfect.` : 'Easy pace is perfect.', plan: planToday };
  // While the check-in is asking whether that planned run happened, don't also call it missed.
  if (unresolved && checkIn(app)?.planId !== unresolved.id) {
    const next = findNext(app, today);
    return { kind: 'unresolved', eyebrow: 'No problem', title: `${WEEKDAYS[weekday(unresolved.dn)]}’s run didn’t fit`, text: next ? `Another opportunity: ${relativeDay(next.dn, today)}, ${slotLabel(next)} (${next.context}).` : 'Let’s find another time that suits you.', plan: unresolved, next };
  }
  if (paused) return { kind: 'paused', eyebrow: 'This week', title: 'Paused — and that’s fine', text: 'Rest, recover, enjoy the break. Your Momentum Score won’t be affected.' };
  const { suggestions } = getSuggestions(app, 7);
  const sToday = suggestions.find((c) => c.dn === today);
  const thisWeek = d.totals.thisWeek;
  if (sToday && thisWeek < d.weeklyGoal) return { kind: 'suggest', eyebrow: 'An opportunity today', title: `${sToday.session} minutes, ${sToday.context}`, text: `${slotLabel(sToday)} · ${freeText(sToday)}${sToday.reasons[0] ? ` · ${sToday.reasons[0]}` : ''}.`, cand: sToday };
  const nextS = upcoming || suggestions[0];
  if (thisWeek >= d.weeklyGoal) return { kind: 'rest', eyebrow: 'Today', title: 'Weekly goal met — enjoy the rest', text: nextS ? `Next: ${relativeDay(nextS.dn, today)} at ${minutesToHHMM(nextS.start)}.` : 'Anything more this week is a bonus.' };
  return { kind: 'rest', eyebrow: 'Today', title: 'A rest day', text: upcoming ? `Your next run is ${relativeDay(upcoming.dn, today).toLowerCase()} at ${minutesToHHMM(upcoming.start)}.` : nextS ? `Your next good window: ${relativeDay(nextS.dn, today)}, ${slotLabel(nextS)}.` : 'Set your availability and Runback will find time for your next run.', cand: !upcoming ? nextS : null };
}

export const title = () => 'Today';
export function render(app) {
  const d = app.d, u = app.units, name = d.profile.name || '';
  const f = focus(app);
  const ci = checkIn(app), last = ci ? lastRun(app) : null;
  const msg = d.messages[0];
  const goalP = d.goal;
  const curWi = weekIndex(d.todayDn), ws = weekStartDn(curWi);
  const imports = (app.kv.imports || []);
  const lastImport = imports[imports.length - 1];
  const sinceText = d.totals.runs ? `Week ${d.weekOfJourney} ${d.journeys.length > 1 ? `· ${esc(goalTitle(d.journey.goal))}` : 'of your comeback'}` : 'Your comeback starts here';
  const upcoming = d.plans.filter((p) => p.status === 'planned' && p.dn > d.todayDn).sort((a, b) => a.dn - b.dn || a.start - b.start).slice(0, 2);
  const earned = d.achievements.filter((a) => a.earned).sort((a, b) => b.dn - a.dn).slice(0, 2);
  const pl = preRunPlaylist(app);
  const actions = {
    plan: `<button class="btn btn-secondary btn-sm" data-plan-move>Move it</button><button class="btn btn-ghost btn-sm" data-plan-letgo>Can’t make it</button>`,
    unresolved: `${f.next ? '<button class="btn btn-secondary btn-sm" data-plan-next>Plan that</button>' : ''}<button class="btn btn-ghost btn-sm" data-plan-letgo>Other options</button>`,
    suggest: `<button class="btn btn-secondary btn-sm" data-accept>Add to plan</button><button class="btn btn-ghost btn-sm" data-dismiss>Not today</button>`,
    done: `<button class="btn btn-secondary btn-sm" data-run-edit>${icon.edit} ${f.run?.source === 'manual' ? 'Edit' : 'Details'}</button><button class="btn btn-ghost btn-sm" style="color:var(--text-2)" data-run-del>${icon.trash} Delete</button>`,
    rest: f.cand ? `<button class="btn btn-secondary btn-sm" data-accept>Plan it</button>` : '',
  }[f.kind] || '';
  const nextOf = (dn) => d.runDays.has(dn);

  return `
    <h1 class="large-title">${greeting(d.nowMinutes)}${name ? `, ${esc(name)}` : ''}</h1>
    <p class="subtitle">${sinceText}</p>
    ${healthKitAvailable() && app.mode !== 'demo' && app.kv.healthSync?.connected ? (() => { const hs = app.kv.healthSync; return `<div class="data-status"><span class="dot ${hs?.connected ? '' : 'off'}"></span>${hs?.connected ? `Apple Health · synced ${syncedAgo(hs.lastAt)}` : 'Manual logging'}</div>`; })() : `<div class="data-status"><span class="dot ${lastImport ? '' : 'off'}"></span>${lastImport ? (lastImport.demo ? 'Demo data · fictional' : `Apple Health import · updated ${new Date(lastImport.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`) : 'Manual logging'}${d.analysis.dataStale && lastImport && !lastImport.demo ? ` · <button class="link-btn" style="padding:0;min-height:0;font-size:inherit" data-import>Import newer data</button>` : ''}</div>`}

    ${ci ? `<section class="section checkin" style="margin-top:22px" aria-label="Check-in" data-checkin><div class="panel"><div class="eyebrow">Quick check-in</div><h2 style="margin:4px 0 6px">Did you run ${ci.dn === d.todayDn - 1 ? 'yesterday' : `on ${WEEKDAYS[weekday(ci.dn)]}`}?</h2>
      <p class="muted small" style="margin:0">${ci.reason === 'plan' ? 'You had a run planned.' : `${WEEKDAYS[weekday(ci.dn)]} is one of your usual running days.`} Nothing’s logged yet — a quick answer keeps your progress accurate.</p>
      <div class="btn-row" style="margin-top:14px;justify-content:flex-start;flex-wrap:wrap">${last ? `<button class="btn btn-primary btn-sm" data-ci-same>Yes · same as last (${esc(lastRunLabel(last, u))})</button>` : ''}<button class="btn btn-secondary btn-sm" data-ci-log>Yes, log it</button><button class="btn btn-ghost btn-sm" data-ci-no>No, I didn’t</button></div></div></section>` : ''}

    <section class="section" style="margin-top:${ci ? 0 : 22}px" aria-label="Today's focus">
      <div class="focus" data-focus="${f.kind}"><div class="eyebrow">${f.eyebrow}</div><h2>${esc(f.title)}</h2><p class="muted" style="margin:0">${esc(f.text)}</p>
        ${actions ? `<div class="btn-row" style="margin-top:16px;justify-content:flex-start">${actions}</div>` : ''}</div>
      <button class="btn btn-primary btn-block fab-log" data-log>${icon.plus} Log a run</button>
      ${pl ? `<button class="list-row" data-playlist style="padding:12px 4px;margin-top:6px"><span class="ic">${icon.music}</span><div class="grow"><div class="t">${esc(pl.title)}</div><div class="s">Your pre-run playlist</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button>` : ''}
    </section>

    ${msg ? `<section class="section"><p class="quote">${esc(msg.text)}</p></section>` : ''}

    <div class="two-col">
    <section class="section"><div class="section-head"><h2 class="section-title">This week</h2><span class="small muted">${d.totals.thisWeek} of ${d.weeklyGoal} run${d.weeklyGoal > 1 ? 's' : ''}</span></div>
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;text-align:center" role="list" aria-label="This week">
        ${WEEKDAYS_SHORT.map((w, i) => { const dn = ws + i; const ran = nextOf(dn); const planned = d.plans.some((p) => p.dn === dn && p.status === 'planned'); const pref = d.preferredDays.includes(i); const isToday = dn === d.todayDn;
          return `<div role="listitem" aria-label="${WEEKDAYS[i]}${ran ? ', ran' : planned ? ', planned' : ''}"><div class="xsmall ${isToday ? 'accent' : 'faint'}" style="font-weight:${isToday ? 700 : 500}">${w}</div><div style="margin:6px auto 0;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;${ran ? 'background:var(--accent);color:var(--on-accent)' : planned ? 'border:2px solid var(--accent)' : `border:1.5px ${pref ? 'dashed var(--text-3)' : 'solid var(--line-2)'}`}">${ran ? icon.check.replace('<svg', '<svg style="width:16px;height:16px"') : ''}</div></div>`; }).join('')}
      </div>
      <p class="xsmall faint" style="margin-top:10px">Filled: ran · Ring: planned · Dashed: your preferred days</p>
    </section>

    ${goalP ? `<section class="section"><div class="section-head"><h2 class="section-title">Your goal</h2></div>
      <div class="goal-row">${ring(goalP.fraction, { label: `${Math.round(goalP.fraction * 100)} percent of goal` })}<div><div style="font-weight:600">${esc(goalTitle(d.journey.goal))}</div><div class="muted small">${esc(goalP.label)}</div>${goalP.achievedDn != null ? `<div class="small accent" style="margin-top:4px">Achieved ${fmtDay(goalP.achievedDn)}</div>` : ''}</div></div></section>` : ''}
    </div>

    <section class="section"><div class="section-head"><h2 class="section-title">Coming up</h2><button class="link-btn" data-planner>Plan my week</button></div>
      ${upcoming.length ? `<div class="list">${upcoming.map((p) => `<div class="list-row"><span class="ic">${icon.calendar}</span><div class="grow"><div class="t">${relativeDay(p.dn, d.todayDn)} at ${minutesToHHMM(p.start)}</div><div class="s">${p.end - p.start} min${p.context ? ` · ${esc(p.context)}` : ''}</div></div></div>`).join('')}</div>` : `<p class="muted small" style="margin:0">Nothing planned yet. Runback can find windows that fit your week.</p>`}
    </section>

    <section class="section"><div class="section-head"><h2 class="section-title">Since returning</h2>${d.totals.runs ? `<span class="small faint">from ${fmtDay(d.comebackStartDn)}</span>` : ''}</div>
      <div class="stats"><div class="stat"><div class="v" data-total-runs>${d.totals.runs}</div><div class="l">runs</div></div>
      <div class="stat"><div class="v" data-total-dist>${fmtDistNum(d.totals.distanceM, u)}<small>${distLabel(u)}</small></div><div class="l">distance${d.totals.runsWithoutDistance ? `*` : ''}</div></div>
      <div class="stat"><div class="v">${Math.round(d.totals.durationSec / 3600 * 10) / 10}<small>h</small></div><div class="l">time running</div></div></div>
      ${d.totals.runsWithoutDistance ? `<p class="xsmall faint" style="margin-top:8px">*${d.totals.runsWithoutDistance} run${d.totals.runsWithoutDistance > 1 ? 's have' : ' has'} no distance recorded.</p>` : ''}
    </section>

    ${earned.length ? `<section class="section"><div class="section-head"><h2 class="section-title">Recent achievements</h2><button class="link-btn" data-journey>See all</button></div>
      <div class="list">${earned.map((a) => `<button class="list-row" data-ach="${a.id}"><span class="ic" style="background:var(--accent);color:var(--on-accent)">${icon.star}</span><div class="grow"><div class="t">${esc(a.title)}</div><div class="s">${esc(a.desc)} · ${fmtDay(a.dn)}</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button>`).join('')}</div></section>` : ''}

  `;
}
/** Keep only recent answers; older days are never asked about again. */
function pruneCheckins(c, todayDn) { return Object.fromEntries(Object.entries(c).filter(([dn]) => Number(dn) >= todayDn - 30)); }

export function mount(root, app) {
  const f = focus(app);
  const ci = checkIn(app);
  if (ci) {
    const answer = (v) => app.setKV('checkins', pruneCheckins({ ...(app.kv.checkins || {}), [ci.dn]: v }, app.d.todayDn));
    root.querySelector('[data-ci-same]')?.addEventListener('click', async () => { try { await logSameAsLast(app, dateStr(ci.dn)); } catch (e) { app.toast(e.message); } });
    root.querySelector('[data-ci-log]').onclick = () => openLogRun(app, { date: dateStr(ci.dn), planId: ci.planId || null });
    root.querySelector('[data-ci-no]').onclick = () => answer('no');
  }
  root.querySelector('[data-log]').onclick = () => openLogRun(app, { planId: f.plan?.dn === app.d.todayDn ? f.plan.id : null });
  root.querySelector('[data-planner]').onclick = () => app.push('planner');
  root.querySelector('[data-run-edit]')?.addEventListener('click', () => (f.run.source === 'manual' ? openLogRun(app, { workout: f.run }) : app.push('run', { id: f.run.id })));
  root.querySelector('[data-run-del]')?.addEventListener('click', async () => {
    if (await confirmSheet({ title: 'Delete this run?', message: `${f.run.distanceM != null ? fmtDist(f.run.distanceM, app.units) + ' · ' : ''}${fmtMinutes(f.run.durationSec)}, today. This removes the run and its reflection.`, confirm: 'Delete', danger: true })) {
      await app.deleteWorkout(f.run.id); app.toast('Run deleted');
    }
  });
  root.querySelectorAll('[data-import]').forEach((b) => b.onclick = () => app.push('import'));
  root.querySelectorAll('[data-connect-health]').forEach((b) => b.onclick = () => app.push('import'));
  root.querySelector('[data-journey]')?.addEventListener('click', () => app.go('journey'));
  root.querySelectorAll('[data-ach]').forEach((b) => b.onclick = () => import('./achievementsView.js').then((m) => m.openAchievement(app, app.d.achievements.find((a) => a.id === b.dataset.ach))));
  root.querySelector('[data-accept]')?.addEventListener('click', () => addPlan(app, f.cand));
  root.querySelector('[data-dismiss]')?.addEventListener('click', () => dismissSuggestion(app, f.cand.id));
  root.querySelector('[data-plan-move]')?.addEventListener('click', () => openReschedule(app, f.plan));
  root.querySelector('[data-plan-letgo]')?.addEventListener('click', () => openLetGo(app, f.plan));
  root.querySelector('[data-plan-next]')?.addEventListener('click', async () => {
    const plans = (app.kv.plans || []).map((p) => (p.id === f.plan.id ? { ...p, status: 'missed' } : p));
    await app.setKV('plans', plans, { render: false });
    await addPlan(app, f.next, { rescheduledFrom: f.plan.id });
  });
  root.querySelector('[data-playlist]')?.addEventListener('click', () => openPlaylist(preRunPlaylist(app)));
}
