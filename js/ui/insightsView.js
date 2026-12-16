// Insights: practical observations, each with the amount of data behind it.
import { icon, esc } from './dom.js';
import { barChart } from './charts.js';
import { WEEKDAYS_SHORT, WEEKDAYS } from '../core/dates.js';
import { openLogRun } from './runs.js';

const KIND = { time: 'When you run', habit: 'Habits', progress: 'Progress', reflection: 'How it feels' };
export const title = () => 'Insights';
export function render(app) {
  const d = app.d;
  const ins = d.insights;
  const refl = d.comebackRuns.filter((r) => r.reflection);
  const noRefl = [...d.comebackRuns].reverse().find((r) => !r.reflection && d.todayDn - r.dn <= 7);
  return `<h1 class="large-title">Insights</h1><p class="subtitle">Patterns from your own runs and reflections. Each shows how much data it’s based on.</p>
    ${ins.length ? `<section class="section">${ins.map((i) => `<article class="insight" data-insight="${i.id}"><div class="kind">${KIND[i.kind] || ''}</div><h3>${esc(i.title)}</h3><p class="muted" style="margin:0 0 6px">${esc(i.body)}</p>
      ${i.chart?.type === 'days' ? barChart({ height: 120, yAxis: false, label: 'Runs by day of week', bars: i.chart.values.map((v, k) => ({ value: v, tip: `<b>${WEEKDAYS[k]}</b><br>${v} run${v === 1 ? '' : 's'}` })), xLabels: WEEKDAYS_SHORT.map((t, k) => ({ at: k, text: t })), labelSpacing: 10, table: { head: ['Day', 'Runs'], rows: i.chart.values.map((v, k) => [WEEKDAYS[k], String(v)]) } }) : ''}
      <div class="n">Based on ${i.n} ${i.kind === 'reflection' && i.id !== 'reasons' ? 'reflections' : i.id === 'reasons' ? 'notes' : 'runs'}</div></article>`).join('')}</section>`
    : `<div class="empty">${icon.insights}<p><b>Insights are on their way.</b></p><p class="small">They appear once there’s enough data to say something true — usually after six runs or so. No guesses, no generic advice.</p></div>`}
    <section class="section"><div class="section-head"><h2 class="section-title">Running diary</h2></div>
      <p class="muted small">${refl.length ? `You’ve reflected on ${refl.length} of ${d.comebackRuns.length} runs since returning.` : 'A few seconds after a run — how you felt before and after, enjoyment and effort — helps Runback see what keeps you going.'}</p>
      ${noRefl ? `<button class="btn btn-secondary btn-block" data-reflect="${esc(noRefl.id)}">${icon.edit} Reflect on your latest run</button>` : ''}
    </section>
    <p class="xsmall faint" style="margin-top:28px">Insights describe patterns in your records. They aren’t medical or training advice, and a pattern isn’t proof of cause.</p>`;
}
export function mount(root, app) {
  root.querySelector('[data-reflect]')?.addEventListener('click', (e) => openLogRun(app, { workout: app.d.runs.find((r) => r.id === e.currentTarget.dataset.reflect), reflectOnly: true }));
}
