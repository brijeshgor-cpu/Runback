// Settings: preferences, comeback configuration, integrations and data management.
import { icon, esc, uid } from './dom.js';
import { openSheet, confirmSheet, toast } from './sheets.js';
import { WEEKDAYS_SHORT, fmtDay, dateStr, dayNum, isValidDateStr, durationWords, fmtMonthYear } from '../core/dates.js';
import { fmtDist, fmtPace, M_PER_MI } from '../core/units.js';
import { normaliseWorkout, stripDerived } from '../core/model.js';
import { goalTitle, goalDescription } from '../engine/goals.js';
import { BARRIERS, resetOnboarding } from './onboarding.js';
import { buildDemo } from '../demo/demoData.js';
import { validPlaylistUrl, playlists } from '../music.js';
import { isNative, healthKitAvailable } from '../native/health.js';
import { syncedAgo } from '../import/healthSync.js';

const chev = icon.chev.replace('<svg', '<svg class="chev"');
const row = (attr, ic, t, s = '', val = '') => `<button class="list-row" ${attr}><span class="ic">${ic}</span><div class="grow"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ''}</div>${val ? `<span class="val">${val}</span>` : ''}${chev}</button>`;

const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
/** Saves a file. When Runback runs inside an embedding frame that blocks downloads, offers the text to copy instead. */
function download(name, text, type) {
  if (isNative()) {
    // In the iOS app, hand the file to the share sheet (Save to Files, AirDrop…) where the web view supports it.
    const file = new File([text], name, { type });
    if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(() => {}); return true; }
  }
  if (framed || isNative()) {
    openSheet({ title: name, body: `<p class="muted small">Downloads aren’t available ${isNative() ? 'here' : 'in this preview window'}. Copy the contents and save them as <b>${esc(name)}</b>.</p><textarea class="input" readonly style="min-height:200px;font-size:12px">${esc(text.length > 2e6 ? text.slice(0, 2e6) : text)}</textarea><button class="btn btn-primary btn-block" style="margin-top:12px" data-copy>Copy</button>`,
      onMount: (s) => { s.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(text); toastMsg('Copied'); } catch { s.querySelector('textarea').select(); toastMsg('Select all and copy'); } }; } });
    return false;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
const toastMsg = (m) => toast(m);
export function workoutsCsv(runs) {
  const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const head = ['date', 'start_time', 'duration_sec', 'distance_km', 'pace_sec_per_km', 'avg_heart_rate', 'cadence_spm', 'elevation_gain_m', 'indoor', 'source', 'source_name', 'feel_before', 'feel_after', 'enjoyment', 'effort', 'notes'];
  const rows = runs.map((r) => [r.localDate, r.localMinutes != null ? `${String(Math.floor(r.localMinutes / 60)).padStart(2, '0')}:${String(r.localMinutes % 60).padStart(2, '0')}` : '', Math.round(r.durationSec), r.distanceM != null ? (r.distanceM / 1000).toFixed(3) : '', r.pace ? Math.round(r.pace) : '', r.avgHR != null ? Math.round(r.avgHR) : '', r.cadence ?? '', r.elevationGainM != null ? Math.round(r.elevationGainM) : '', r.indoor == null ? '' : r.indoor ? 'yes' : 'no', r.source, r.sourceName || '', r.reflection?.before ?? '', r.reflection?.after ?? '', r.reflection?.enjoyment ?? '', r.reflection?.effort ?? '', r.reflection?.notes || '']);
  return [head, ...rows].map((r) => r.map(q).join(',')).join('\n');
}
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a valid Runback backup.'); }
  if (data?.app !== 'runback' || !Array.isArray(data.workouts) || typeof data.kv !== 'object') throw new Error('That file isn’t a Runback backup.');
  const workouts = []; let rejected = 0;
  for (const w of data.workouts) { const r = normaliseWorkout(w); r.ok ? workouts.push(r.workout) : rejected++; }
  const allowed = ['profile', 'settings', 'journeys', 'plans', 'availability', 'playlists', 'imports', 'pausedWeeks', 'dismissed', 'checkins'];
  const kv = Object.fromEntries(Object.entries(data.kv).filter(([k]) => allowed.includes(k)));
  return { workouts, kv, rejected };
}

