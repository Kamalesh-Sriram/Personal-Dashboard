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
