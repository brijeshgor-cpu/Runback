// Smart planner screens: suggestions, accept/dismiss/reschedule, and the availability editor.
import { icon, esc, uid } from './dom.js';
import { openSheet, closeSheet } from './sheets.js';
import { suggestRuns, nextOpportunity, slotLabel, freeText, DEFAULT_AVAILABILITY, TIME_BAND_LABEL } from '../engine/planner.js';
import { WEEKDAYS_SHORT, WEEKDAYS, weekday, weekIndex, relativeDay, fmtWeekdayDate, minutesToHHMM, hhmmToMinutes, fmtDayShort, weekStartDn, dateStr, dayNum } from '../core/dates.js';
import { REASON_LABELS } from '../engine/insights.js';
import { wheelHtml, mountWheel, range } from './wheel.js';

/** 0–240 in 5-minute steps, plus a saved value that isn't on that grid (e.g. 12). */
const commuteValues = (cur) => [...new Set([...range(0, 240, 5), Number(cur) || 0])].sort((a, b) => a - b);

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export function availability(app) { return { ...DEFAULT_AVAILABILITY, ...(app.kv.availability || {}) }; }

export function getSuggestions(app, days = 7) {
  const d = app.d;
  const plannedDays = new Set(d.plans.filter((p) => p.status === 'planned').map((p) => p.dn));
  return suggestRuns({
    av: availability(app), todayDn: d.todayDn, nowMinutes: d.nowMinutes, days, weeklyGoal: d.weeklyGoal, preferredDays: d.preferredDays,
    runDays: d.runDays, plannedDays, dismissed: new Set(app.kv.dismissed || []), pausedWeeks: d.pausedWeeks,
  });
}
export function findNext(app, fromDn) {
  const d = app.d;
  const plannedDays = new Set(d.plans.filter((p) => p.status === 'planned').map((p) => p.dn));
  return nextOpportunity({ av: availability(app), todayDn: Math.max(fromDn, d.todayDn), nowMinutes: fromDn <= d.todayDn ? d.nowMinutes : null, days: 7, preferredDays: d.preferredDays, runDays: d.runDays, plannedDays, dismissed: new Set(app.kv.dismissed || []), pausedWeeks: d.pausedWeeks });
}

export async function addPlan(app, c, extra = {}) {
  const plans = [...(app.kv.plans || []), { id: uid('p-'), dn: c.dn, start: c.start, end: c.end, status: 'planned', createdAt: Date.now(), context: c.context || null, ...extra }];
  await app.setKV('plans', plans);
  app.toast(`Planned: ${relativeDay(c.dn, app.d.todayDn)} at ${minutesToHHMM(c.start)}`);
}
export async function dismissSuggestion(app, id) {
  await app.setKV('dismissed', [...(app.kv.dismissed || []), id].slice(-60));
}
export async function updatePlan(app, id, patch) {
  await app.setKV('plans', (app.kv.plans || []).map((p) => (p.id === id ? { ...p, ...patch } : p)));
}

