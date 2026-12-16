import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nightMin, nightClock, nightOfTs, tsAtNight, sleepTargets, tonightBed, etaDays, etaPhrase, nightFromTaps, napAllowed, sleepPhase } from '../app/js/sleepcalc.js';
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();

test('night minutes run from noon, so after-midnight bedtimes sort later', () => {
  assert.equal(nightMin('22:45'), 645); assert.equal(nightMin('00:30'), 750);
  assert.equal(nightMin('05:00'), 1020); assert.equal(nightMin('07:00'), 1140); assert.equal(nightMin('12:00'), 0);
  assert.equal(nightClock(750), '00:30'); assert.equal(nightClock(-30), '11:30'); assert.equal(nightClock(1500), '13:00');
});
test('a night belongs to the date he wakes: noon split', () => {
  assert.equal(nightOfTs(at(2026, 12, 15, 23, 40)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 0, 30)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 11, 59)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 12, 0)), '2026-12-17');
  assert.equal(tsAtNight('2026-12-16', 750), at(2026, 12, 16, 0, 30));
  assert.equal(tsAtNight('2026-12-16', 645), at(2026, 12, 15, 22, 45));
});
test('targets: wake is the day start, bed works back from it', () => {
  assert.deepEqual(sleepTargets({ start: '07:00', end: '22:30' }, { needH: 8 }), { wake: 1140, bed: 645, conflict: null });
  assert.deepEqual(sleepTargets({ start: '07:00', end: '23:00' }, { needH: 8 }).conflict, { endsAfterBed: 15 });
  assert.deepEqual(sleepTargets({ start: '07:00', end: '01:00' }, { needH: 8 }).conflict, { endsAfterBed: 135 });
  assert.equal(sleepTargets({ start: '07:00', end: '23:00' }, { needH: 7 }).bed, 705);
});
test('tonight: never earlier than the target, except the debt repay', () => {
  const T = { wake: 1140, bed: 645 };
  assert.equal(tonightBed(null, T), 645);
  assert.equal(tonightBed({ on: true, step: 750, extra: 0 }, T), 750);
  assert.equal(tonightBed({ on: true, step: 600, extra: 0 }, T), 645);
  assert.equal(tonightBed({ on: true, step: 750, extra: 30 }, T), 720);
  assert.equal(tonightBed({ on: false, step: 750, extra: 30 }, T), 645);
});
test('eta in nights and words', () => {
  assert.equal(etaDays(750, 645, 20), 18); assert.equal(etaDays(640, 645, 20), 0);
  assert.equal(etaPhrase(18), 'three weeks'); assert.equal(etaPhrase(4), 'four days');
  assert.equal(etaPhrase(1), 'one day'); assert.equal(etaPhrase(7), 'one week'); assert.equal(etaPhrase(0), '');
});
test('a tapped night needs 1 to 16 hours', () => {
  assert.deepEqual(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 7, 5)), { date: '2026-12-16', start: '23:40', end: '07:05', hrs: 7.4, via: 'tap' });
  assert.equal(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 0, 30)), null);
  assert.equal(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 16, 41)), null);
  assert.equal(nightFromTaps(at(2026, 12, 16, 5, 0), at(2026, 12, 16, 13, 0)).date, '2026-12-16');
});
test('planned nap window and the evening phase', () => {
  const cfg = { napFrom: '13:00', napBy: '15:00' };
  assert.equal(napAllowed(at(2026, 12, 16, 12, 59), cfg), false); assert.equal(napAllowed(at(2026, 12, 16, 13, 0), cfg), true);
  assert.equal(napAllowed(at(2026, 12, 16, 14, 59), cfg), true); assert.equal(napAllowed(at(2026, 12, 16, 15, 0), cfg), false);
  assert.equal(sleepPhase(at(2026, 12, 16, 21, 29), 750, 1140, false), 'day');
  assert.equal(sleepPhase(at(2026, 12, 16, 21, 30), 750, 1140, false), 'evening');
  assert.equal(sleepPhase(at(2026, 12, 17, 3, 0), 750, 1140, false), 'evening');
  assert.equal(sleepPhase(at(2026, 12, 17, 7, 0), 750, 1140, false), 'day');
  assert.equal(sleepPhase(at(2026, 12, 17, 15, 0), 750, 1140, true), 'inbed');
});
