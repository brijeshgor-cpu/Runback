// Bottom sheets (modal on desktop), confirmations and toasts.
import { esc } from './dom.js';

let current = null;
export function openSheet({ title = '', body = '', label = title, onMount, onClose, wide = false } = {}) {
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-backdrop';
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.tabIndex = -1;
  sheet.setAttribute('aria-label', label || 'Dialog');
  if (wide) sheet.style.width = 'min(680px, 100%)';
  sheet.innerHTML = `<div class="grabber"></div>${title ? `<div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>` : ''}<div class="sheet-body">${body}</div>`;
  document.body.append(back, sheet);
  const prevFocus = document.activeElement;
  requestAnimationFrame(() => { back.classList.add('open'); sheet.classList.add('open'); });
  const close = () => closeSheet();
  back.addEventListener('click', close);
  sheet.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  current = { back, sheet, onClose, onKey, prevFocus };
  onMount?.(sheet, close);
  setTimeout(() => sheet.querySelector('[autofocus]')?.focus() || sheet.focus?.(), 60);
  return { sheet, close };
}
export function closeSheet(immediate = false) {
  if (!current) return;
  const { back, sheet, onClose, onKey, prevFocus } = current;
  current = null;
  document.removeEventListener('keydown', onKey);
  back.classList.remove('open'); sheet.classList.remove('open');
  const rm = () => { back.remove(); sheet.remove(); };
  if (immediate) rm(); else setTimeout(rm, 320);
  onClose?.();
  prevFocus?.focus?.();
}
export function confirmSheet({ title, message, confirm = 'Confirm', danger = false, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    let done = false;
    openSheet({
      title, body: `<p class="muted">${message}</p><div class="btn-row" style="margin-top:18px"><button class="btn btn-secondary" data-no>${esc(cancel)}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${esc(confirm)}</button></div>`,
      onMount: (s, close) => {
        s.querySelector('[data-yes]').onclick = () => { done = true; resolve(true); close(); };
        s.querySelector('[data-no]').onclick = () => close();
      },
      onClose: () => { if (!done) resolve(false); },
    });
  });
}
let toastTimer;
/** Short status message. With { action, onAction } it shows a button (e.g. Undo) and stays up longer. */
export function toast(msg, { action = null, onAction = null } = {}) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.append(t); }
  t.textContent = msg;
  t.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-action'; b.textContent = action;
    b.onclick = () => { clearTimeout(toastTimer); t.classList.remove('show'); onAction?.(); };
    t.append(b);
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}
