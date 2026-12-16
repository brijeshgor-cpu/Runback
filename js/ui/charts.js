// Understated SVG charts, drawn at the container's real width (crisp text at any size).
// Single-series lime bars on a neutral grid; hover/tap tooltips; a table view for accessibility.
import { esc } from './dom.js';

const registry = new WeakMap();
let resizeBound = false;

/** Returns a placeholder; call mountCharts(root) after inserting into the DOM. */
export function barChart(spec) {
  const id = 'c' + Math.random().toString(36).slice(2, 9);
  pending.set(id, spec);
  const table = spec.table ? `<details class="table-view"><summary>Show as table</summary><div class="table-scroll"><table><thead><tr>${spec.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${spec.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : '';
  return `<div class="chart-wrap" data-chart="${id}" style="height:${spec.height || 170}px" role="img" aria-label="${esc(spec.label || 'Chart')}"></div>${spec.legend ? `<div class="legend">${spec.legend.map((l) => `<span><i style="background:${l.color}"></i>${esc(l.label)}</span>`).join('')}</div>` : ''}${table}`;
}
const pending = new Map();

export function mountCharts(root) {
  root.querySelectorAll('[data-chart]').forEach((el) => {
    const spec = pending.get(el.dataset.chart);
    if (!spec) return;
    pending.delete(el.dataset.chart);
    registry.set(el, spec);
    draw(el, spec);
  });
  if (!resizeBound) {
    resizeBound = true;
    let t;
    addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => document.querySelectorAll('[data-chart]').forEach((el) => registry.has(el) && draw(el, registry.get(el))), 120); });
  }
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function draw(el, spec) {
  const W = Math.max(240, el.clientWidth || 320), H = spec.height || 170;
  const padL = spec.yAxis === false ? 0 : 30, padR = 4, padT = spec.markers?.length ? 22 : 8, padB = 22;
  const n = spec.bars.length;
  const max = niceMax(Math.max(...spec.bars.map((b) => b.value || 0), spec.minMax || 0));
  const iw = W - padL - padR, ih = H - padT - padB;
  const slot = iw / Math.max(1, n);
  const gap = slot >= 10 ? 2 : slot >= 4 ? 1 : 0;
  const bw = Math.max(1, slot - gap);
  const x = (i) => padL + i * slot + gap / 2;
  const y = (v) => padT + ih - (v / max) * ih;
  let svg = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  // shaded ranges (e.g. the break)
  for (const s of spec.shades || []) {
    const x0 = x(s.from) - gap / 2, x1 = x(s.to) + slot - gap / 2;
    svg += `<rect class="break" x="${x0}" y="${padT}" width="${Math.max(0, x1 - x0)}" height="${ih}" rx="6"/>`;
    if (s.label && x1 - x0 > 34) svg += `<text x="${(x0 + x1) / 2}" y="${padT + 14}" text-anchor="middle">${esc(s.label)}</text>`;
  }
  // grid
  if (spec.yAxis !== false) for (const f of [0, 0.5, 1]) {
    const gy = y(max * f);
    svg += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${gy}" y2="${gy}"/>`;
    svg += `<text x="${padL - 6}" y="${gy + 4}" text-anchor="end">${esc(spec.yFormat ? spec.yFormat(max * f) : Math.round(max * f))}</text>`;
  } else svg += `<line class="grid" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>`;
  // bars: rounded data-end, square at the baseline
  spec.bars.forEach((b, i) => {
    if (!b.value) return;
    const bx = x(i), by = y(b.value), bh = Math.max(1.5, padT + ih - by);
    const r = Math.min(4, bw / 2, bh);
    const path = `M${bx},${by + bh}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${by + bh}Z`;
    svg += `<path class="${b.cls || 'bar-now'}" d="${path}"/>`;
  });
  // markers
  for (const m of spec.markers || []) {
    const mx = x(m.at) + bw / 2;
    svg += `<line class="marker" x1="${mx}" x2="${mx}" y1="${padT - 2}" y2="${padT + ih}"/>`;
    svg += `<text x="${Math.min(W - 4, Math.max(4, mx))}" y="${padT - 7}" text-anchor="${mx > W - 50 ? 'end' : mx < 50 ? 'start' : 'middle'}" style="fill:var(--accent-ink);font-weight:600">${esc(m.label)}</text>`;
  }
  // x labels (sparse)
  const labels = spec.xLabels || [];
  let lastX = -1e9;
  for (const l of labels) {
    const lx = x(l.at) + bw / 2;
    if (lx - lastX < (spec.labelSpacing || 54)) continue;
    lastX = lx;
    svg += `<text x="${lx}" y="${H - 6}" text-anchor="${lx < 20 ? 'start' : lx > W - 20 ? 'end' : 'middle'}">${esc(l.text)}</text>`;
  }
  svg += '</svg><div class="tooltip" aria-hidden="true"></div>';
  el.innerHTML = svg;
  const tip = el.querySelector('.tooltip');
  const svgEl = el.querySelector('svg');
  const show = (e) => {
    const rect = svgEl.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.floor((px - padL) / slot);
    const b = spec.bars[i];
    if (!b || !b.tip) { tip.classList.remove('show'); return; }
    tip.innerHTML = b.tip;
    tip.style.left = `${Math.min(rect.width - 70, Math.max(70, x(i) + bw / 2))}px`;
    tip.style.top = `${Math.max(36, y(b.value || 0))}px`;
    tip.classList.add('show');
  };
  svgEl.addEventListener('pointermove', show);
  svgEl.addEventListener('pointerdown', show);
  svgEl.addEventListener('pointerleave', () => tip.classList.remove('show'));
}

export function ring(fraction, { size = 76, stroke = 7, label = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, fraction || 0));
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label || `${Math.round(f * 100)}%`)}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--bg-elev-2)" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--accent)" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - f)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="var(--text)" font-size="${size * 0.22}" font-weight="650" font-family="inherit">${Math.round(f * 100)}%</text></svg>`;
}

export function routeSvg(points) {
  if (!points?.length) return '';
  const lats = points.map((p) => p[0]), lons = points.map((p) => p[1]);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const xs = lons.map((l) => l * k), ys = lats.map((l) => -l);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = maxX - minX || 1e-6, h = maxY - minY || 1e-6, s = Math.min(280 / w, 150 / h);
  const ox = (320 - w * s) / 2, oy = (180 - h * s) / 2;
  const d = xs.map((xv, i) => `${i ? 'L' : 'M'}${(ox + (xv - minX) * s).toFixed(1)},${(oy + (ys[i] - minY) * s).toFixed(1)}`).join('');
  return `<svg class="route-svg" viewBox="0 0 320 180" role="img" aria-label="Route shape"><path d="${d}"/></svg>`;
}
