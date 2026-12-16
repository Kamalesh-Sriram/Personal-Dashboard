import { test } from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../app/js/campcalc.js';
const ctx = { hours: 6, mission: true, habits: true, sleep: false };
test('slips follow the spec table', () => {
  assert.deepEqual(['normal', 'hard', 'war'].map(p => C.slipsFor(30, p)), [6, 4, 2]);
  assert.deepEqual(['normal', 'hard', 'war'].map(p => C.slipsFor(60, p)), [12, 7, 4]);
  assert.equal(C.slipsFor(7, 'war'), 2); assert.equal(C.slipsFor(30, 'custom'), 5);
});
test('the floor is a share of the target, in quarter hours, at least an hour', () => {
  assert.equal(C.floorMin(6, .75), 270); assert.equal(C.floorMin(3, .75), 135); assert.equal(C.floorMin(1, .75), 60);
});
test('presets pick the spec rules', () => {
  assert.deepEqual(Object.keys(C.presetRules('normal', ctx)).sort(), ['breaks', 'debrief', 'floor', 'folds', 'lock', 'mission', 'start']);
  assert.equal(Object.keys(C.presetRules('hard', ctx)).length, 11);
  assert.ok(!('social' in C.presetRules('hard', ctx)));
  assert.equal(Object.keys(C.presetRules('war', ctx)).length, 12);
  assert.equal(C.presetRules('hard', ctx).floor, 360);
});
test('rules a user cannot meet are not offered', () => {
  const r = C.presetRules('war', { ...ctx, mission: false, habits: false });
  assert.ok(!('mission' in r) && !('exec' in r) && !('habits' in r));
});
test('validation refuses a campaign about nothing, too few rules, and soft numbers', () => {
  assert.equal(C.validate(C.presetRules('hard', ctx), ctx), '');
  assert.match(C.validate({ start: 30, debrief: true, breaks: 60 }, ctx), /at least three rules/);
  assert.match(C.validate({ floor: 360, debrief: true, lock: 300 }, ctx), /at least three rules/);   // lock does not count
  assert.notEqual(C.validate({ floor: 200, debrief: true, start: 30 }, ctx), '');                    // softer than 270
  assert.notEqual(C.validate({ floor: 360, debrief: true, long: 40 }, ctx), '');                     // softer than Hard's 50
  assert.notEqual(C.validate({ floor: 360, debrief: true, start: 90 }, ctx), '');                    // later than 60 is softer
});
test('spoken numbers and durations', () => {
  assert.equal(C.numWord(5), 'five'); assert.equal(C.numWord(0), 'no'); assert.equal(C.numWord(27), '27');
  assert.equal(C.spokenMins(100), '1 hour 40 minutes'); assert.equal(C.spokenMins(130), '2 hours 10'); assert.equal(C.spokenMins(45), '45 minutes');
  assert.equal(C.spokenNum(2.5), 'two and a half'); assert.equal(C.spokenNum(0), 'none'); assert.equal(C.spokenNum(0.5), 'a half');
  assert.equal(C.spokenSlips(1.5), 'one slip and a half'); assert.equal(C.spokenSlips(0.5), 'half a slip'); assert.equal(C.spokenSlips(0), 'no slips');
  assert.equal(C.fmtVal('floor', 270), '4h 30'); assert.equal(C.fmtVal('lock', 300), '5 min'); assert.equal(C.fmtVal('folds', 1), '1 a day');
  assert.equal(C.dailyLabel('start', 30, { w0: 540, h24: true }), 'Start your first block by 09:30');
  assert.equal(C.dailyLabel('folds', 0, {}), 'Never fold the break challenge');
});
const base = { now: 600, w0: 540, wEnd: 1380, final: false, signedMin: null, firstDeep: null, firstDeep15: null, firstEscape: null, missionAt: null, focusMin: 0, longestMin: 0, escapeMin: 0, folds: 0, debrief: false, exec: null, critDone: null, crit: false, habitsPct: null, social: 0 };
test('start: held, at risk, broken', () => {
  assert.equal(C.ruleState('start', 30, { ...base, firstDeep: 560 }).state, 'held');
  assert.equal(C.ruleState('start', 30, { ...base, now: 562 }).state, 'risk');
  assert.equal(C.ruleState('start', 30, { ...base, now: 571 }).state, 'broken');
  assert.deepEqual(C.ruleState('start', 30, { ...base, now: 700, signedMin: 650 }), { state: 'held', now: null, goal: 570, skip: true });
});
test('food breaks on a break before the first 15 minute block, not after', () => {
  assert.equal(C.ruleState('food', true, { ...base, firstEscape: 550 }).state, 'broken');
  assert.equal(C.ruleState('food', true, { ...base, firstEscape: 620, firstDeep15: 560 }).state, 'held');
  assert.equal(C.ruleState('food', true, { ...base, final: true, now: Infinity }).state, 'held');
});
test('breaks ignores planned sessions (the engine leaves them out) and breaks once over', () => {
  assert.equal(C.ruleState('breaks', 60, { ...base, escapeMin: 52 }).state, 'risk');
  assert.equal(C.ruleState('breaks', 60, { ...base, escapeMin: 61 }).state, 'broken');
});
test('a volume rule is open, then at risk late, then broken only when final', () => {
  assert.equal(C.ruleState('floor', 360, { ...base, focusMin: 100 }).state, 'open');
  assert.equal(C.ruleState('floor', 360, { ...base, now: 1300, focusMin: 100 }).state, 'risk');
  assert.equal(C.ruleState('floor', 360, { ...base, final: true, now: Infinity, focusMin: 100 }).state, 'broken');
  assert.equal(C.ruleState('exec', 80, { ...base, exec: 90, crit: true, critDone: false }).state, 'open');
});
test('slip cost: none, half for one small rule, full otherwise', () => {
  assert.equal(C.slipCost([]), 0); assert.equal(C.slipCost(['start']), 0.5);
  assert.equal(C.slipCost(['floor']), 1); assert.equal(C.slipCost(['start', 'mission']), 1);
});
test('eases apply from their date, harder entries at once, removal drops the rule', () => {
  const c = { rules: { floor: 360, breaks: 60, start: 30 }, eased: [{ id: 'breaks', to: 90, at: 2, eff: '2026-12-30' }, { id: 'floor', to: 420, at: 1, eff: '2026-12-20' }, { id: 'start', to: false, at: 3, eff: '2026-12-31' }] };
  assert.deepEqual(C.rulesOn(c, '2026-12-25'), { floor: 420, breaks: 60, start: 30 });
  assert.deepEqual(C.rulesOn(c, '2026-12-31'), { floor: 420, breaks: 90 });
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 10 * 864e5, signedAt: 0, end: '2027-01-30', past: false }), '2026-12-27');
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 3600e3, signedAt: 0, end: '2027-01-30', past: false }), '2026-12-20');
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 10 * 864e5, signedAt: 0, end: '2026-12-24', past: false }), '2026-12-20');
});
test('standing counts slips, rest and force majeure, runs, and the line', () => {
  const rows = [{ v: 'W', cr: { b: [], c: 0 } }, { v: 'L', cr: { b: ['floor'], c: 1 } }, { v: 'W', cr: { b: ['start'], c: 0.5 } }, { v: 'R', cr: { b: [], c: 0, fm: 1 } }, { v: 'R', cr: { b: [], c: 0 } }, { v: 'W', cr: { b: [], c: 0 } }, { v: 'W', cr: { b: [], c: 0 } }];
  const s = C.standing(rows, 2);
  assert.deepEqual([s.held, s.half, s.broken, s.rest, s.fm, s.used, s.left, s.past, s.run, s.best], [3, 1, 1, 1, 1, 1.5, 0.5, false, 2, 2]);
  assert.equal(C.standing([...rows, { v: 'L', cr: { b: ['start'], c: 0.5 } }], 2).past, false);   // used === allowed
  assert.equal(C.standing([...rows, { v: 'L', cr: { b: ['exec'], c: 1 } }], 2).past, true);
});
test('every other rule has its check', () => {
  assert.equal(C.ruleState('mission', 30, { ...base, missionAt: 500 }).state, 'held');          // declared the night before
  assert.equal(C.ruleState('mission', 30, { ...base, now: 575 }).state, 'broken');
  assert.equal(C.ruleState('long', 50, { ...base, longestMin: 52 }).state, 'held');
  assert.equal(C.ruleState('long', 50, { ...base, final: true, now: Infinity, longestMin: 38 }).state, 'broken');
  assert.equal(C.ruleState('folds', 1, { ...base, folds: 1 }).state, 'risk');
  assert.equal(C.ruleState('folds', 0, { ...base, folds: 0 }).state, 'held');
  assert.equal(C.ruleState('folds', 1, { ...base, folds: 2 }).state, 'broken');
  assert.equal(C.ruleState('debrief', true, { ...base, final: true, now: Infinity }).state, 'broken');
  assert.equal(C.ruleState('habits', 90, { ...base, final: true, now: Infinity, habitsPct: null }).state, 'held');   // none due
  assert.equal(C.ruleState('habits', 90, { ...base, final: true, now: Infinity, habitsPct: 80 }).state, 'broken');
  assert.equal(C.ruleState('social', 30, { ...base, social: 31 }).state, 'broken');
});
test('bed: held up to the goal plus 30 minutes, judged in night minutes', () => {
  const night = hm => { const [h, m] = hm.split(':').map(Number); return (h * 60 + m - 720 + 1440) % 1440; };
  const f = (hm, goal) => ({ ...base, bedMin: night(hm), bedGoal: night(goal) });
  assert.equal(C.ruleState('bed', true, f('00:15', '23:45')).state, 'held');
  assert.equal(C.ruleState('bed', true, f('00:16', '23:45')).state, 'broken');
  assert.equal(C.ruleState('bed', true, f('23:10', '23:45')).state, 'held');
  assert.equal(C.ruleState('bed', true, { ...base, bedGoal: night('23:45') }).state, 'open');
  assert.equal(C.ruleState('bed', true, { ...base, final: true, now: Infinity, bedGoal: night('23:45') }).state, 'broken');
  assert.equal(C.dailyLabel('bed', true, { h24: true, goal: night('23:45') }), 'In bed by 00:15 last night');
});
