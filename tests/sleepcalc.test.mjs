import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nightMin, nightClock, nightOfTs, tsAtNight, sleepTargets, tonightBed, etaDays, etaPhrase, nightFromTaps, napAllowed, sleepPhase, regularity, debt, usualBed, manyShortNights, nightRows, sleepAdvance, windLine, routineNames, sleepCues, dueCue, sleepPushRows, upLine, planSay, sleepState } from '../app/js/sleepcalc.js';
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

const nights = map => Object.fromEntries(Object.entries(map).map(([k, [start, end, hrs]]) => [k, { sleep: { start, end, hrs } }]));
test('SRI against a hand-worked example', () => {
  const d = nights({ '2026-12-10': ['23:00', '07:00', 8], '2026-12-11': ['00:00', '08:00', 8], '2026-12-12': ['00:00', '08:00', 8], '2026-12-13': ['00:00', '08:00', 8] });
  assert.equal(regularity(d, [], '2026-12-13'), 94);
  const nap = [{ start: at(2026, 12, 12, 14, 0), end: at(2026, 12, 12, 14, 30) }];
  assert.equal(regularity(d, nap, '2026-12-13'), 93);
  const tiny = [{ start: at(2026, 12, 12, 14, 0), end: at(2026, 12, 12, 14, 3) }];
  assert.equal(regularity(d, tiny, '2026-12-13'), 94);
  delete d['2026-12-10']; assert.equal(regularity(d, [], '2026-12-13'), null);
});
test('debt skips unlogged nights; usual bedtime is the median', () => {
  const d = nights({ '2026-12-10': ['23:30', '07:00', 7.5], '2026-12-11': ['01:00', '07:00', 6], '2026-12-13': ['22:30', '07:00', 8.5] });
  assert.equal(debt(d, '2026-12-13', 8), 2.5);
  assert.equal(usualBed(d, '2026-12-13'), nightMin('23:30'));
  assert.equal(usualBed(nights({ '2026-12-12': ['01:00', '07:00', 6] }), '2026-12-13'), null);
});
test('ladder moves after three on-plan nights since the last move', () => {
  const T = { wake: 1140, bed: 645 }, cfg = { stepMin: 20 };
  const plan = { on: true, from: 750, step: 750, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 750, last: 'start' };
  const d = nights({ '2026-12-11': ['00:40', '07:00', 6.3], '2026-12-12': ['00:55', '07:00', 6.1], '2026-12-13': ['00:20', '07:00', 6.7] });
  const r = sleepAdvance(plan, d, '2026-12-14', T, cfg, 0);
  assert.equal(r.plan.step, 730); assert.equal(r.plan.last, 'moved'); assert.equal(r.plan.moved, '2026-12-14'); assert.equal(r.plan.at, '2026-12-14'); assert.equal(r.plan.prev, 750);
  assert.equal(sleepAdvance(r.plan, d, '2026-12-14', T, cfg, 0).plan, r.plan);
  const late = nights({ '2026-12-11': ['00:40', '07:00', 6.3], '2026-12-12': ['01:30', '07:00', 5.5], '2026-12-13': ['00:20', '07:00', 6.7] });
  const h = sleepAdvance(plan, late, '2026-12-14', T, cfg, 0).plan;
  assert.equal(h.step, 750); assert.equal(h.last, 'held'); assert.equal(h.held, 1);
});
test('ladder clamps at the target, offers smaller steps after a week held, repays debt', () => {
  const T = { wake: 1140, bed: 645 }, on = { '2026-12-11': ['23:00', '07:00', 8], '2026-12-12': ['23:00', '07:00', 8], '2026-12-13': ['23:00', '07:00', 8] };
  const p = { on: true, from: 750, step: 655, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 655, last: 'moved' };
  const r = sleepAdvance(p, nights(on), '2026-12-14', T, { stepMin: 20 }, 0);
  assert.equal(r.plan.step, 645); assert.equal(r.plan.last, 'done'); assert.equal(r.reached, true);
  const g = sleepAdvance({ ...p, step: 750, held: 6, moved: '2026-12-14' }, nights(on), '2026-12-14', T, { stepMin: 20 }, 0);
  assert.equal(g.offerGentler, true); assert.equal(g.plan.held, 0);
  assert.equal(sleepAdvance({ ...p, step: 750, held: 6, moved: '2026-12-14' }, nights(on), '2026-12-14', T, { stepMin: 10 }, 0).offerGentler, false);
  const debtPlan = sleepAdvance({ ...p, step: 750 }, nights({}), '2026-12-14', T, { stepMin: 20 }, 5.5).plan;
  assert.equal(debtPlan.extra, 30); assert.equal(debtPlan.repay, 1);
  assert.equal(sleepAdvance({ ...p, step: 750, repay: 3 }, nights({}), '2026-12-14', T, { stepMin: 20 }, 5.5).plan.extra, 0);
});
test('a very late sleeper: 05:00 bedtimes still ladder', () => {
  const T = { wake: 1140, bed: 645 }, p = { on: true, from: 1020, step: 1020, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 1020, last: 'start' };
  const d = nights({ '2026-12-11': ['04:50', '11:00', 6.2], '2026-12-12': ['05:10', '11:30', 6.3], '2026-12-13': ['05:20', '11:00', 5.7] });
  assert.equal(sleepAdvance(p, d, '2026-12-14', T, { stepMin: 20 }, 0).plan.step, 1000);
});
test('chart rows: good nights, gaps and naps', () => {
  const d = nights({ '2026-12-12': ['00:20', '07:30', 7.2], '2026-12-13': ['01:30', '07:00', 5.5] });
  const rows = nightRows(d, [{ start: at(2026, 12, 13, 14, 0), end: at(2026, 12, 13, 14, 25) }], '2026-12-13', 750, 3);
  assert.deepEqual(rows.map(r => [r.date, r.bed, r.good, r.nap]), [['2026-12-11', null, false, false], ['2026-12-12', 740, true, false], ['2026-12-13', 810, false, true]]);
  assert.equal(manyShortNights(nights({ '2026-12-09': ['03:00', '07:00', 4], '2026-12-10': ['03:00', '07:00', 4], '2026-12-11': ['03:00', '07:00', 4], '2026-12-12': ['03:00', '07:00', 4], '2026-12-13': ['03:00', '07:00', 4] }), '2026-12-13'), true);
});

