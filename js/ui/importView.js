// Apple Health import screen: instructions, local-only processing with progress, and a clear summary.
import { importHealthFile } from '../import/importer.js';
import { icon, esc } from './dom.js';
import { fmtDay, dayNum } from '../core/dates.js';

export const HOW_TO_EXPORT = `
  <ol class="steps">
    <li>On your iPhone, open the <b>Health</b> app.</li>
    <li>Tap your <b>profile picture</b> (top right).</li>
    <li>Scroll down and tap <b>Export All Health Data</b>, then <b>Export</b>. This can take a few minutes.</li>
    <li>Save the file (<b>export.zip</b>) to Files, or AirDrop it to the device you’re using now.</li>
    <li>Choose it below. If your browser can’t open ZIP files, unzip it and choose <b>export.xml</b>.</li>
  </ol>`;

export const PRIVACY_NOTE = `<div class="banner">${icon.shield}<div>Your export is read <b>on this device only</b>. Nothing is uploaded. Runback keeps just your running workouts and discards everything else in the file, including the file itself.</div></div>`;

/** Renders the picker+progress+summary into `el`. onDone(record) after a successful import. */
export function mountImporter(el, app, { onDone, compact = false } = {}) {
  el.innerHTML = `
    <label class="drop" tabindex="0">
      <input type="file" accept=".zip,.xml,application/zip,text/xml,application/xml">
      <div style="color:var(--accent-ink)">${icon.upload.replace('<svg', '<svg style="width:30px;height:30px"')}</div>
      <div style="font-weight:600;margin-top:8px">Choose export.zip or export.xml</div>
      <div class="small faint">or drop it here</div>
    </label>
    <div class="field" style="display:flex;align-items:center;gap:14px;margin-top:16px">
      <div class="grow" style="flex:1"><div style="font-weight:500">Include route shapes</div><div class="small faint">Optional. Saves a simplified outline of outdoor routes on this device. Routes are never shown on shared cards.</div></div>
      <label class="switch"><input type="checkbox" data-routes aria-label="Include route shapes"><span></span></label>
    </div>
    <div data-status></div>`;
  const input = el.querySelector('input[type=file]');
  const drop = el.querySelector('.drop');
  const status = el.querySelector('[data-status]');
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) run(e.dataTransfer.files[0]); });
  input.addEventListener('change', () => input.files[0] && run(input.files[0]));

  let busy = false;
  async function run(file) {
    if (busy) return;
    busy = true;
    drop.style.display = 'none';
    status.innerHTML = `<div class="panel" style="margin-top:8px"><div style="display:flex;justify-content:space-between;gap:10px"><b data-phase>Opening ${esc(file.name)}</b><span class="faint small" data-pct></span></div><div class="bar" style="margin-top:12px"><i data-fill style="width:0%;animation:none;transition:width .2s"></i></div><p class="small faint" style="margin:10px 0 0">Large exports can take a minute or two. You can keep using your device.</p></div>`;
    const phase = status.querySelector('[data-phase]'), pct = status.querySelector('[data-pct]'), fill = status.querySelector('[data-fill]');
    try {
      const rec = await importHealthFile(app.store, file, {
        includeRoutes: el.querySelector('[data-routes]').checked,
        onProgress: (p) => { phase.textContent = p.phase; pct.textContent = `${Math.round(p.fraction * 100)}%`; fill.style.width = `${p.fraction * 100}%`; },
      });
      await app.load();
      status.innerHTML = summaryHtml(rec);
      onDone?.(rec);
    } catch (e) {
      status.innerHTML = `<div class="banner" role="alert">${icon.info}<div><b>That didn’t work.</b> ${esc(e.message)}</div></div><button class="btn btn-secondary btn-block" style="margin-top:12px" data-retry>Choose another file</button>`;
      status.querySelector('[data-retry]').onclick = () => { status.innerHTML = ''; drop.style.display = ''; input.value = ''; };
    } finally { busy = false; }
  }
}

