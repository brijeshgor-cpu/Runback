// runback. — application shell: state, persistence, navigation.
import { openStore, DB_REAL, DB_DEMO, deleteDatabase } from './core/storage.js';
import { todayDn as getTodayDn } from './core/dates.js';
import { normaliseWorkout, stripDerived } from './core/model.js';
import { derive } from './engine/derive.js';
import { brand, icon, esc, $ } from './ui/dom.js';
import { mountCharts } from './ui/charts.js';
import { toast, closeSheet } from './ui/sheets.js';
import { renderOnboarding } from './ui/onboarding.js';
import * as Today from './ui/today.js';
import * as Journey from './ui/journey.js';
import * as Progress from './ui/progress.js';
import * as Insights from './ui/insightsView.js';
import * as Settings from './ui/settings.js';
import * as Planner from './ui/plannerView.js';
import * as Runs from './ui/runs.js';
import * as ImportView from './ui/importView.js';
import { celebrateNew } from './ui/achievementsView.js';
import { isNative, healthKitAvailable, nativeHealth } from './native/health.js';
import { syncHealth } from './import/healthSync.js';

const TABS = [
  { id: 'today', label: 'Today', icon: icon.today, view: Today },
  { id: 'journey', label: 'Journey', icon: icon.journey, view: Journey },
  { id: 'progress', label: 'Progress', icon: icon.progress, view: Progress },
  { id: 'insights', label: 'Insights', icon: icon.insights, view: Insights },
];
const PAGES = { ...Settings.pages, ...Planner.pages, ...Runs.pages, ...ImportView.pages, ...Journey.pages };

