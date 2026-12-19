// Manual run logging, run details, history list and the quick post-run reflection.
import { icon, esc, uid } from './dom.js';
import { openSheet, confirmSheet } from './sheets.js';
import { routeSvg } from './charts.js';
import { wheelHtml, mountWheel, range } from './wheel.js';
import { dateStr, dayNum, isValidDateStr, fmtDay, fmtWeekdayDate, minutesToHHMM, hhmmToMinutes, WEEKDAYS_SHORT, weekday, fmtMonthYear, DAY_MS } from '../core/dates.js';
import { fmtDist, fmtDistNum, fmtPace, fmtDuration, fromDisplayDist, toDisplayDist, distLabel } from '../core/units.js';

// Reflection scales are stored 1–5. Single words keep each scale on one line at phone width; the full
// wording is the accessible name.
const SCALES = {
  before: { q: 'Before', words: ['Low', 'Meh', 'OK', 'Good', 'Great'], full: ['Low', 'Not great', 'OK', 'Good', 'Great'] },
  after: { q: 'After', words: ['Low', 'Meh', 'OK', 'Good', 'Great'], full: ['Low', 'Not great', 'OK', 'Good', 'Great'] },
  enjoyment: { q: 'Enjoyment', words: ['Dull', 'Meh', 'OK', 'Fun', 'Loved'], full: ['Not much', 'A little', 'It was OK', 'Liked it', 'Loved it'] },
  effort: { q: 'Effort', words: ['Breezy', 'Easy', 'Steady', 'Hard', 'Tough'], full: ['Very easy', 'Easy', 'Steady', 'Hard', 'Very hard'] },
};
function scaleHtml(key, val) {
  const s = SCALES[key];
  return `<div class="rscale" data-scale="${key}" role="group" aria-label="${s.q}"><div class="rscale-q">${s.q}</div><div class="rscale-seg">${s.words.map((w, i) => `<button type="button" data-v="${i + 1}" aria-pressed="${val === i + 1}" aria-label="${s.q}: ${s.full[i]} (${i + 1} of 5)">${w}</button>`).join('')}</div></div>`;
}
function bindScales(root, refl) {
  root.querySelectorAll('[data-scale]').forEach((f) => f.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => {
    const k = f.dataset.scale, v = Number(b.dataset.v);
    refl[k] = refl[k] === v ? null : v;
    f.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', Number(x.dataset.v) === refl[k]));
  }));
}
const reflectionFields = (r = {}) => `<div class="reflect"><div class="rscale-head">How you felt</div>${scaleHtml('before', r.before)}${scaleHtml('after', r.after)}<div class="rscale-head" style="margin-top:6px">The run</div>${scaleHtml('enjoyment', r.enjoyment)}${scaleHtml('effort', r.effort)}
  <textarea class="input" id="rn" maxlength="2000" rows="2" placeholder="Notes — anything worth remembering?" aria-label="Notes" style="min-height:64px;margin-top:8px">${esc(r.notes || '')}</textarea></div>`;

/** Local wall-clock date + time -> UTC ms using this device's offset on that date. */
function localToUtc(dateS, minutes) {
  const [y, m, d] = dateS.split('-').map(Number);
  const dt = new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  return { ms: dt.getTime(), tz: -dt.getTimezoneOffset() };
}

/** The most recent run with a duration, used for one-tap "Same as last run". */
export function lastRun(app) {
  const rs = app.d.runs;
  for (let i = rs.length - 1; i >= 0; i--) if (rs[i].durationSec > 0) return rs[i];
  return null;
}
export function lastRunLabel(r, u) {
  return `${fmtMinutesShort(r.durationSec)}${r.distanceM != null ? ` · ${fmtDist(r.distanceM, u, 1)}` : ''}${r.indoor ? ' · treadmill' : ''}`;
}
const fmtMinutesShort = (s) => (s % 60 ? fmtDuration(s) : `${Math.round(s / 60)} min`);

/** Removes a run that was just logged and puts back the plan it completed, if any. */
async function undoLog(app, w, planBefore) {
  await app.deleteWorkout(w.id);
  if (planBefore) await app.setKV('plans', (app.kv.plans || []).map((p) => (p.id === planBefore.id ? { ...p, status: planBefore.status } : p)));
  app.toast('Run removed');
}

