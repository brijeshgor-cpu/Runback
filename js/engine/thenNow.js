// Then vs Now: compares a historical baseline with the current comeback using
// like-for-like runs (same distance band, indoor/outdoor separated) and medians.
import { median, BANDS, bandOf } from './stats.js';

export const MIN_N = 3;
export const FIVE_K_RANGE = [4980, 5250];

function envOf(r) { return r.indoor === true ? 'indoor' : 'outdoor'; }

export function compareThenNow({ baselineRuns, baselineStartDn, baselineEndDn, currentRuns, currentStartDn, todayDn, selfReported = null }) {
  const out = { notes: [], frequency: null, distance: null, pace: null, paceBands: [], fiveK: null, hr: null, elevation: null, indoor: null, hasBaseline: baselineRuns.length > 0 || !!selfReported };
  const daysIn = todayDn - currentStartDn + 1;

  // Frequency — runs per week. "Now" uses the most recent six weeks (or the whole comeback if shorter).
  const thenPerWeek = baselineRuns.length ? baselineRuns.length / (Math.max(7, baselineEndDn - baselineStartDn + 1) / 7) : selfReported?.perWeek ?? null;
  let nowPerWeek = null, nowWindow = null;
  if (daysIn >= 14) {
    nowWindow = Math.min(42, daysIn);
    const from = todayDn - nowWindow + 1;
    nowPerWeek = currentRuns.filter((r) => r.dn >= from).length / (nowWindow / 7);
  } else out.notes.push('Your current running frequency appears after your first two weeks.');
  out.frequency = { then: thenPerWeek, now: nowPerWeek, nowWindowDays: nowWindow, thenSelfReported: !baselineRuns.length && !!selfReported };

  // Typical distance (median)
  const tD = baselineRuns.map((r) => r.distanceM).filter((v) => v != null);
  const nD = currentRuns.map((r) => r.distanceM).filter((v) => v != null);
  out.distance = {
    then: tD.length >= MIN_N ? median(tD) : (!baselineRuns.length && selfReported?.typicalDistM) || null,
    thenN: tD.length, thenSelfReported: !tD.length && !!selfReported?.typicalDistM,
    now: nD.length >= 1 ? median(nD) : null, nowN: nD.length,
  };

  // Pace by band and environment
  const cands = [];
  for (const env of ['outdoor', 'indoor']) {
    for (const b of BANDS) {
      const t = baselineRuns.filter((r) => r.pace != null && envOf(r) === env && bandOf(r.distanceM) === b.key);
      const n = currentRuns.filter((r) => r.pace != null && envOf(r) === env && bandOf(r.distanceM) === b.key);
      if (t.length >= MIN_N && n.length >= MIN_N) cands.push({ env, band: b, then: median(t.map((r) => r.pace)), now: median(n.map((r) => r.pace)), thenN: t.length, nowN: n.length, thenRuns: t, nowRuns: n });
    }
  }
  cands.sort((a, b) => (a.env === 'outdoor' ? 0 : 1) - (b.env === 'outdoor' ? 0 : 1) || Math.min(b.thenN, b.nowN) - Math.min(a.thenN, a.nowN));
  out.paceBands = cands.map(({ thenRuns, nowRuns, ...c }) => c);
  out.pace = out.paceBands[0] || null;
  if (!out.pace && baselineRuns.length) out.notes.push(`Pace is compared only between similar runs (same distance range, indoor and outdoor kept apart, at least ${MIN_N} on each side). There aren’t enough of those yet.`);

  // Heart rate at comparable effort (same band/env, similar pace)
  const head = cands[0];
  if (head) {
    const tH = head.thenRuns.filter((r) => r.avgHR != null), nH = head.nowRuns.filter((r) => r.avgHR != null);
    if (tH.length >= MIN_N && nH.length >= MIN_N) {
      const tp = median(tH.map((r) => r.pace)), np = median(nH.map((r) => r.pace));
      const paceDiffPct = Math.abs(np - tp) / tp;
      out.hr = { band: head.band, env: head.env, then: median(tH.map((r) => r.avgHR)), now: median(nH.map((r) => r.avgHR)), thenN: tH.length, nowN: nH.length, thenPace: tp, nowPace: np, comparable: paceDiffPct <= 0.04, paceDiffPct };
    }
  }

  // 5K-distance runs — actual recorded times of runs that were about 5 km; never extrapolated.
  const fk = (runs) => runs.filter((r) => r.distanceM != null && r.distanceM >= FIVE_K_RANGE[0] && r.distanceM <= FIVE_K_RANGE[1]);
  const t5 = fk(baselineRuns), n5 = fk(currentRuns);
  const best = (rs) => rs.length ? Math.min(...rs.map((r) => r.durationSec)) : null;
  out.fiveK = {
    then: t5.length ? { n: t5.length, medianSec: median(t5.map((r) => r.durationSec)), bestSec: best(t5) } : null,
    now: n5.length ? { n: n5.length, medianSec: median(n5.map((r) => r.durationSec)), bestSec: best(n5) } : null,
  };

  // Elevation context (metres climbed per km)
  const elev = (runs) => runs.filter((r) => r.elevationGainM != null && r.distanceM).map((r) => r.elevationGainM / (r.distanceM / 1000));
  const tE = elev(baselineRuns), nE = elev(currentRuns);
  if (tE.length >= MIN_N && nE.length >= MIN_N) {
    out.elevation = { then: median(tE), now: median(nE), thenN: tE.length, nowN: nE.length };
    if (Math.abs(out.elevation.then - out.elevation.now) >= 5) out.notes.push('Your routes are hillier or flatter than before, which affects pace comparisons.');
  }
  const share = (rs) => (rs.length ? rs.filter((r) => r.indoor === true).length / rs.length : null);
  out.indoor = { then: share(baselineRuns), now: share(currentRuns) };
  return out;
}