const SettingsPage = {
  title: () => 'Settings',
  render(app) {
    const p = app.kv.profile || {}, d = app.d;
    const theme = p.theme || 'dark';
    const lastImport = (app.kv.imports || []).filter((i) => !i.demo).slice(-1)[0];
    return `<h1 class="large-title">Settings</h1>
      <section class="section"><div class="list">
        ${row('data-p="profile"', icon.user, esc(p.name || 'You'), 'Name, running days, weekly goal, units')}
        ${row('data-p="goal"', icon.flag, 'Comeback goal', esc(goalTitle(d.journey?.goal)))}
        ${row('data-p="comeback"', icon.journey, 'Comeback & baseline', `Started ${fmtDay(d.comebackStartDn)} · break threshold ${d.settings.breakDays} days`)}
        ${row('data-p="planner"', icon.calendar, 'Planner', 'Availability, work hours and commitments')}
      </div></section>
      <section class="section"><div class="section-head"><h2 class="section-title">Integrations</h2></div><div class="list">
        ${row('data-p="import"', icon.heart, 'Apple Health', healthKitAvailable() ? (app.kv.healthSync?.connected ? `Connected · synced ${syncedAgo(app.kv.healthSync.lastAt)}` : 'Not connected') : lastImport ? `Manual import · last ${new Date(lastImport.at).toLocaleDateString()}` : 'Import your running history')}
        ${row('data-p="playlists"', icon.music, 'Comeback Playlist', `${playlists(app).length} saved`)}
      </div><p class="list-note">The web beta reads Apple Health exports you choose. Automatic Health sync and Apple Music playback are planned for the native iOS app.</p></section>
      <section class="section"><div class="section-head"><h2 class="section-title">Appearance</h2></div><div class="list"><div class="list-row"><span class="ic">${icon.sun}</span><div class="grow"><div class="t">Theme</div></div><div class="seg" role="group" aria-label="Theme">${['dark', 'light', 'system'].map((t) => `<button data-theme-set="${t}" aria-pressed="${theme === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div></div></section>
      <section class="section"><div class="section-head"><h2 class="section-title">Your data</h2></div><div class="list">
        ${row('data-backup', icon.download, 'Back up everything', 'A file you can restore on this or another device')}
        ${row('data-restore', icon.upload, 'Restore from backup', 'Replaces the data on this device')}
        ${row('data-csv', icon.database, 'Export runs (CSV)', `${d.runs.length} runs`)}
        ${row('data-p="privacy"', icon.shield, 'Privacy', 'How your data is handled')}
        <button class="list-row" data-wipe><span class="ic" style="color:#ff8a80">${icon.trash}</span><div class="grow"><div class="t" style="color:#ff8a80">Delete all data</div><div class="s">Permanently removes everything Runback stores on this device</div></div></button>
      </div><input type="file" accept=".json,application/json" data-restore-file hidden></section>
      <section class="section"><div class="list">${app.mode === 'demo' ? row('data-demo-exit', icon.sparkle, 'Exit demo mode', 'Return to your own data') : row('data-demo', icon.sparkle, 'Explore demo mode', 'Fictional sample data, kept separate from yours')}</div></section>
      <p class="xsmall faint" style="text-align:center;margin-top:30px">runback. web beta · v0.9 · Your data stays on this device.</p>`;
  },
  mount(root, app) {
    root.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => app.push(b.dataset.p));
    root.querySelectorAll('[data-theme-set]').forEach((b) => b.onclick = () => app.updateProfile({ theme: b.dataset.themeSet }));
    root.querySelector('[data-backup]').onclick = () => {
      const data = { app: 'runback', version: 1, exportedAt: new Date().toISOString(), mode: app.mode, workouts: app.state.workouts.map(stripDerived), kv: app.state.kv };
      if (download(`runback-backup-${dateStr(app.d.todayDn)}.json`, JSON.stringify(data), 'application/json')) app.toast('Backup saved');
    };
    root.querySelector('[data-csv]').onclick = () => { if (download(`runback-runs-${dateStr(app.d.todayDn)}.csv`, workoutsCsv(app.d.runs), 'text/csv')) app.toast('Runs exported'); };
    const fileIn = root.querySelector('[data-restore-file]');
    root.querySelector('[data-restore]').onclick = () => fileIn.click();
    fileIn.onchange = async () => {
      const f = fileIn.files[0]; if (!f) return;
      try {
        const parsed = parseBackup(await f.text());
        if (!(await confirmSheet({ title: 'Restore this backup?', message: `It contains ${parsed.workouts.length} runs${parsed.rejected ? ` (${parsed.rejected} invalid records will be skipped)` : ''}. Everything currently on this device${app.mode === 'demo' ? ' in demo mode' : ''} will be replaced.`, confirm: 'Restore' }))) return;
        await app.store.replaceAll(parsed); resetOnboarding(); await app.reloadAll(); app.toast('Backup restored');
      } catch (e) { app.toast(e.message); } finally { fileIn.value = ''; }
    };
    root.querySelector('[data-wipe]').onclick = async () => {
      if (!(await confirmSheet({ title: 'Delete all data?', message: 'This permanently deletes all runs, reflections, plans, settings and demo data stored by Runback on this device. Consider a backup first. This can’t be undone.', confirm: 'Delete everything', danger: true }))) return;
      await app.wipeEverything(); resetOnboarding(); app.toast('All data deleted');
    };
    root.querySelector('[data-demo]')?.addEventListener('click', async () => {
      await app.switchMode('demo');
      const demo = buildDemo(app.d.todayDn);
      await app.store.replaceAll(demo); await app.reloadAll();
    });
    root.querySelector('[data-demo-exit]')?.addEventListener('click', () => app.switchMode('real'));
  },
};

const ProfilePage = {
  title: () => 'Profile',
  render(app) {
    const p = app.kv.profile || {};
    return `<h1 class="large-title">Profile</h1>
      <div class="field" style="margin-top:16px"><label for="pn">Name</label><input class="input" id="pn" maxlength="40" value="${esc(p.name || '')}"></div>
      <div class="field"><div class="label">Preferred running days</div><div class="chips days">${WEEKDAYS_SHORT.map((w, i) => `<button class="chip" data-day="${i}" aria-pressed="${(p.preferredDays || []).includes(i)}">${w}</button>`).join('')}</div></div>
      <div class="field"><div class="label">Weekly goal (runs)</div><div class="chips">${[1, 2, 3, 4, 5].map((n) => `<button class="chip" data-wg="${n}" aria-pressed="${(p.weeklyGoal || 2) === n}">${n}</button>`).join('')}</div></div>
      <div class="field"><div class="label">Units</div><div class="seg"><button data-u="km" aria-pressed="${(p.units || 'km') === 'km'}">Kilometres</button><button data-u="mi" aria-pressed="${p.units === 'mi'}">Miles</button></div></div>
      <div class="field"><div class="label">What’s made running harder</div><div class="chips">${Object.entries(BARRIERS).map(([k, v]) => `<button class="chip" data-br="${k}" aria-pressed="${(p.barriers || []).includes(k)}">${v}</button>`).join('')}</div></div>
      <div class="section"><div class="section-head"><h2 class="section-title">Previous running (self-reported)</h2></div><p class="small faint">Used for Then vs Now only when there’s no imported history.</p>
        <div class="input-row"><div class="field"><label for="pf">How often</label><select class="input" id="pf"><option value="">—</option>${[['1', 'Once a week'], ['2', 'Twice a week'], ['3', '3 times a week'], ['4', '4+ times a week']].map(([k, v]) => `<option value="${k}" ${p.prevFrequency === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="field"><label for="pd">How far</label><select class="input" id="pd"><option value="">—</option>${[['lt3', 'Under 3 km'], ['3to5', '3–5 km'], ['5to10', '5–10 km'], ['10plus', '10 km+']].map(([k, v]) => `<option value="${k}" ${p.prevDistance === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div></div>
      <button class="btn btn-primary btn-block" data-save>Save</button>`;
  },
  mount(root, app) {
    const p = { ...(app.kv.profile || {}) };
    p.preferredDays = [...(p.preferredDays || [])]; p.barriers = [...(p.barriers || [])];
    root.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { const v = Number(b.dataset.day); p.preferredDays = p.preferredDays.includes(v) ? p.preferredDays.filter((x) => x !== v) : [...p.preferredDays, v].sort(); b.setAttribute('aria-pressed', p.preferredDays.includes(v)); });
    root.querySelectorAll('[data-br]').forEach((b) => b.onclick = () => { const v = b.dataset.br; p.barriers = p.barriers.includes(v) ? p.barriers.filter((x) => x !== v) : [...p.barriers, v]; b.setAttribute('aria-pressed', p.barriers.includes(v)); });
    root.querySelectorAll('[data-wg]').forEach((b) => b.onclick = () => { p.weeklyGoal = Number(b.dataset.wg); root.querySelectorAll('[data-wg]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
    root.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => { p.units = b.dataset.u; root.querySelectorAll('[data-u]').forEach((x) => x.setAttribute('aria-pressed', x === b)); });
    root.querySelector('[data-save]').onclick = async () => {
      p.name = root.querySelector('#pn').value.trim() || p.name; p.prevFrequency = root.querySelector('#pf').value || null; p.prevDistance = root.querySelector('#pd').value || null;
      await app.setKV('profile', p, { render: false }); app.back(); app.toast('Saved');
    };
  },
};

const GoalPage = {
  title: () => 'Goal',
  render(app) {
    const j = app.d.journey, g = j?.goal || {};
    return `<h1 class="large-title">Comeback goal</h1><p class="subtitle">${esc(goalTitle(g))} — ${esc(goalDescription(g))}. ${esc(app.d.goal?.label || '')}</p>
      <div class="field" style="margin-top:16px"><label for="gt">Goal</label><select class="input" id="gt">${[['consistency', 'Run regularly again'], ['maintain', 'Maintain my running routine'], ['fiveK', 'Run 5K again'], ['tenK', 'Work towards 10K'], ['custom', 'Personal challenge']].map(([k, v]) => `<option value="${k}" ${g.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="input-row" data-weekly><div class="field"><label for="gp">Runs per week</label><input class="input" id="gp" type="number" min="1" max="7" value="${g.perWeek || app.d.weeklyGoal}"></div><div class="field"><label for="gw">Weeks</label><input class="input" id="gw" type="number" min="1" max="52" value="${g.weeks || 8}"></div></div>
      <div data-custom><div class="field"><label for="gc">Challenge name</label><input class="input" id="gc" maxlength="40" value="${esc(g.title || '')}"></div><div class="input-row"><div class="field"><label for="gn">Target</label><input class="input" id="gn" type="number" min="1" value="${g.target || 20}"></div><div class="field"><label for="gm">Measured in</label><select class="input" id="gm"><option value="runs" ${g.metric !== 'distance' ? 'selected' : ''}>Runs</option><option value="distance" ${g.metric === 'distance' ? 'selected' : ''}>Kilometres</option></select></div></div></div>
      <button class="btn btn-primary btn-block" data-save>Save goal</button>
      <p class="small faint" style="margin-top:14px">Changing the goal keeps your runs and history. To keep this goal as a finished chapter and set a new one, start a new journey from the Journey tab.</p>`;
  },
  mount(root, app) {
    const sel = root.querySelector('#gt');
    const sync = () => { root.querySelector('[data-weekly]').style.display = ['consistency', 'maintain'].includes(sel.value) ? '' : 'none'; root.querySelector('[data-custom]').style.display = sel.value === 'custom' ? '' : 'none'; };
    sel.onchange = sync; sync();
    root.querySelector('[data-save]').onclick = async () => {
      const t = sel.value;
      const goal = ['consistency', 'maintain'].includes(t) ? { type: t, perWeek: Math.min(7, Math.max(1, Number(root.querySelector('#gp').value) || 2)), weeks: Math.min(52, Math.max(1, Number(root.querySelector('#gw').value) || 8)) }
        : t === 'custom' ? { type: t, title: root.querySelector('#gc').value.trim() || null, target: Math.max(1, Number(root.querySelector('#gn').value) || 1), metric: root.querySelector('#gm').value } : { type: t };
      const journeys = [...(app.kv.journeys || [])];
      if (!journeys.length) journeys.push({ id: uid('j-'), startDn: app.d.comebackStartDn, goal, createdAt: Date.now() });
      else journeys[journeys.length - 1] = { ...journeys[journeys.length - 1], goal };
      await app.setKV('journeys', journeys, { render: false }); app.back(); app.toast('Goal updated');
    };
  },
};

const ComebackPage = {
  title: () => 'Comeback',
  render(app) {
    const d = app.d, a = d.analysis, u = app.units, b = d.baseline;
    const ov = d.settings.baselineOverride;
    const periods = a.periods.slice(-6).reverse();
    return `<h1 class="large-title">Comeback & baseline</h1><p class="subtitle">Runback suggests these from your data. You know your story best — adjust anything.</p>
      <section class="section"><div class="section-head"><h2 class="section-title">Detected</h2></div><div class="panel small">
        ${!d.runs.length ? 'No running history yet.' : {
          returning: `Your most recent return began on <b>${fmtDay(a.firstRunBackDn)}</b>, after ${durationWords(a.breakLengthDays)} without recorded runs.`,
          'on-break': `No runs recorded for ${durationWords(a.daysSinceLast)}. A comeback starts with the next run.`,
          continuous: 'Your running looks continuous — no long gap detected.',
          'limited-history': `Your data starts on ${fmtDay(a.firstRunBackDn)}, so earlier running can’t be seen.`,
        }[a.state] || ''}
        ${a.dataStale ? `<p style="margin:8px 0 0" class="faint">Your imported data ends on ${fmtDay(a.dataEndDn)}. Time after that isn’t treated as a break.</p>` : ''}
        ${a.suggestedStartDn != null && a.suggestedStartDn !== d.comebackStartDn ? `<button class="btn btn-secondary btn-sm" style="margin-top:12px" data-use-suggested>Use ${fmtDay(a.suggestedStartDn)} as the start</button>` : ''}</div></section>
      <section class="section"><div class="field"><label for="cs">Comeback start date</label><input class="input" type="date" id="cs" value="${dateStr(d.comebackStartDn)}" max="${dateStr(d.todayDn)}"></div>
        <div class="field"><label for="bd">Gap that counts as a break</label><select class="input" id="bd">${[14, 21, 28, 42, 56, 90].map((n) => `<option value="${n}" ${d.settings.breakDays === n ? 'selected' : ''}>${n} days${n === 28 ? ' (default)' : ''}</option>`).join('')}</select><p class="xsmall faint" style="margin-top:6px">Used to spot breaks in your history. A gap only means no runs were recorded.</p></div></section>
      <section class="section"><div class="section-head"><h2 class="section-title">Historical baseline</h2></div>
        <p class="small muted">Then vs Now compares against this period. ${b ? `Currently ${ov ? 'your custom period' : 'detected'}: <b>${fmtDay(b.startDn)} – ${fmtDay(b.endDn)}</b> (${b.count} runs, ${b.perWeek.toFixed(1)}/week${b.medianDistM ? `, typically ${fmtDist(b.medianDistM, u)}` : ''}).` : 'No baseline period yet.'}</p>
        ${periods.length ? `<div class="list" style="margin:10px 0">${periods.map((p) => `<button class="list-row" data-period="${p.startDn},${p.endDn}"><div class="grow"><div class="t">${fmtMonthYear(p.startDn)} – ${fmtMonthYear(p.endDn)}</div><div class="s">${p.count} runs · ${p.perWeek.toFixed(1)}/week${p.medianPace ? ` · ${fmtPace(p.medianPace, u)}` : ''}</div></div>${b && b.startDn === p.startDn && b.endDn === p.endDn ? '<span class="tag accent">In use</span>' : ''}</button>`).join('')}</div>` : ''}
        <div class="input-row"><div class="field"><label for="bs">Custom from</label><input class="input" type="date" id="bs" value="${b ? dateStr(b.startDn) : ''}"></div><div class="field"><label for="be">to</label><input class="input" type="date" id="be" value="${b ? dateStr(b.endDn) : ''}"></div></div>
        ${ov ? '<button class="btn btn-ghost btn-sm" data-auto>Go back to automatic baseline</button>' : ''}</section>
      <button class="btn btn-primary btn-block" data-save style="margin-top:10px">Save</button>`;
  },
  mount(root, app) {
    const d = app.d;
    let override = d.settings.baselineOverride || null;
    const save = async (startDn) => {
      const breakDays = Number(root.querySelector('#bd').value);
      const bs = root.querySelector('#bs').value, be = root.querySelector('#be').value;
      if (bs && be && isValidDateStr(bs) && isValidDateStr(be)) {
        const s = dayNum(bs), e = dayNum(be);
        if (e < s) return app.toast('The baseline end date must be after its start.');
        if (!d.baseline || s !== d.baseline.startDn || e !== d.baseline.endDn) override = { startDn: s, endDn: e };
      }
      const journeys = [...(app.kv.journeys || [])];
      if (journeys.length) journeys[0] = { ...journeys[0], startDn };
      else journeys.push({ id: uid('j-'), startDn, goal: { type: 'consistency', perWeek: d.weeklyGoal, weeks: 8 }, createdAt: Date.now() });
      if (journeys.length > 1 && startDn > journeys[1].startDn) return app.toast('The comeback start must be before your later journeys began.');
      await app.setKV('journeys', journeys, { render: false });
      await app.setKV('settings', { ...d.settings, breakDays, baselineOverride: override }, { render: false });
      app.back(); app.toast('Comeback updated');
    };
    root.querySelector('[data-use-suggested]')?.addEventListener('click', () => { root.querySelector('#cs').value = dateStr(d.analysis.suggestedStartDn); });
    root.querySelectorAll('[data-period]').forEach((b) => b.onclick = () => { const [s, e] = b.dataset.period.split(',').map(Number); root.querySelector('#bs').value = dateStr(s); root.querySelector('#be').value = dateStr(e); app.toast('Period selected — tap Save to use it'); });
    root.querySelector('[data-auto]')?.addEventListener('click', async () => { await app.setKV('settings', { ...d.settings, baselineOverride: null }); });
    root.querySelector('[data-save]').onclick = () => { const v = root.querySelector('#cs').value; if (!isValidDateStr(v)) return app.toast('Choose a start date.'); save(Math.min(dayNum(v), d.todayDn)); };
  },
};

const PlaylistsPage = {
  title: () => 'Comeback Playlist',
  render(app) {
    const pls = playlists(app);
    return `<h1 class="large-title">Comeback Playlist</h1><p class="subtitle">Save links to the playlists that get you out of the door — Apple Music, or anywhere else. Pick one as your pre-run playlist and it appears on Today.</p>
      <div class="list" style="margin-top:16px">${pls.map((p) => `<div class="list-row"><span class="ic">${icon.music}</span><div class="grow"><div class="t">${esc(p.title)}</div><div class="s" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.url)}</div></div><button class="chip" data-pre="${p.id}" aria-pressed="${!!p.preRun}" style="min-height:36px;font-size:13px">Pre-run</button><button class="icon-btn" data-open="${p.id}" aria-label="Open ${esc(p.title)}">${icon.share}</button><button class="icon-btn" data-rm="${p.id}" aria-label="Remove ${esc(p.title)}">${icon.trash}</button></div>`).join('') || '<div class="list-row"><div class="grow s muted">No playlists yet.</div></div>'}</div>
      <div class="section"><div class="field"><label for="plt">Name</label><input class="input" id="plt" maxlength="60" placeholder="e.g. Back on the road"></div><div class="field"><label for="plu">Link</label><input class="input" id="plu" type="url" inputmode="url" placeholder="https://music.apple.com/…"></div><button class="btn btn-secondary btn-block" data-add>${icon.plus} Save playlist</button></div>
      <p class="list-note" style="padding-left:0;margin-top:16px">Links open in your music app or browser. In-app playback and listening history from your earlier running years need Apple Music permissions and are planned for the native iOS app.</p>`;
  },
  mount(root, app) {
    const pls = playlists(app);
    root.querySelector('[data-add]').onclick = async () => {
      const title = root.querySelector('#plt').value.trim(), url = validPlaylistUrl(root.querySelector('#plu').value.trim());
      if (!title || !url) return app.toast('Add a name and a full https:// link.');
      await app.setKV('playlists', [...pls, { id: uid('pl-'), title, url, provider: 'links', preRun: !pls.length }]);
    };
    root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => app.setKV('playlists', pls.filter((p) => p.id !== b.dataset.rm)));
    root.querySelectorAll('[data-pre]').forEach((b) => b.onclick = () => app.setKV('playlists', pls.map((p) => ({ ...p, preRun: p.id === b.dataset.pre ? !p.preRun : false }))));
    root.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => window.open(pls.find((p) => p.id === b.dataset.open).url, '_blank', 'noopener'));
  },
};

const PrivacyPage = {
  title: () => 'Privacy',
  render() {
    return `<h1 class="large-title">Privacy</h1>
      <div class="section"><h3>Everything stays on this device</h3><p class="muted">Runback has no account, no server and no analytics. Your runs, reflections and settings are stored in this browser’s local database (IndexedDB) and never leave it unless you export a backup.</p></div>
      <div class="section"><h3>Apple Health imports</h3><p class="muted">Your export is read locally, in the background. Runback keeps only running workouts — date, time, duration, distance and, where present, heart rate, cadence, elevation, indoor/outdoor and source. Everything else in the export is discarded, and the export file itself is not kept. Route shapes are saved only if you switch that on.</p></div>
      <div class="section"><h3>Nothing invented</h3><p class="muted">If a measurement is missing, Runback shows it as missing. Implausible values are left out rather than guessed, and comparisons say when there isn’t enough data.</p></div>
      <div class="section"><h3>Sharing</h3><p class="muted">Achievement cards are created on your device. They never include routes, locations, heart rate or your name, and totals are only added if you turn them on.</p></div>
      <div class="section"><h3>Your control</h3><p class="muted">Back up, restore, export your runs as CSV, or permanently delete everything from Settings at any time.</p></div>
      <div class="section"><h3>Not medical advice</h3><p class="muted">Runback describes your running habits. It doesn’t assess health or fitness. If you’re returning after injury or illness, check with a health professional.</p></div>`;
  },
};
export const pages = { settings: SettingsPage, profile: ProfilePage, goal: GoalPage, comeback: ComebackPage, playlists: PlaylistsPage, privacy: PrivacyPage };