export const app = {
  store: null, mode: localStorage.getItem('runback.mode') === 'demo' ? 'demo' : 'real',
  state: { workouts: [], kv: {} }, d: null, tab: 'today', stack: [],

  async init() {
    applyTheme(localStorage.getItem('runback.theme') || 'dark');
    try { this.store = await openStore(this.mode === 'demo' ? DB_DEMO : DB_REAL); }
    catch (e) { document.body.innerHTML = `<div class="ob"><div class="ob-body"><h1>Storage unavailable</h1><p class="lead">Runback keeps your data on this device using IndexedDB, which this browser has blocked (private browsing can do this). ${esc(e.message || '')}</p></div></div>`; return; }
    await this.load();
    const hash = location.hash.replace('#', '');
    if (TABS.some((t) => t.id === hash)) this.tab = hash;
    addEventListener('hashchange', () => { const h = location.hash.replace('#', ''); if (TABS.some((t) => t.id === h) && h !== this.tab) { this.stack = []; this.tab = h; this.render(); } });
    addEventListener('scroll', () => $('.topbar')?.classList.toggle('scrolled', scrollY > 30), { passive: true });
    this.render();
    if (healthKitAvailable()) {
      this.syncHealth({ quiet: true });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.syncHealth({ quiet: true }); });
    }
  },

  /** iOS app only: pull new/deleted runs from Apple Health. Quiet syncs (launch, return to app) skip when not connected. */
  async syncHealth({ quiet = false, full = false, connect = false } = {}) {
    if (!healthKitAvailable() || this.mode === 'demo') return null;
    if (quiet && (!this.kv.healthSync?.connected || this._syncing || Date.now() - (this.kv.healthSync.lastAt || 0) < 60000)) return null;
    if (this._syncing) return this._syncing;
    const run = async () => {
      if (connect) await nativeHealth.requestAuthorization();
      const before = this.d ? this.d.achievements.filter((a) => a.earned).map((a) => a.id) : [];
      const rec = await syncHealth(this.store, nativeHealth, { full });
      await this.load();
      const changed = rec.last.added + rec.last.updated + rec.last.replacedManual + rec.last.deleted > 0;
      if (this.kv.profile?.onboarded && (changed || !quiet)) this.render();
      if (changed && this.kv.profile?.onboarded) {
        const fresh = this.d.achievements.filter((a) => a.earned && !before.includes(a.id));
        if (fresh.length) setTimeout(() => celebrateNew(this, fresh), 380);
      }
      return rec;
    };
    this._syncing = run().finally(() => { this._syncing = null; });
    if (!quiet) return this._syncing;
    return this._syncing.catch(() => null);
  },
  async load() {
    const [workouts, kv] = await Promise.all([this.store.getAllWorkouts(), this.store.getAllKV()]);
    this.state = { workouts, kv };
    applyTheme(kv.profile?.theme || localStorage.getItem('runback.theme') || 'dark');
    this.recompute();
  },
  clock() { const now = new Date(); return { todayDn: getTodayDn(now), nowMinutes: now.getHours() * 60 + now.getMinutes() }; },
  recompute() { this.d = derive(this.state, this.clock()); return this.d; },
  get kv() { return this.state.kv; },
  get units() { return this.state.kv.profile?.units || 'km'; },

  async setKV(key, value, { render = true } = {}) {
    this.state.kv = { ...this.state.kv, [key]: value };
    await this.store.setKV(key, value);
    if (key === 'profile') { applyTheme(value.theme || 'dark'); }
    this.recompute();
    if (render) this.render();
  },
  async updateProfile(patch, opts) { return this.setKV('profile', { ...(this.kv.profile || {}), ...patch }, opts); },

  /** Validates and saves a workout. Returns the stored record, or throws with a readable message. */
  async saveWorkout(input, { celebrate = true } = {}) {
    const res = normaliseWorkout({ ...input, updatedAt: Date.now() });
    if (!res.ok) throw new Error(`Couldn’t save this run: ${res.errors.join(', ')}.`);
    const before = this.d.achievements.filter((a) => a.earned).map((a) => a.id);
    await this.store.putWorkout(res.workout);
    const i = this.state.workouts.findIndex((w) => w.id === res.workout.id);
    if (i >= 0) this.state.workouts[i] = res.workout; else this.state.workouts.push(res.workout);
    this.recompute();
    this.render();
    if (celebrate) {
      const fresh = this.d.achievements.filter((a) => a.earned && !before.includes(a.id));
      if (fresh.length) setTimeout(() => celebrateNew(this, fresh), 380);
    }
    return res.workout;
  },
  async deleteWorkout(id) {
    await this.store.deleteWorkout(id);
    this.state.workouts = this.state.workouts.filter((w) => w.id !== id);
    this.recompute(); this.render();
  },
  async reloadAll() { await this.load(); this.render(); },
  workoutForSave(w) { return stripDerived(w); },

  async switchMode(mode) {
    localStorage.setItem('runback.mode', mode);
    this.mode = mode;
    this.store.close();
    this.store = await openStore(mode === 'demo' ? DB_DEMO : DB_REAL);
    this.stack = []; this.tab = 'today';
    await this.load();
    this.render();
    scrollTo(0, 0);
  },
  async wipeEverything() {
    this.store.close();
    await deleteDatabase(DB_REAL); await deleteDatabase(DB_DEMO);
    localStorage.removeItem('runback.mode'); localStorage.removeItem('runback.theme');
    this.mode = 'real';
    this.store = await openStore(DB_REAL);
    this.stack = []; this.tab = 'today';
    await this.load(); this.render();
  },

  go(tab) { closeSheet(true); this.stack = []; this.tab = tab; history.replaceState(null, '', `#${tab}`); this.render(); scrollTo(0, 0); },
  push(page, params = {}) { closeSheet(true); this.stack.push({ page, params }); this.render('push'); scrollTo(0, 0); },
  back() { this.stack.pop(); this.render(); scrollTo(0, 0); },
  replaceTop(page, params = {}) { this.stack[this.stack.length - 1] = { page, params }; this.render(); },
  toast,

  render(anim = 'view') {
    const root = document.getElementById('app');
    if (!this.state.kv.profile?.onboarded) { renderOnboarding(root, this); return; }
    const top = this.stack[this.stack.length - 1];
    const tabDef = TABS.find((t) => t.id === this.tab) || TABS[0];
    const view = top ? PAGES[top.page] : tabDef.view;
    const params = top?.params || {};
    const title = view.title?.(this, params) || '';
    root.innerHTML = `
      <div class="shell">
        <nav class="tabbar" aria-label="Main">
          <div class="sidebar-brand">${brand()}</div>
          ${TABS.map((t) => `<button class="tab" data-tab="${t.id}" ${t.id === this.tab ? 'aria-current="page"' : ''}>${t.icon}<span>${t.label}</span></button>`).join('')}
          <div class="sidebar-foot"><button class="tab" data-open-settings>${icon.settings}<span>Settings</span></button></div>
        </nav>
        <div class="content">
          <header class="topbar">
            ${top ? `<button class="back-btn" data-back>${icon.back}<span>${esc(this.stack.length > 1 ? (PAGES[this.stack[this.stack.length - 2].page].title?.(this, this.stack[this.stack.length - 2].params) || 'Back') : tabDef.label)}</span></button>` : brand('mobile-only')}
            <div class="nav-title">${esc(title)}</div>
            ${top ? (view.headerAction?.(this, params) || '<span style="width:44px"></span>') : `<button class="icon-btn" data-open-settings aria-label="Settings">${icon.settings}</button>`}
          </header>
          ${this.mode === 'demo' ? `<div style="max-width:720px;margin:0 auto;padding:0 20px"><div class="banner demo" style="margin-top:4px">${icon.info}<div><b>Demo mode.</b> You’re exploring fictional sample data. Nothing here is yours. <button class="link-btn" style="padding:0;min-height:0" data-exit-demo>Exit demo</button></div></div></div>` : ''}
          <main class="view ${anim === 'push' ? 'push-enter' : 'view-enter'}" id="view">${view.render(this, params)}</main>
        </div>
      </div>`;
    root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => this.go(b.dataset.tab)));
    root.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', () => this.push('settings')));
    root.querySelector('[data-back]')?.addEventListener('click', () => this.back());
    root.querySelector('[data-exit-demo]')?.addEventListener('click', () => this.switchMode('real'));
    const main = root.querySelector('#view');
    view.mount?.(main, this, params);
    view.mountHeader?.(root.querySelector('.topbar'), this, params);
    mountCharts(main);
    document.title = top ? `${title} · runback.` : `${tabDef.label} · runback.`;
  },
};

export function applyTheme(theme) {
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'light' ? '#f4f4ef' : '#131314');
  localStorage.setItem('runback.theme', theme);
}
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme(localStorage.getItem('runback.theme') || 'dark'));

app.init();
if (!isNative() && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
window.runback = app; // handy for debugging in the beta