/** "Didn't happen" — never a failure. Optional reason; offers the next opportunity. */
export function openLetGo(app, plan) {
  const next = findNext(app, app.d.todayDn);
  openSheet({
    title: 'That’s okay',
    body: `<p class="muted">Plans move. If you like, note what got in the way — it helps Runback suggest better times. Totally optional.</p>
      <div class="chips" style="margin:14px 0 20px">${Object.entries(REASON_LABELS).map(([k, v]) => `<button class="chip" data-r="${k}" aria-pressed="false">${esc(v)}</button>`).join('')}</div>
      ${next ? `<div class="panel" style="margin-bottom:14px"><div class="section-title">Next opportunity</div><div style="font-weight:600;margin-top:6px">${relativeDay(next.dn, app.d.todayDn)}, ${slotLabel(next)}</div><div class="small muted">${esc(next.context)} · ${freeText(next)}</div></div>` : ''}
      <div class="btn-row">${next ? '<button class="btn btn-primary" data-plan-next>Plan that instead</button>' : ''}<button class="btn btn-secondary" data-done>Just let it go</button></div>`,
    onMount: (s, close) => {
      let reason = null;
      s.querySelectorAll('[data-r]').forEach((b) => b.onclick = () => { reason = reason === b.dataset.r ? null : b.dataset.r; s.querySelectorAll('[data-r]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.r === reason)); });
      s.querySelector('[data-done]').onclick = async () => { close(); await updatePlan(app, plan.id, { status: 'missed', reason }); };
      s.querySelector('[data-plan-next]')?.addEventListener('click', async () => {
        close();
        const plans = (app.kv.plans || []).map((p) => (p.id === plan.id ? { ...p, status: 'missed', reason } : p));
        plans.push({ id: uid('p-'), dn: next.dn, start: next.start, end: next.end, status: 'planned', createdAt: Date.now(), context: next.context, rescheduledFrom: plan.id });
        await app.setKV('plans', plans);
        app.toast(`Moved to ${relativeDay(next.dn, app.d.todayDn)} at ${minutesToHHMM(next.start)}`);
      });
    },
  });
}

export function openReschedule(app, plan) {
  const { suggestions, alternatives } = getSuggestions(app, 8);
  const opts = [...suggestions, ...alternatives].filter((c) => c.dn !== plan.dn || c.start !== plan.start).slice(0, 8);
  openSheet({
    title: 'Find another time',
    body: `${opts.length ? `<div>${opts.map((c, i) => `<button class="list-row" data-i="${i}" style="border-radius:14px"><div class="grow"><div class="t">${relativeDay(c.dn, app.d.todayDn)} · ${slotLabel(c)}</div><div class="s">${esc(c.context)} · ${freeText(c)}</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button>`).join('')}</div>` : '<p class="muted">No free windows found in the next week with your current availability.</p>'}
      <div class="hr"></div><div class="section-title" style="margin-bottom:10px">Or pick a time</div>
      <div class="input-row"><input class="input" type="date" data-date value="${dateStr(Math.max(plan.dn, app.d.todayDn))}" min="${dateStr(app.d.todayDn)}" aria-label="Date"><input class="input" type="time" data-time value="${minutesToHHMM(plan.start)}" aria-label="Time"></div>
      <button class="btn btn-primary btn-block" style="margin-top:12px" data-custom>Move run</button>`,
    onMount: (s, close) => {
      const move = async (dn, start) => {
        close();
        const len = (plan.end - plan.start) || availability(app).sessionMinutes;
        await updatePlan(app, plan.id, { dn, start, end: start + len, status: 'planned' });
        app.toast(`Moved to ${relativeDay(dn, app.d.todayDn)} at ${minutesToHHMM(start)}`);
      };
      s.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { const c = opts[Number(b.dataset.i)]; move(c.dn, c.start); });
      s.querySelector('[data-custom]').onclick = () => { const dt = s.querySelector('[data-date]').value, tm = hhmmToMinutes(s.querySelector('[data-time]').value); if (dt && tm != null) move(dayNum(dt), tm); };
    },
  });
}

function suggestionRow(app, c, kind = 'suggest') {
  const dn = c.dn;
  return `<div class="suggest" data-sid="${esc(c.id)}"><div class="day"><b>${WEEKDAYS_SHORT[weekday(dn)]}</b><span>${fmtDayShort(dn)}</span></div>
    <div class="grow"><div style="font-weight:600">${esc(cap(c.context))}</div>
    <div class="small muted">${slotLabel(c)} · ${freeText(c)}${c.reasons.length ? ` · ${esc(c.reasons[0])}` : ''}</div></div>
    <div class="actions">${kind === 'suggest' ? `<button class="btn btn-primary btn-sm" data-accept="${esc(c.id)}">Plan</button><button class="icon-btn" data-dismiss="${esc(c.id)}" aria-label="Dismiss suggestion">${icon.close}</button>` : ''}</div></div>`;
}
function planRow(app, p) {
  return `<div class="suggest"><div class="day"><b>${WEEKDAYS_SHORT[weekday(p.dn)]}</b><span>${fmtDayShort(p.dn)}</span></div>
    <div class="grow"><div style="font-weight:600">${relativeDay(p.dn, app.d.todayDn)} at ${minutesToHHMM(p.start)}</div><div class="small muted">${p.end - p.start} min${p.context ? ` · ${esc(p.context)}` : ''}</div></div>
    <div class="actions"><button class="btn btn-secondary btn-sm" data-move="${p.id}">Move</button><button class="icon-btn" data-cancel="${p.id}" aria-label="Remove plan">${icon.close}</button></div></div>`;
}

const PlannerPage = {
  title: () => 'Plan my week',
  render(app) {
    const d = app.d;
    const { suggestions, alternatives } = getSuggestions(app);
    const upcoming = d.plans.filter((p) => p.status === 'planned' && p.dn >= d.todayDn).sort((a, b) => a.dn - b.dn || a.start - b.start);
    const unresolved = d.plans.filter((p) => p.status === 'unresolved');
    const curWi = weekIndex(d.todayDn);
    const paused = d.pausedWeeks.includes(curWi);
    const av = availability(app);
    return `<h1 class="large-title">Plan my week</h1>
      <p class="subtitle">Realistic run windows around your week, based on the availability you’ve set. Aiming for ${d.weeklyGoal} run${d.weeklyGoal > 1 ? 's' : ''} a week.</p>
      ${unresolved.length ? `<div class="section"><div class="section-head"><h2 class="section-title">Still to sort</h2></div><div class="panel">${unresolved.map((p) => `<div class="suggest"><div class="grow"><div style="font-weight:600">${WEEKDAYS[weekday(p.dn)]}’s run didn’t fit</div><div class="small muted">Planned for ${minutesToHHMM(p.start)} · no run recorded that day</div></div><div class="actions"><button class="btn btn-secondary btn-sm" data-letgo="${p.id}">Find another time</button></div></div>`).join('')}</div></div>` : ''}
      <div class="section"><div class="section-head"><h2 class="section-title">Planned</h2></div>
        ${upcoming.length ? `<div class="panel">${upcoming.map((p) => planRow(app, p)).join('')}</div>` : '<p class="muted small">Nothing planned yet. Pick from the suggestions below.</p>'}</div>
      <div class="section"><div class="section-head"><h2 class="section-title">Suggested for you</h2></div>
        ${paused ? `<div class="banner">${icon.pause}<div>This week is paused. Rest well — suggestions resume next week.</div></div>` : suggestions.length ? `<div class="panel">${suggestions.map((c) => suggestionRow(app, c)).join('')}</div>` : `<p class="muted small">${upcoming.length >= d.weeklyGoal ? 'Your week is planned. Nice.' : 'No free windows found in the next seven days. Try adjusting your availability.'}</p>`}
        ${alternatives.length && !paused ? `<details style="margin-top:12px"><summary class="link-btn" style="list-style:none">More options (${alternatives.length})</summary><div class="panel">${alternatives.slice(0, 12).map((c) => suggestionRow(app, c)).join('')}</div></details>` : ''}
      </div>
      <div class="section"><div class="list">
        <button class="list-row" data-av><span class="ic">${icon.clock}</span><div class="grow"><div class="t">Your availability</div><div class="s">${av.workDays.length ? `Work ${av.workStart}–${av.workEnd}, ${av.workDays.map((x) => WEEKDAYS_SHORT[x]).join(' ')}` : 'No work hours set'} · ${(av.commitments || []).length} commitment${(av.commitments || []).length === 1 ? '' : 's'}</div></div>${icon.chev.replace('<svg', '<svg class="chev"')}</button>
        <div class="list-row"><span class="ic">${icon.pause}</span><div class="grow"><div class="t">Pause this week</div><div class="s">For holidays, illness or busy weeks. Paused weeks never count against your Momentum Score.</div></div><label class="switch"><input type="checkbox" data-pause ${paused ? 'checked' : ''} aria-label="Pause this week"><span></span></label></div>
      </div>
      <p class="list-note">Suggestions use only what you’ve entered here. Calendar, weather and daylight aren’t connected in the web beta.</p></div>`;
  },
  mount(root, app) {
    const { suggestions, alternatives } = getSuggestions(app);
    const all = [...suggestions, ...alternatives];
    root.querySelectorAll('[data-accept]').forEach((b) => b.onclick = () => addPlan(app, all.find((c) => c.id === b.dataset.accept)));
    root.querySelectorAll('[data-dismiss]').forEach((b) => b.onclick = () => dismissSuggestion(app, b.dataset.dismiss));
    root.querySelectorAll('[data-move]').forEach((b) => b.onclick = () => openReschedule(app, app.d.plans.find((p) => p.id === b.dataset.move)));
    root.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = () => updatePlan(app, b.dataset.cancel, { status: 'cancelled' }));
    root.querySelectorAll('[data-letgo]').forEach((b) => b.onclick = () => openLetGo(app, app.d.plans.find((p) => p.id === b.dataset.letgo)));
    root.querySelector('[data-av]').onclick = () => app.push('availability');
    root.querySelector('[data-pause]').onchange = (e) => {
      const wi = weekIndex(app.d.todayDn);
      const set = new Set(app.kv.pausedWeeks || []);
      e.target.checked ? set.add(wi) : set.delete(wi);
      app.setKV('pausedWeeks', [...set]);
    };
  },
};

const dayChips = (sel, attr) => `<div class="chips days">${WEEKDAYS_SHORT.map((d, i) => `<button class="chip" data-${attr}="${i}" aria-pressed="${sel.includes(i)}">${d}</button>`).join('')}</div>`;
const AvailabilityPage = {
  title: () => 'Availability',
  render(app) {
    const av = availability(app);
    return `<h1 class="large-title">Your availability</h1><p class="subtitle">Runback looks for gaps around these. Rough is fine.</p>
      <div class="section"><div class="field"><div class="label">Working days</div>${dayChips(av.workDays, 'wd')}</div>
        <div class="input-row"><div class="field"><label for="ws">Work starts</label><input class="input" type="time" id="ws" value="${av.workStart}"></div><div class="field"><label for="we">Work ends</label><input class="input" type="time" id="we" value="${av.workEnd}"></div></div>
        <div class="field"><div class="label">Office days (the rest are home-working)</div>${dayChips(av.officeDays, 'od')}</div>
        <div class="field"><div class="label" id="cm-l">Commute each way</div>${wheelHtml('commute', [{ key: 'm', values: commuteValues(av.commuteMin), unit: 'min', label: 'Commute each way, minutes', selected: av.commuteMin }], { label: 'Commute each way' })}</div>
        <div class="input-row"><div class="field"><label for="ds">Day starts</label><input class="input" type="time" id="ds" value="${av.dayStart}"></div><div class="field"><label for="de">Latest finish</label><input class="input" type="time" id="de" value="${av.dayEnd}"></div></div>
        <div class="field"><div class="label">Preferred times to run</div><div class="chips">${Object.entries(TIME_BAND_LABEL).map(([k, v]) => `<button class="chip" data-pt="${k}" aria-pressed="${av.preferredTimes.includes(k)}">${v}</button>`).join('')}</div></div>
        <div class="field"><div class="label">Preferred session length</div><div class="chips">${[15, 20, 25, 30, 45, 60].map((n) => `<button class="chip" data-sl="${n}" aria-pressed="${av.sessionMinutes === n}">${n} min</button>`).join('')}</div></div>
      </div>
      <div class="section"><div class="section-head"><h2 class="section-title">Regular commitments</h2></div>
        <div class="list" data-commitments>${(av.commitments || []).map((c) => `<div class="list-row"><div class="grow"><div class="t">${esc(c.label)}</div><div class="s">${c.days.map((x) => WEEKDAYS_SHORT[x]).join(', ')} · ${c.start}–${c.end}</div></div><button class="icon-btn" data-rm="${c.id}" aria-label="Remove ${esc(c.label)}">${icon.trash}</button></div>`).join('') || '<div class="list-row"><div class="grow s muted">None yet — school runs, classes, clubs…</div></div>'}</div>
        <button class="btn btn-secondary btn-block" style="margin-top:12px" data-add-c>${icon.plus} Add a commitment</button></div>
      <div class="section"><button class="btn btn-primary btn-block" data-save>Save availability</button></div>`;
  },
  mount(root, app) {
    const av = availability(app);
    const toggle = (attr, key) => root.querySelectorAll(`[data-${attr}]`).forEach((b) => b.onclick = () => {
      const v = /^\d+$/.test(b.dataset[attr]) ? Number(b.dataset[attr]) : b.dataset[attr];
      av[key] = av[key].includes(v) ? av[key].filter((x) => x !== v) : [...av[key], v];
      b.setAttribute('aria-pressed', av[key].includes(v));
    });
    const commuteWheel = mountWheel(root.querySelector('[data-wheel="commute"]'));
    toggle('wd', 'workDays'); toggle('od', 'officeDays'); toggle('pt', 'preferredTimes');
    root.querySelectorAll('[data-sl]').forEach((b) => b.onclick = () => { av.sessionMinutes = Number(b.dataset.sl); root.querySelectorAll('[data-sl]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
    const collect = () => ({ ...av, workStart: root.querySelector('#ws').value || av.workStart, workEnd: root.querySelector('#we').value || av.workEnd, commuteMin: commuteWheel.get().m, dayStart: root.querySelector('#ds').value || av.dayStart, dayEnd: root.querySelector('#de').value || av.dayEnd });
    root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => { await app.setKV('availability', { ...collect(), commitments: av.commitments.filter((c) => c.id !== b.dataset.rm) }); });
    root.querySelector('[data-save]').onclick = async () => {
      const next = collect();
      if (hhmmToMinutes(next.workEnd) <= hhmmToMinutes(next.workStart) && next.workDays.length) return app.toast('Work end time needs to be after the start time.');
      await app.setKV('availability', next, { render: false });
      app.back(); app.toast('Availability saved');
    };
    root.querySelector('[data-add-c]').onclick = () => openSheet({
      title: 'Add a commitment',
      body: `<div class="field"><label for="cl">What is it?</label><input class="input" id="cl" maxlength="40" placeholder="e.g. School pick-up" autofocus></div><div class="field"><div class="label">Days</div>${dayChips([], 'cd')}</div>
        <div class="input-row"><div class="field"><label for="cs">From</label><input class="input" type="time" id="cs" value="17:00"></div><div class="field"><label for="ce">Until</label><input class="input" type="time" id="ce" value="18:00"></div></div><button class="btn btn-primary btn-block" data-ok>Add</button>`,
      onMount: (s, close) => {
        const days = [];
        s.querySelectorAll('[data-cd]').forEach((b) => b.onclick = () => { const v = Number(b.dataset.cd); const i = days.indexOf(v); i >= 0 ? days.splice(i, 1) : days.push(v); b.setAttribute('aria-pressed', days.includes(v)); });
        s.querySelector('[data-ok]').onclick = async () => {
          const label = s.querySelector('#cl').value.trim() || 'Commitment', start = s.querySelector('#cs').value, end = s.querySelector('#ce').value;
          if (!days.length || hhmmToMinutes(end) <= hhmmToMinutes(start)) return app.toast('Choose at least one day and an end time after the start.');
          close();
          await app.setKV('availability', { ...collect(), commitments: [...(av.commitments || []), { id: uid('c-'), label, days: days.sort(), start, end }] });
        };
      },
    });
  },
};
export const pages = { planner: PlannerPage, availability: AvailabilityPage };
export { weekStartDn };
