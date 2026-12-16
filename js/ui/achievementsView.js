// Achievements: grid, detail, gentle celebration, and a shareable branded image card.
// Share cards contain no route, location, heart rate or dates unless the user opts in.
import { icon, esc } from './dom.js';
import { openSheet } from './sheets.js';
import { fmtDay, fmtMonthYear } from '../core/dates.js';
import { fmtDist } from '../core/units.js';
import { isNative } from '../native/health.js';

export function achievementGrid(achievements) {
  return `<div class="ach-grid">${achievements.map((a) => `<button class="ach ${a.earned ? '' : 'locked'}" data-ach="${a.id}" ${a.earned ? '' : 'aria-disabled="true"'}><span class="medal">${a.earned ? icon.star : icon.flag}</span><b>${esc(a.title)}</b><span>${a.earned ? fmtDay(a.dn) : esc(a.desc)}</span></button>`).join('')}</div>`;
}
export function bindAchievementGrid(root, app) {
  root.querySelectorAll('[data-ach]').forEach((b) => b.onclick = () => { const a = app.d.achievements.find((x) => x.id === b.dataset.ach); if (a?.earned) openAchievement(app, a); });
}

export function celebrateNew(app, list) { openAchievement(app, list[0], true); }

export function openAchievement(app, a, fresh = false) {
  const d = app.d;
  const opts = { stats: false, date: true };
  openSheet({
    title: fresh ? 'New milestone' : a.title,
    body: `<div style="text-align:center;padding:4px 0 8px"><canvas data-card width="1080" height="1350" style="width:min(100%,300px);border-radius:18px;aspect-ratio:4/5;box-shadow:0 10px 40px rgba(0,0,0,.3)"></canvas></div>
      ${fresh ? `<p style="text-align:center;font-size:20px;font-weight:600;margin:10px 0 2px">${esc(a.title)}</p>` : ''}
      <p class="muted" style="text-align:center">${esc(a.desc)} Earned ${fmtDay(a.dn)}.</p>
      <div class="list" style="margin:14px 0">
        <div class="list-row"><div class="grow"><div class="t">Show month</div><div class="s">e.g. “${fmtMonthYear(a.dn)}”</div></div><label class="switch"><input type="checkbox" data-opt="date" checked aria-label="Show month"><span></span></label></div>
        <div class="list-row"><div class="grow"><div class="t">Include comeback totals</div><div class="s">Runs and distance since returning. Off by default.</div></div><label class="switch"><input type="checkbox" data-opt="stats" aria-label="Include comeback totals"><span></span></label></div>
      </div>
      <p class="xsmall faint" style="text-align:center;margin-bottom:14px">Cards never include routes, locations, heart rate or your name.</p>
      <div class="btn-row"><button class="btn btn-primary" data-share>${icon.share} Share image</button><button class="btn btn-secondary" data-dl>${icon.download} Save</button></div>`,
    onMount: (s) => {
      const canvas = s.querySelector('[data-card]');
      const redraw = () => drawCard(canvas, a, opts.stats ? { runs: d.totals.runs, dist: d.totals.distanceM > 0 ? fmtDist(d.totals.distanceM, app.units, 0) : null } : null, opts.date);
      s.querySelectorAll('[data-opt]').forEach((i) => i.onchange = () => { opts[i.dataset.opt] = i.checked; redraw(); });
      document.fonts?.ready.then(redraw); redraw();
      const blob = () => new Promise((res) => canvas.toBlob(res, 'image/png'));
      const fname = `runback-${a.id}.png`;
      const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
      s.querySelector('[data-dl]').onclick = async () => {
        if (framed || isNative()) { // downloads are blocked in embedded previews: show the image to press-and-hold / right-click save
          const img = new Image(); img.src = canvas.toDataURL('image/png'); img.alt = a.title; img.style.cssText = 'width:min(100%,300px);border-radius:18px';
          canvas.replaceWith(img); s.querySelector('[data-dl]').textContent = 'Press and hold (or right-click) the image to save'; return;
        }
        const b = await blob(); const url = URL.createObjectURL(b); const el = Object.assign(document.createElement('a'), { href: url, download: fname }); document.body.append(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); };
      s.querySelector('[data-share]').onclick = async () => {
        const b = await blob(); const file = new File([b], fname, { type: 'image/png' });
        if (!framed && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: a.title }); } catch { /* cancelled */ } }
        else s.querySelector('[data-dl]').click();
      };
    },
  });
}

export function drawCard(canvas, a, stats, showDate) {
  const c = canvas.getContext('2d'), W = 1080, H = 1350;
  const font = (w, px) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  c.fillStyle = '#131314'; c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(W * 0.85, H * 0.1, 40, W * 0.85, H * 0.1, 900);
  g.addColorStop(0, 'rgba(185,245,105,0.22)'); g.addColorStop(1, 'rgba(185,245,105,0)');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // brand
  c.font = font(700, 64); c.textBaseline = 'alphabetic';
  c.fillStyle = '#f3f3ee'; c.fillText('run', 90, 160);
  const rw = c.measureText('run').width;
  c.fillStyle = '#b9f569'; c.fillText('back.', 90 + rw, 160);
  // medal
  c.beginPath(); c.arc(180, 470, 90, 0, Math.PI * 2); c.fillStyle = '#b9f569'; c.fill();
  c.fillStyle = '#131314'; c.beginPath();
  const cx = 180, cy = 470, R = 46, r = 19;
  for (let i = 0; i < 10; i++) { const ang = -Math.PI / 2 + (i * Math.PI) / 5; const rad = i % 2 ? r : R; c.lineTo(cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)); }
  c.closePath(); c.fill();
  c.fillStyle = 'rgba(243,243,238,0.55)'; c.font = font(600, 34); c.fillText('COMEBACK MILESTONE', 90, 680);
  c.fillStyle = '#f3f3ee'; c.font = font(700, 124); c.fillText(a.title, 84, 820);
  c.fillStyle = 'rgba(243,243,238,0.72)'; c.font = font(400, 46); c.fillText(a.desc, 90, 900);
  if (stats) {
    c.fillStyle = '#b9f569'; c.font = font(700, 88); c.fillText(String(stats.runs), 90, 1090);
    c.fillStyle = 'rgba(243,243,238,0.55)'; c.font = font(500, 34); c.fillText('runs since returning', 90, 1140);
    if (stats.dist) { c.fillStyle = '#b9f569'; c.font = font(700, 88); c.fillText(stats.dist, 560, 1090); c.fillStyle = 'rgba(243,243,238,0.55)'; c.font = font(500, 34); c.fillText('since returning', 560, 1140); }
  }
  c.fillStyle = 'rgba(243,243,238,0.45)'; c.font = font(500, 34);
  c.fillText(showDate ? fmtMonthYear(a.dn) : 'Becoming a runner again', 90, 1250);
}