export function summaryHtml(rec) {
  const skipped = Object.entries(rec.invalid || {});
  const skippedN = skipped.reduce((s, [, v]) => s + v, 0);
  const otherN = Object.values(rec.otherTypes || {}).reduce((s, v) => s + v, 0);
  const range = rec.rangeStart ? `${fmtDay(dayNum(rec.rangeStart))} – ${fmtDay(dayNum(rec.rangeEnd))}` : '—';
  return `<div class="panel" style="margin-top:8px" data-import-summary>
    <h3 style="display:flex;align-items:center;gap:8px"><span style="color:var(--accent-ink);display:inline-flex">${icon.check}</span> Import complete</h3>
    <dl class="kv" style="margin-top:14px">
      <dt>New running workouts</dt><dd data-added>${rec.added}</dd>
      ${rec.updated ? `<dt>Existing runs updated with extra detail</dt><dd>${rec.updated}</dd>` : ''}
      ${rec.alreadyImported ? `<dt>Already imported (unchanged)</dt><dd>${rec.alreadyImported}</dd>` : ''}
      ${rec.overlapSkipped ? `<dt>Same run recorded by another app</dt><dd>${rec.overlapSkipped}</dd>` : ''}
      ${rec.replacedManual ? `<dt>Manual entries replaced by imported data</dt><dd>${rec.replacedManual}</dd>` : ''}
      <dt>Running history covered</dt><dd>${range}</dd>
      ${skippedN ? `<dt>Running records skipped</dt><dd>${skippedN}</dd>` : ''}
      <dt>Other workouts ignored</dt><dd>${otherN}</dd>
      ${rec.routesAttached ? `<dt>Route shapes saved</dt><dd>${rec.routesAttached}</dd>` : ''}
    </dl>
    ${skippedN ? `<p class="small faint" style="margin-top:12px">Skipped because: ${skipped.map(([k, v]) => `${esc(k.toLowerCase())} (${v})`).join(', ')}. Nothing was guessed to fill the gaps.</p>` : ''}
    ${rec.exportDate ? `<p class="small faint" style="margin-top:8px">Your export was created on ${fmtDay(dayNum(rec.exportDate))}. Runs after that date will appear when you import a newer export or log them here.</p>` : ''}
  </div>`;
}

const ImportPage = {
  title: () => 'Apple Health',
  render(app) {
    const log = (app.kv.imports || []).filter((i) => !i.demo).slice().reverse();
    return `<h1 class="large-title">Apple Health</h1>
      <p class="subtitle">Import your running history from an Apple Health export. Import a fresh export any time — new runs are merged and duplicates are skipped.</p>
      ${PRIVACY_NOTE}
      <div class="section"><div class="section-head"><h2 class="section-title">How to export from iPhone</h2></div>${HOW_TO_EXPORT}</div>
      <div class="section" data-importer></div>
      <div class="section"><div class="section-head"><h2 class="section-title">Import history</h2></div>
        ${log.length ? `<div class="list">${log.map((i) => `<div class="list-row"><div class="grow"><div class="t">${esc(i.fileName || 'Export')}</div><div class="s">${new Date(i.at).toLocaleString()} · ${i.added} new run${i.added === 1 ? '' : 's'}${i.exportDate ? ` · export from ${fmtDay(dayNum(i.exportDate))}` : ''}</div></div></div>`).join('')}</div>`
          : '<p class="muted small">No imports yet.</p>'}
        <p class="list-note">This is a manual import. Automatic syncing with Apple Health is planned for the native iOS app and isn’t part of the web beta.</p>
      </div>`;
  },
  mount(root, app) {
    mountImporter(root.querySelector('[data-importer]'), app, {
      onDone: () => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-primary btn-block'; btn.style.marginTop = '14px'; btn.textContent = 'Review your comeback';
        btn.onclick = () => { app.stack = []; app.push('comeback'); };
        root.querySelector('[data-importer]').append(btn);
      },
    });
  },
};
export const pages = { import: ImportPage };