/** Logs a copy of the last run (duration, distance, indoor) on `ds`. Reflection and route are not copied. */
export async function logSameAsLast(app, ds, minutes = null) {
  const last = lastRun(app);
  if (!last) throw new Error('There’s no previous run to repeat yet.');
  const d = app.d;
  if (!isValidDateStr(ds) || dayNum(ds) > d.todayDn) throw new Error('Please choose a date that isn’t in the future.');
  const tm = minutes ?? last.localMinutes ?? 12 * 60;
  const { ms, tz } = localToUtc(ds, tm);
  const dn = dayNum(ds);
  const linkedPlan = d.plans.find((p) => p.dn === dn && (p.status === 'planned' || p.status === 'unresolved')) || null;
  const linked = linkedPlan?.id || null;
  if (linked) await app.setKV('plans', (app.kv.plans || []).map((p) => (p.id === linked ? { ...p, status: 'done' } : p)), { render: false });
  const w = await app.saveWorkout({ id: uid('m-'), source: 'manual', sourceName: 'Logged in Runback', startMs: ms, tzOffsetMin: tz, localDate: ds, localMinutes: tm,
    durationSec: last.durationSec, durationKind: 'manual', distanceM: last.distanceM ?? null, indoor: last.indoor === true, reflection: null, plannedId: linked });
  app.toast(`Logged ${dn === d.todayDn ? 'today' : fmtDay(dn)}: ${lastRunLabel(w, app.units)}`, { action: 'Undo', onAction: () => undoLog(app, w, linkedPlan) });
  return w;
}