test('the wind-down line names the before bed routine', () => {
  assert.equal(windLine(705, 750, ['Screens off an hour before bed', 'Read a book'], true),
    'It is 23:45. Bed is at 00:30. Time for your before bed routine: screens off an hour before bed, then read a book.');
  assert.equal(windLine(705, 750, ['Read a book'], true), 'It is 23:45. Bed is at 00:30. Time for your before bed routine: read a book.');
  assert.equal(windLine(705, 750, [], true), 'It is 23:45. Bed is at 00:30. Dim the lights and put the phone down.');
  assert.equal(routineNames(['Call Mum', 'TV off.']), 'call Mum, then TV off');
});
test('cues for an after-midnight bedtime land on the right dates', () => {
  const cfg = { windDownMin: 45, caffeine: true, cafH: 8 };
  const c = sleepCues({ night: '2026-12-17', tonight: 750, cfg, names: ['Read a book'], h24: true });
  assert.deepEqual(c.map(x => x.kind), ['caf', 'wind', 'bed', 'late']);
  assert.equal(c[1].at, at(2026, 12, 16, 23, 45)); assert.equal(c[2].at, at(2026, 12, 17, 0, 30)); assert.equal(c[3].at, at(2026, 12, 17, 2, 0));
  assert.equal(c[0].at, at(2026, 12, 16, 16, 30)); assert.equal(c[1].button, 'habits'); assert.equal(c[2].button, 'bed');
  assert.deepEqual(sleepCues({ night: '2026-12-17', tonight: 750, cfg: { windDownMin: 0, caffeine: false }, names: [], h24: true }).map(x => x.kind), ['bed', 'late']);
});
test('one cue at a time: the latest due, once a night', () => {
  const c = sleepCues({ night: '2026-12-17', tonight: 750, cfg: { windDownMin: 45 }, names: [], h24: true });
  assert.equal(dueCue(c, at(2026, 12, 16, 23, 50), {}, '2026-12-17').kind, 'wind');
  assert.equal(dueCue(c, at(2026, 12, 17, 0, 40), {}, '2026-12-17').kind, 'bed');
  assert.equal(dueCue(c, at(2026, 12, 17, 0, 40), { bed: '2026-12-17' }, '2026-12-17'), null);
  assert.equal(dueCue(c, at(2026, 12, 16, 22, 0), {}, '2026-12-17'), null);
});
test('push rows: future only, next-day dates, none while in bed', () => {
  const st = { settings: { window: { start: '07:00', end: '22:30' }, sleep: { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8 } },
    sleep: { now: null, plan: { on: true, step: 750, extra: 0 } } };
  const rows = sleepPushRows(st, at(2026, 12, 16, 22, 0), [], null, true);
  assert.deepEqual(rows.map(r => r.dedupe_key), ['sleepwind:2026-12-17', 'sleepbed:2026-12-17', 'sleeplate:2026-12-17']);
  assert.equal(new Date(rows[1].send_at).getDate(), 17);
  assert.equal(rows[0].body, 'It is 23:45. Bed is at 00:30. Dim the lights and put the phone down.');
  assert.deepEqual(sleepPushRows({ ...st, sleep: { ...st.sleep, now: { at: 1, _m: 1 } } }, at(2026, 12, 16, 22, 0), [], null, true), []);
  assert.deepEqual(sleepPushRows({ ...st, settings: { ...st.settings, sleep: { ...st.settings.sleep, push: false } } }, at(2026, 12, 16, 22, 0), [], null, true), []);
  const nap = sleepPushRows(st, at(2026, 12, 16, 14, 0), [], { lastStart: at(2026, 12, 16, 13, 50) }, true).find(r => r.dedupe_key.startsWith('napalarm'));
  assert.equal(Date.parse(nap.send_at), at(2026, 12, 16, 14, 15));
});
test('lines when he gets up and in the window header', () => {
  const wake = at(2026, 12, 16, 7, 0);
  assert.equal(upLine(at(2026, 12, 16, 7, 20), wake, 1140, true, { rest: false, winter: false }), 'On time. Get outside for ten minutes of daylight.');
  assert.equal(upLine(at(2026, 12, 16, 7, 20), wake, 1140, true, { rest: false, winter: true }), 'On time. Switch on the brightest light you have.');
  assert.equal(upLine(at(2026, 12, 16, 8, 10), wake, 1140, true, { rest: false, winter: false }), 'You are up. The clock has been running since 07:00.');
  assert.equal(upLine(at(2026, 12, 16, 8, 10), wake, 1140, true, { rest: true, winter: false }), '');
  const mk = (plan, now) => ({ settings: { window: { start: '07:00', end: '22:30' }, sleep: { needH: 8 } }, sleep: { now: now || null, plan } });
  const say = (plan, now, ts = at(2026, 12, 16, 20, 0), debtH = 0) => planSay(sleepState(mk(plan, now), ts), { debtH, stepMin: 20, h24: true });
  assert.equal(say({ on: true, step: 750, extra: 0, last: 'start' }), 'Your plan starts tonight at 00:30.');
  assert.equal(say({ on: true, step: 730, extra: 0, last: 'moved' }), 'Three nights on plan. Tonight moves 20 minutes earlier.');
  assert.equal(say({ on: true, step: 750, extra: 0, last: 'held' }), 'Tonight holds at 00:30. Three nights on plan move it earlier.');
  assert.equal(say({ on: true, step: 645, extra: 0, last: 'done' }), '22:45. The plan is done.');
  assert.equal(say({ on: true, step: 645, extra: 0, last: 'target' }), 'You are at your target bedtime. Keep it there.');
  assert.equal(say({ on: true, step: 750, extra: 30, last: 'held' }, null, undefined, 5.5), 'You are 5.5 hours short over two weeks, so tonight is 30 minutes earlier.');
  const plan = { on: true, step: 750, extra: 0, last: 'start' };
  assert.equal(say(plan, { at: at(2026, 12, 16, 23, 40) }, at(2026, 12, 17, 0, 10)), 'Sleep well. I will log you when you are up.');
  assert.equal(say(plan, { at: at(2026, 12, 15, 23, 40) }, at(2026, 12, 16, 20, 0)), 'Did you go to bed at 23:40?');
});
