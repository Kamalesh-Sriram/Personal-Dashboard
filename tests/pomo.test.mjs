/* Pomodoro maths and store defaults. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, defaultState, normalize } from '../app/js/store.js';
import { planFrom, phaseClock, nextFocusMs, breakFor, overrunAt, focusDone, openPhase, ladderFinished } from '../app/js/pomocalc.js';

const MIN = 60000, t0 = 1_700_000_000_000;
const F = () => defaultSettings().focus;
const fphase = (start, mins, extra = {}) => ({ k: 'f', start, planMs: mins * MIN, end: start + mins * MIN, step: null, long: false, choice: null, over: 0, rate: null, ...extra });
const sess = (plan, phases) => ({ plan, phases });

test('planFrom copies a preset and the ladder', () => {
  const p = planFrom({ ...F(), preset: '50-10' });
  assert.equal(p.kind, 'preset');
  assert.deepEqual([p.focus, p.brk, p.longBrk, p.every], [50, 10, 20, 3]);
  const l = planFrom({ ...F(), ladder: { ...F().ladder, on: true } });
  assert.equal(l.kind, 'ladder');
  assert.deepEqual(l.steps, [50, 40, 30, 20, 10]);
  assert.notEqual(l.steps, F().ladder.steps);
});

test('planFrom uses the custom numbers when the preset is custom', () => {
  const p = planFrom({ ...F(), preset: 'custom', focus: 30, brk: 7, longBrk: 12, every: 2 });
  assert.deepEqual([p.focus, p.brk, p.longBrk, p.every], [30, 7, 12, 2]);
});

test('phaseClock is computed from timestamps after a long sleep', () => {
  const p = sess(planFrom(F()), [{ ...fphase(t0, 25), end: null }]);
  assert.equal(openPhase(p).start, t0);
  const c = phaseClock(p, t0 + 65 * MIN);
  assert.deepEqual([c.k, c.index, c.leftMs, c.overMs], ['f', 0, 0, 40 * MIN]);
  assert.equal(phaseClock(p, t0 + 5 * MIN).leftMs, 20 * MIN);
  assert.equal(phaseClock(sess(planFrom(F()), []), t0).k, null);
});

test('nextFocusMs follows the last block actually done', () => {
  const plan = planFrom(F());
  const after = m => nextFocusMs(sess(plan, [{ ...fphase(t0, 25), end: t0 + m * MIN }]));
  assert.equal(after(37), 35 * MIN);
  assert.equal(after(3), 10 * MIN);
  assert.equal(after(140), 90 * MIN);
  assert.equal(nextFocusMs(sess(plan, [])), 25 * MIN);
});

test('nextFocusMs walks the ladder', () => {
  const plan = planFrom({ ...F(), ladder: { ...F().ladder, on: true } });
  const done = step => sess(plan, [fphase(t0, 50, { step })]);
  assert.equal(nextFocusMs(done(0)), 40 * MIN);
  assert.equal(nextFocusMs(done(3)), 10 * MIN);
  assert.equal(nextFocusMs(sess(plan, [])), 50 * MIN);
  assert.equal(ladderFinished(done(4)), true);
  assert.equal(ladderFinished(done(3)), false);
});

test('breakFor sizes the break to the work', () => {
  const run = (preset, worked) => breakFor(sess(planFrom({ ...F(), preset }), [fphase(t0, preset === '50-10' ? 50 : 52)]), 0, worked * MIN);
  assert.deepEqual(run('50-10', 70), { ms: 14 * MIN, long: false });
  assert.deepEqual(run('52-17', 52), { ms: 17 * MIN, long: false });
  assert.equal(run('52-17', 4).ms, 2 * MIN);
});

test('breakFor gives the long break every fourth classic block', () => {
  const plan = planFrom(F());
  const phases = [];
  for (let i = 0; i < 4; i++) phases.push(fphase(t0 + i * 30 * MIN, 25), { k: 'b', start: 0, planMs: 5 * MIN, end: 1, step: null, long: false });
  const p = sess(plan, phases);
  assert.equal(focusDone(p), 4);
  assert.deepEqual(breakFor(p, 6, 25 * MIN), { long: true, ms: 15 * MIN });
  assert.equal(breakFor(p, 0, 25 * MIN).long, false);
});

test('breakFor gives the ladder its long break after the last step', () => {
  const plan = planFrom({ ...F(), ladder: { ...F().ladder, on: true } });
  const p = sess(plan, [fphase(t0, 50, { step: 0 }), fphase(t0 + 99 * MIN, 10, { step: 4 })]);
  assert.deepEqual(breakFor(p, 0, 50 * MIN), { ms: 10 * MIN, long: false });
  assert.deepEqual(breakFor(p, 1, 10 * MIN), { ms: 20 * MIN, long: true });
});

test('overrunAt is break end plus grace', () => {
  const plan = planFrom(F());
  const p = sess(plan, [{ k: 'b', start: t0, planMs: 10 * MIN, end: null, step: null, long: false }]);
  assert.equal(overrunAt(p, 2), t0 + 12 * MIN);
  assert.equal(overrunAt(sess(plan, [{ ...fphase(t0, 25), end: null }]), 2), null);
});

test('an old document gains the focus settings and the pomo state', () => {
  const old = defaultState();
  delete old.settings.focus; delete old.settings.notify.pomo; delete old.game.pomo; delete old.game.pomoLog;
  const n = normalize(old);
  assert.equal(n.settings.focus.mode, 'open');
  assert.deepEqual(n.settings.focus.ladder.steps, [50, 40, 30, 20, 10]);
  assert.equal(n.settings.notify.pomo, true);
  assert.equal(n.game.pomo, null);
  assert.deepEqual(n.game.pomoLog, []);
});