/** Duration in seconds -> wheel positions. New runs start at 30 minutes. */
function durParts(sec) {
  if (!sec) return { h: 0, m: 30, s: 0 };
  const t = Math.min(Math.round(sec), 9 * 3600 + 59 * 60 + 59);
  return { h: Math.floor(t / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

export function openLogRun(app, { workout = null, planId = null, reflectOnly = false, date: dateIn = null } = {}) {
  const d = app.d, u = app.units;
  const isImported = !!workout && (reflectOnly || workout.source !== 'manual');
  const now = new Date();
  const date = workout ? workout.localDate : dateIn || dateStr(d.todayDn);
  const last = !workout ? lastRun(app) : null;
  const dp = durParts(workout?.durationSec);
  const plan = planId ? d.plans.find((p) => p.id === planId) : null;
  const time = workout?.localMinutes != null ? minutesToHHMM(workout.localMinutes) : plan ? minutesToHHMM(plan.start) : minutesToHHMM(Math.max(0, Math.round((now.getHours() * 60 + now.getMinutes() - 30) / 5) * 5));
  const refl = { ...(workout?.reflection || {}) };
  openSheet({
    title: workout ? (isImported ? 'Reflection' : 'Edit run') : 'Log a run',
    body: `<form data-form novalidate>
      ${isImported ? (workout.source !== 'manual' ? `<p class="muted small">This run was imported, so its measurements can’t be edited. You can add how it felt.</p>` : '') : `
      ${last ? `<button type="button" class="list-row quick-repeat" data-same style="margin-bottom:14px"><span class="ic">${icon.run}</span><div class="grow"><div class="t">Same as last run</div><div class="s">${esc(lastRunLabel(last, u))} · saves straight away</div></div></button>` : ''}
      <div class="input-row"><div class="field"><label for="ld">Date</label><input class="input" type="date" id="ld" value="${date}" max="${dateStr(d.todayDn)}" required></div>
      <div class="field"><label for="lt">Start time</label><input class="input" type="time" id="lt" value="${time}"></div></div>
      <div class="field"><div class="label" id="ldu-l">Duration</div>${wheelHtml('dur', [
        { key: 'h', values: range(0, 9), unit: 'hr', label: 'Hours', selected: dp.h },
        { key: 'm', values: range(0, 59), unit: 'min', label: 'Minutes', selected: dp.m },
        { key: 's', values: range(0, 59), unit: 'sec', label: 'Seconds', selected: dp.s, fmt: (n) => String(n).padStart(2, '0') },
      ], { label: 'Duration' })}</div>
      <div class="chips" style="margin:-2px 0 14px" role="group" aria-label="Quick durations">${[20, 30, 45].map((m) => `<button type="button" class="chip" data-mins="${m}">${m} min</button>`).join('')}</div>
      <div class="input-row"><div class="field"><label for="ldi">Distance <span class="faint">(optional)</span></label><div class="input-suffix"><input class="input" id="ldi" type="number" step="0.01" min="0" inputmode="decimal" value="${workout?.distanceM != null ? fmtDistNum(workout.distanceM, u, 2) : ''}"><span data-unit-suffix>${distLabel(u)}</span></div></div>
        <div class="field"><div class="label">Units</div><div class="seg" role="group" aria-label="Distance units"><button type="button" data-unit="km" aria-pressed="${u === 'km'}">km</button><button type="button" data-unit="mi" aria-pressed="${u === 'mi'}">miles</button></div></div></div>
      <div class="field"><div class="label">Where</div><div class="seg" role="group" aria-label="Where"><button type="button" data-in="0" aria-pressed="${workout?.indoor !== true}">Outdoors</button><button type="button" data-in="1" aria-pressed="${workout?.indoor === true}">Treadmill</button></div></div>`}
      <details ${workout || isImported ? 'open' : ''} style="margin:8px 0 18px"><summary class="link-btn" style="list-style:none">How did it go? <span class="faint">(optional, a few seconds)</span></summary><div style="padding-top:8px">${reflectionFields(refl)}</div></details>
      <div data-err class="small" role="alert" style="color:#ff8a80;margin-bottom:10px"></div>
      <button class="btn btn-primary btn-block" type="submit">${workout ? 'Save' : 'Save run'}</button></form>`,
    onMount: (s, close) => {
      bindScales(s, refl);
      const durEl = s.querySelector('[data-wheel="dur"]');
      const durWheel = durEl ? mountWheel(durEl, () => s.querySelectorAll('[data-mins]').forEach((x) => x.setAttribute('aria-pressed', 'false'))) : null;
      s.querySelectorAll('[data-mins]').forEach((b) => b.onclick = () => {
        durWheel.set({ h: 0, m: Number(b.dataset.mins), s: 0 });
        s.querySelectorAll('[data-mins]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      });
      s.querySelector('[data-same]')?.addEventListener('click', async () => {
        const ds = s.querySelector('#ld').value;
        if (!isValidDateStr(ds) || dayNum(ds) > d.todayDn) { s.querySelector('[data-err]').textContent = 'Please choose a date that isn’t in the future.'; return; }
        const t = hhmmToMinutes(s.querySelector('#lt').value);
        close();
        try { await logSameAsLast(app, ds, t); } catch (ex) { app.toast(ex.message); }
      });
      // km / miles: converts anything already typed and becomes the app-wide preference.
      let unit = u;
      s.querySelectorAll('[data-unit]').forEach((b) => b.onclick = async () => {
        const next = b.dataset.unit;
        if (next === unit) return;
        const inp = s.querySelector('#ldi'), v = Number(inp.value);
        if (inp.value.trim() && v > 0) inp.value = String(Math.round(toDisplayDist(fromDisplayDist(v, unit), next) * 100) / 100);
        unit = next;
        s.querySelectorAll('[data-unit]').forEach((x) => x.setAttribute('aria-pressed', x === b));
        s.querySelector('[data-unit-suffix]').textContent = distLabel(unit);
        await app.updateProfile({ units: unit }, { render: false });
      });
      let indoor = workout?.indoor === true;
      s.querySelectorAll('[data-in]').forEach((b) => b.onclick = () => { indoor = b.dataset.in === '1'; s.querySelectorAll('[data-in]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
      s.querySelector('[data-form]').onsubmit = async (e) => {
        e.preventDefault();
        const err = (m) => { s.querySelector('[data-err]').textContent = m; };
        const reflection = { ...refl, notes: s.querySelector('#rn').value.trim(), updatedAt: Date.now() };
        try {
          if (isImported) { close(); await app.saveWorkout({ ...app.workoutForSave(workout), reflection }, { celebrate: false }); app.toast('Reflection saved'); return; }
          const ds = s.querySelector('#ld').value, tm = hhmmToMinutes(s.querySelector('#lt').value) ?? 12 * 60;
          if (!isValidDateStr(ds)) return err('Please choose a date.');
          if (dayNum(ds) > d.todayDn) return err('That date is in the future.');
          const dv = durWheel.get();
          const dur = dv.h * 3600 + dv.m * 60 + dv.s;
          if (dur < 60) return err('Set how long you ran — at least 1 minute.');
          if (dur > 12 * 3600) return err('That duration looks too long.');
          const distIn = s.querySelector('#ldi').value.trim();
          let distanceM = null;
          if (distIn) { const v = Number(distIn); if (!(v > 0)) return err('Distance should be a positive number.'); distanceM = fromDisplayDist(v, unit); const pace = dur / (distanceM / 1000); if (pace < 150 || pace > 1500) return err('That distance and time don’t look right together. Please check them.'); }
          const { ms, tz } = localToUtc(ds, tm);
          const dn = dayNum(ds);
          const linked = workout?.plannedId || planId || d.plans.find((p) => p.dn === dn && (p.status === 'planned' || p.status === 'unresolved'))?.id || null;
          // Close first so a milestone celebration opening after the save isn't dismissed with this sheet.
          close();
          const planBefore = !workout && linked ? (app.kv.plans || []).find((p) => p.id === linked) || null : null;
          if (linked) { const plans = (app.kv.plans || []).map((p) => (p.id === linked ? { ...p, status: 'done' } : p)); await app.setKV('plans', plans, { render: false }); }
          const saved = await app.saveWorkout({ ...(workout ? app.workoutForSave(workout) : {}), id: workout?.id || uid('m-'), source: 'manual', sourceName: 'Logged in Runback', startMs: ms, tzOffsetMin: tz, localDate: ds, localMinutes: tm, durationSec: dur, durationKind: 'manual', distanceM, indoor, reflection, plannedId: linked });
          if (workout) app.toast('Run updated');
          else app.toast('Run saved. Nice work.', { action: 'Undo', onAction: () => undoLog(app, saved, planBefore) });
        } catch (ex) { err(ex.message); app.toast(ex.message); }
      };
    },
  });
}

function runRow(r, u) {
  return `<button class="list-row run-row" data-run="${esc(r.id)}"><div class="date"><b>${new Date(r.dn * DAY_MS).getUTCDate()}</b><span>${WEEKDAYS_SHORT[weekday(r.dn)]}</span></div>
    <div class="grow"><div class="t">${r.distanceM != null ? fmtDist(r.distanceM, u, 2) : 'Run'} <span class="faint" style="font-weight:400">· ${fmtDuration(r.durationSec)}</span></div>
    <div class="s">${r.pace ? fmtPace(r.pace, u) : 'No distance recorded'}${r.indoor ? ' · Treadmill' : ''}${r.reflection?.enjoyment ? ` · Enjoyment ${r.reflection.enjoyment}/5` : ''}</div></div>
    ${r.source === 'manual' ? '<span class="tag">Logged</span>' : r.source === 'demo' ? '<span class="tag demo">Demo</span>' : ''}${icon.chev.replace('<svg', '<svg class="chev"')}</button>`;
}
export function runsList(runs, u) {
  const groups = new Map();
  for (const r of [...runs].reverse()) { const k = fmtMonthYear(r.dn); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  return [...groups].map(([m, rs]) => `<div class="section-head" style="margin-top:22px"><h2 class="section-title">${m}</h2><span class="faint small">${rs.length} run${rs.length === 1 ? '' : 's'}</span></div><div class="list">${rs.map((r) => runRow(r, u)).join('')}</div>`).join('');
}
export function bindRunRows(root, app) { root.querySelectorAll('[data-run]').forEach((b) => b.onclick = () => app.push('run', { id: b.dataset.run })); }

let historyScope = 'comeback';
const RunsPage = {
  title: () => 'All runs',
  render(app) {
    const d = app.d;
    const runs = historyScope === 'comeback' ? d.comebackRuns : d.runs;
    const LIMIT = 300;
    return `<h1 class="large-title">All runs</h1>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:10px 0 4px"><div class="seg"><button data-scope="comeback" aria-pressed="${historyScope === 'comeback'}">Since returning</button><button data-scope="all" aria-pressed="${historyScope === 'all'}">All history</button></div><button class="btn btn-secondary btn-sm" data-log>${icon.plus} Log</button></div>
      ${runs.length ? runsList(runs.slice(-LIMIT), app.units) + (runs.length > LIMIT ? `<p class="list-note">Showing your latest ${LIMIT} of ${runs.length} runs.</p>` : '') : `<div class="empty">${icon.run}<p>No runs here yet.</p></div>`}`;
  },
  mount(root, app) {
    root.querySelectorAll('[data-scope]').forEach((b) => b.onclick = () => { historyScope = b.dataset.scope; app.render(); });
    root.querySelector('[data-log]').onclick = () => openLogRun(app);
    bindRunRows(root, app);
  },
};

const RunPage = {
  title: (app, p) => { const r = app.d.runs.find((x) => x.id === p.id); return r ? fmtWeekdayDate(r.dn) : 'Run'; },
  render(app, p) {
    const r = app.d.runs.find((x) => x.id === p.id), u = app.units;
    if (!r) return `<div class="empty">${icon.info}<p>This run no longer exists.</p></div>`;
    const cell = (v, l) => `<div class="stat"><div class="v" style="font-size:24px">${v}</div><div class="l">${l}</div></div>`;
    const refl = r.reflection;
    const src = { 'apple-health': `Apple Health${r.sourceName ? ` · ${esc(r.sourceName)}` : ''}`, manual: 'Logged in Runback', demo: 'Demo data (fictional)' }[r.source];
    const flagNote = { distance_implausible: 'The recorded distance didn’t match the time and was left out.', distance_removed: 'The recorded distance was invalid and was left out.', hr_removed: 'An implausible heart rate value was left out.' };
    return `<h1 class="large-title">${fmtDay(r.dn, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
      <p class="subtitle">${r.localMinutes != null ? `${minutesToHHMM(r.localMinutes)} · ` : ''}${r.indoor === true ? 'Treadmill' : r.indoor === false ? 'Outdoors' : 'Location not recorded'}${r.dn >= app.d.comebackStartDn ? ' · <span class="accent">Since returning</span>' : ''}</p>
      <div class="panel" style="margin-top:14px"><div class="stats">${cell(r.distanceM != null ? fmtDist(r.distanceM, u, 2) : '—', 'Distance')}${cell(fmtDuration(r.durationSec), r.durationKind === 'elapsed' ? 'Elapsed time' : 'Time')}${cell(r.pace ? fmtPace(r.pace, u).split(' ')[0] : '—', `Pace /${distLabel(u)}`)}</div>
        ${r.avgHR || r.cadence || r.elevationGainM != null ? `<div class="hr"></div><div class="stats">${cell(r.avgHR ? Math.round(r.avgHR) : '—', 'Avg heart rate')}${cell(r.cadence ? r.cadence : '—', r.cadenceKind === 'derived-steps' ? 'Cadence (from steps)' : 'Cadence')}${cell(r.elevationGainM != null ? `${Math.round(r.elevationGainM)} m` : '—', 'Elevation gain')}</div>` : ''}</div>
      ${r.route?.points?.length ? `<div class="section">${routeSvg(r.route.points)}<p class="list-note" style="padding-left:0">Simplified route shape, stored only on this device.</p></div>` : ''}
      <div class="section"><div class="section-head"><h2 class="section-title">Reflection</h2><button class="link-btn" data-reflect>${refl ? 'Edit' : 'Add'}</button></div>
        ${refl ? `<div class="panel"><dl class="kv">${refl.before ? `<dt>Before</dt><dd>${refl.before}/5</dd>` : ''}${refl.after ? `<dt>After</dt><dd>${refl.after}/5</dd>` : ''}${refl.enjoyment ? `<dt>Enjoyment</dt><dd>${refl.enjoyment}/5</dd>` : ''}${refl.effort ? `<dt>Effort</dt><dd>${refl.effort}/5</dd>` : ''}</dl>${refl.notes ? `<p style="margin:14px 0 0">${esc(refl.notes)}</p>` : ''}</div>` : '<p class="muted small">How did this one feel? Reflections help Runback spot what makes running enjoyable for you.</p>'}</div>
      <div class="section"><p class="small faint">Source: ${src}${r.flags?.length ? `<br>${r.flags.map((f) => flagNote[f]).filter(Boolean).join(' ')}` : ''}</p>
        <div class="btn-row">${r.source === 'manual' ? `<button class="btn btn-secondary" data-edit>${icon.edit} Edit run</button>` : ''}<button class="btn btn-danger" data-del>${icon.trash} Delete</button></div>
        ${r.source === 'apple-health' ? '<p class="list-note" style="padding-left:0">Deleting removes it from Runback only. Re-importing an export will bring it back.</p>' : ''}</div>`;
  },
  mount(root, app, p) {
    const r = app.d.runs.find((x) => x.id === p.id);
    if (!r) return;
    root.querySelector('[data-reflect]').onclick = () => openLogRun(app, { workout: r, reflectOnly: true });
    root.querySelector('[data-edit]')?.addEventListener('click', () => openLogRun(app, { workout: r }));
    root.querySelector('[data-del]').onclick = async () => {
      if (await confirmSheet({ title: 'Delete this run?', message: 'This removes the run and its reflection from Runback.', confirm: 'Delete', danger: true })) { await app.deleteWorkout(r.id); app.back(); app.toast('Run deleted'); }
    };
  },
};
export const pages = { runs: RunsPage, run: RunPage };
