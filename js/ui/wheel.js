// Scroll wheel picker (iOS-style) for durations and minute counts. Each column snaps to a value;
// the row in the middle band is the selection. Works with touch, mouse wheel, tap and arrow keys.
import { esc } from './dom.js';

const ROW = 34; // px, must match .wheel-item height in app.css

/**
 * @param {string} name   data-wheel name
 * @param {{key:string, values:number[], unit:string, label:string, selected:number, fmt?:(n:number)=>string}[]} cols
 */
export function wheelHtml(name, cols, { label = '' } = {}) {
  return `<div class="wheel" data-wheel="${esc(name)}" role="group" ${label ? `aria-label="${esc(label)}"` : ''}>${cols.map((c) => {
    const idx = Math.max(0, c.values.indexOf(c.selected));
    return `<div class="wheel-cell"><div class="wheel-col" tabindex="0" role="spinbutton" data-key="${c.key}" aria-label="${esc(c.label)}" aria-valuenow="${c.values[idx]}" aria-valuemin="${c.values[0]}" aria-valuemax="${c.values[c.values.length - 1]}" data-idx="${idx}">
      ${c.values.map((v, i) => `<div class="wheel-item${i === idx ? ' sel' : ''}" data-i="${i}" data-v="${v}">${esc(c.fmt ? c.fmt(v) : String(v))}</div>`).join('')}</div><span class="wheel-unit" aria-hidden="true">${esc(c.unit)}</span></div>`;
  }).join('')}</div>`;
}

/** Wires a rendered wheel. Adds el.wheel = { get(), set(values, smooth) }. */
export function mountWheel(el, onChange) {
  const cols = [...el.querySelectorAll('.wheel-col')];
  const items = (col) => col.querySelectorAll('.wheel-item');
  const select = (col, i, { scroll = false, smooth = false } = {}) => {
    const its = items(col);
    i = Math.max(0, Math.min(its.length - 1, i));
    const prev = Number(col.dataset.idx);
    col.dataset.idx = String(i);
    its.forEach((x, k) => x.classList.toggle('sel', k === i));
    col.setAttribute('aria-valuenow', its[i].dataset.v);
    col.setAttribute('aria-valuetext', `${its[i].textContent} ${col.nextElementSibling?.textContent || ''}`.trim());
    if (scroll) col.scrollTo({ top: i * ROW, behavior: smooth ? 'smooth' : 'instant' });
    if (prev !== i) onChange?.(get());
  };
  const get = () => Object.fromEntries(cols.map((c) => [c.dataset.key, Number(items(c)[Number(c.dataset.idx)].dataset.v)]));
  for (const col of cols) {
    // Position once the column is laid out (sheets animate in), and ignore scroll events until then —
    // otherwise an early scroll at 0 would overwrite the starting value.
    let ready = false, t = null, tries = 0;
    const place = () => {
      if (!col.isConnected) return;
      if (++tries > 240) { ready = true; return; } // give up after ~4 s rather than loop forever
      if (col.clientHeight === 0) { requestAnimationFrame(place); return; }
      col.scrollTop = Number(col.dataset.idx) * ROW;
      if (Math.abs(col.scrollTop - Number(col.dataset.idx) * ROW) > 1) { requestAnimationFrame(place); return; }
      setTimeout(() => { ready = true; }, 50);
    };
    requestAnimationFrame(place);
    const settle = () => { clearTimeout(t); t = null; if (ready) select(col, Math.round(col.scrollTop / ROW)); };
    col.addEventListener('scroll', () => {
      if (!ready) return;
      // live highlight while scrolling; commit when it stops
      const i = Math.round(col.scrollTop / ROW);
      items(col).forEach((x, k) => x.classList.toggle('sel', k === i));
      clearTimeout(t); t = setTimeout(settle, 120);
    }, { passive: true });
    col.addEventListener('scrollend', settle);
    col.addEventListener('click', (e) => { const it = e.target.closest('.wheel-item'); if (it) select(col, Number(it.dataset.i), { scroll: true, smooth: true }); });
    col.addEventListener('keydown', (e) => {
      const step = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[e.key];
      if (step) { e.preventDefault(); select(col, Number(col.dataset.idx) + step, { scroll: true }); }
    });
  }
  el.wheel = {
    get,
    set(values, smooth = true) {
      for (const col of cols) {
        if (!(col.dataset.key in values)) continue;
        const i = [...items(col)].findIndex((x) => Number(x.dataset.v) === values[col.dataset.key]);
        if (i >= 0) select(col, i, { scroll: true, smooth });
      }
    },
  };
  return el.wheel;
}

export const range = (a, b, step = 1) => { const out = []; for (let v = a; v <= b; v += step) out.push(v); return out; };
