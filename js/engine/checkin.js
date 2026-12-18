// "Did you run?" check-in for manual logging. With no automatic data, a day without a logged run is unknown,
// not a rest day — so Runback asks, once, about a recent day the runner meant to run.
import { weekday } from '../core/dates.js';

export const CHECKIN_LOOKBACK = 3; // days before today that are still worth asking about

/**
 * The most recent day, within the lookback, that had a plan or was a usual running day, has no run logged,
 * and hasn't been answered. Days before the runner started using Runback are never asked about.
 * @returns {{dn:number, reason:'plan'|'usual', planId?:string}|null}
 */
export function pendingCheckIn({ runs, plans = [], preferredDays = [], checkins = {}, todayDn, sinceDn = -Infinity }) {
  const ran = new Set(runs.map((r) => r.dn));
  for (let dn = todayDn - 1; dn >= todayDn - CHECKIN_LOOKBACK; dn--) {
    if (dn < sinceDn) break;
    if (ran.has(dn) || checkins[dn]) continue;
    const plan = plans.find((p) => p.dn === dn && (p.status === 'planned' || p.status === 'unresolved'));
    if (plan) return { dn, reason: 'plan', planId: plan.id };
    if (preferredDays.includes(weekday(dn))) return { dn, reason: 'usual' };
  }
  return null;
}
