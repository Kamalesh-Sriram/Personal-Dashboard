/* Campaign v2 engine and merge tests. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests, S } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { mergeStates, mergeCampaign } from '../app/js/merge.js';
import { today, addDays, parseYmd, deepClone } from '../app/js/util.js';

const T = today(), Y = addDays(T, -1);
function fresh(mutate) {
  const st = _setStateForTests(defaultState());
  st.profile.onboarded = true;
  if (mutate) mutate(st);
  E.invalidate();
  return st;
}
const activity = (id, weight = 'deep', isEscape = false) => ({ id, name: id, emoji: '', color: '#2BD4F0', weight, isEscape, isRunning: false, lastStart: 0, sessions: [] });
const at = (date, h, m = 0) => parseYmd(date).getTime() + (h * 60 + m) * 60000;
const session = (date, h0, m0, h1, m1, extra = {}) => ({ date, start: at(date, h0, m0), end: at(date, h1, m1), dur: at(date, h1, m1) - at(date, h0, m0), eff: 1, ...extra });

test('two devices: the later signing wins, eased and force majeure are unions, folds by max', () => {
  const a = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'floor', to: 420, at: 11, eff: 'x' }], fmUsed: { '2026-12-01': 'ill' } };
  const b = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'breaks', to: 90, at: 12, eff: 'y' }], fmUsed: { '2026-12-02': 'train' } };
  const m = mergeCampaign(a, b);
  assert.equal(m.eased.length, 2); assert.deepEqual(Object.keys(m.fmUsed).sort(), ['2026-12-01', '2026-12-02']);
  assert.equal(mergeCampaign({ on: false, no: 4 }, a).no, 4);                       // concluded on one device
  const l = fresh(st => { st.game.foldDay = { [T]: 1 }; }), r = deepClone(l); r.game.foldDay[T] = 2; r._rev = l._rev + 1;
  assert.equal(mergeStates(l, r).game.foldDay[T], 2);
  assert.equal(mergeStates(r, l).game.foldDay[T], 2);
});
test('a settled campaign day keeps its cost through a merge', () => {
  const l = fresh(st => { st.game.days[Y] = { v: 'L', x: 10, s: 20, cr: { b: ['floor'], c: 1 } }; }), r = deepClone(l); r._rev = 5;
  assert.deepEqual(mergeStates(l, r).game.days[Y].cr, { b: ['floor'], c: 1 });
});
