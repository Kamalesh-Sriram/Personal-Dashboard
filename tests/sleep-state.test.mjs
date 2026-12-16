import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, defaultState } from '../app/js/store.js';
import { mergeStates } from '../app/js/merge.js';

test('old backups load with sleep defaults', () => {
  const st = normalize({ settings: { window: { start: '07:00', end: '23:00' } }, habits: [{ id: 'h1', name: 'Walk', history: {} }] });
  assert.deepEqual(st.sleep, { now: null, plan: null });
  assert.deepEqual(st.settings.sleep, { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8, napMax: 30, napFrom: '13:00', napBy: '15:00' });
  assert.equal(st.habits.length, 1);
  assert.deepEqual(defaultState().habits, []);
});
test('two devices: getting up wins over an older Going to bed', () => {
  const a = defaultState(), b = defaultState();
  b.sleep.now = { at: 1000, _m: 1000 };
  a.sleep.now = { at: null, _m: 2000 };
  assert.equal(mergeStates(a, b, 'x').sleep.now.at, null);
  assert.equal(mergeStates(b, a, 'x').sleep.now.at, null);
  const c = defaultState(); c.sleep.plan = { on: true, step: 750, _m: 5 };
  assert.equal(mergeStates(defaultState(), c, 'x').sleep.plan.step, 750);
});
