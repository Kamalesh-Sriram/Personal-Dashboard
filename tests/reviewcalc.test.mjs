import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { today, addDays } from '../app/js/util.js';
import { weekKey, weekRange, weekShift, fmtRange, halfOf, halfShift, halfRange, halfDue, halfDefault, spokenDur, num, ordinal, clause } from '../app/js/reviewcalc.js';

function fresh(mutate) {
  const st = _setStateForTests(defaultState());
  st.profile.onboarded = true;
  if (mutate) mutate(st);
  E.invalidate();
  return st;
}

test('weekKey keeps its old answers, across a year end', () => {
  assert.equal(weekKey('2026-12-16'), '2026-W51');
  assert.equal(weekKey('2026-12-31'), '2026-W53');
  assert.equal(weekKey('2027-01-03'), '2026-W53');
  assert.equal(weekKey('2027-01-04'), '2027-W01');
});
test('weekRange and weekShift', () => {
  assert.deepEqual(weekRange('2026-W51'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(weekRange('2026-W53'), { from: '2026-12-28', to: '2027-01-03' });
  assert.equal(weekShift('2026-W53', 1), '2027-W01');
  assert.equal(weekShift('2027-W01', -1), '2026-W53');
  assert.equal(fmtRange('2026-W51'), '14 to 20 December');
  assert.equal(fmtRange('2026-W53'), '28 December to 3 January');
});
test('half helpers behave as before', () => {
  assert.equal(halfOf('2026-06-30'), '2026-H1'); assert.equal(halfShift('2026-H1', -1), '2025-H2');
  assert.deepEqual(halfRange('2026-H2'), { from: '2026-07-01', to: '2026-12-31' });
  fresh(); assert.equal(halfDue('2026-H2', '2026-12-20'), true); assert.equal(halfDue('2026-H2', '2026-12-10'), false);
  assert.equal(halfDefault('2027-01-15'), '2026-H2'); assert.equal(halfDefault('2027-02-15'), '2027-H1');
});
test('spoken durations and numbers', () => {
  assert.equal(spokenDur(130 * 60000), '2 hours and 10 minutes');
  assert.equal(spokenDur(60 * 60000), '1 hour');
  assert.equal(spokenDur(61 * 60000), '1 hour and 1 minute');
  assert.equal(spokenDur(45 * 60000), '45 minutes');
  assert.equal(spokenDur(20000), 'under a minute');
  assert.equal(spokenDur(412 * 3600000 + 20 * 60000), '412 hours');
  assert.equal(num(0), 'no'); assert.equal(num(5), 'five'); assert.equal(num(23), '23');
  assert.equal(ordinal(3), 'third'); assert.equal(ordinal(11), 'number 11');
  assert.equal(clause('  Lights out by 23:15.  '), 'Lights out by 23:15'); assert.equal(clause('Ship it!?'), 'Ship it');
});
