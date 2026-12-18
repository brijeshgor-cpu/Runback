import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingCheckIn } from '../js/engine/checkin.js';
import { dayNum, weekday } from '../js/core/dates.js';

const today = dayNum('2026-12-17'); // Thursday
const wd = (s) => weekday(dayNum(s));

test('asks about yesterday when it was a usual running day with nothing logged', () => {
  const r = pendingCheckIn({ runs: [], preferredDays: [wd('2026-12-16')], todayDn: today });
  assert.deepEqual(r, { dn: dayNum('2026-12-16'), reason: 'usual' });
});

test('a planned run takes priority and carries the plan id', () => {
  const r = pendingCheckIn({ runs: [], plans: [{ id: 'p1', dn: dayNum('2026-12-15'), status: 'unresolved' }], preferredDays: [], todayDn: today });
  assert.deepEqual(r, { dn: dayNum('2026-12-15'), reason: 'plan', planId: 'p1' });
});

test('no question when a run is logged, the day was answered, or it is not a running day', () => {
  const y = dayNum('2026-12-16');
  assert.equal(pendingCheckIn({ runs: [{ dn: y }], preferredDays: [wd('2026-12-16')], todayDn: today }), null);
  assert.equal(pendingCheckIn({ runs: [], preferredDays: [wd('2026-12-16')], checkins: { [y]: 'no' }, todayDn: today }), null);
  assert.equal(pendingCheckIn({ runs: [], preferredDays: [], todayDn: today }), null);
  assert.equal(pendingCheckIn({ runs: [], plans: [{ id: 'p', dn: y, status: 'done' }], preferredDays: [], todayDn: today }), null);
});

test('never asks about today, days older than 3 days, or days before the runner started', () => {
  const all = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(pendingCheckIn({ runs: [{ dn: today - 1 }, { dn: today - 2 }, { dn: today - 3 }], preferredDays: all, todayDn: today }), null);
  assert.equal(pendingCheckIn({ runs: [], preferredDays: all, todayDn: today, sinceDn: today }), null);
  assert.equal(pendingCheckIn({ runs: [], preferredDays: all, todayDn: today, sinceDn: today - 1 }).dn, today - 1);
});

test('after answering yesterday, the next most recent unanswered day is asked', () => {
  const r = pendingCheckIn({ runs: [], preferredDays: [0, 1, 2, 3, 4, 5, 6], checkins: { [today - 1]: 'no' }, todayDn: today });
  assert.equal(r.dn, today - 2);
});
