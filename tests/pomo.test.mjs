/* Pomodoro maths and store defaults. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, defaultState, normalize } from '../app/js/store.js';
import { _setStateForTests, S } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { mergeStates } from '../app/js/merge.js';
import { today, addDays, parseYmd, slug } from '../app/js/util.js';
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

/* ── engine hooks: session tags, Break activity, planned breaks ── */
const Y = addDays(today(), -1);
const at = (date, h, m = 0) => parseYmd(date).getTime() + (h * 60 + m) * 60000;
const eact = (id, weight = 'deep', isEscape = false) => ({ id, name: id, emoji: '', color: '#2BD4F0', weight, isEscape, isRunning: false, lastStart: 0, sessions: [] });
const esess = (h0, m0, h1, m1, extra = {}) => ({ date: Y, start: at(Y, h0, m0), end: at(Y, h1, m1), dur: at(Y, h1, m1) - at(Y, h0, m0), eff: 1, ...extra });
function efresh(mutate) {
  const st = _setStateForTests(defaultState());
  st.profile.onboarded = true;
  if (mutate) mutate(st);
  E.invalidate();
  return st;
}

test('a session records the plan and block tags it was started with', () => {
  efresh(st => st.activities.push(eact('work')));
  const real = Date.now, t = real();
  try {
    Date.now = () => t - 6 * MIN;
    E.startActivity('work', { plan: 'p1', blk: 'p1:0' });
    assert.equal(S().activities[0].runBlk, 'p1:0');
    Date.now = () => t;
    E.stopRunning();
  } finally { Date.now = real; }
  const s = S().activities[0].sessions[0];
  assert.equal(s.blk, 'p1:0');
  assert.equal(s.plan, 'p1');
  assert.equal(S().activities[0].runPlan, null);
});

test('a new block under the same activity starts a new session', () => {
  efresh(st => st.activities.push(eact('work')));
  const real = Date.now, t = real();
  try {
    Date.now = () => t - 12 * MIN;
    E.startActivity('work', { plan: 'p1', blk: 'p1:0' });
    Date.now = () => t - 6 * MIN;
    E.startActivity('work', { plan: 'p1', blk: 'p1:2' });
  } finally { Date.now = real; }
  assert.equal(S().activities[0].sessions.length, 1);
  assert.equal(S().activities[0].sessions[0].blk, 'p1:0');
  assert.equal(S().activities[0].runBlk, 'p1:2');
});

test('breakActivity finds or creates the Break activity', () => {
  efresh();
  assert.equal(E.breakActivity(), null);
  const b = E.breakActivity(true);
  assert.equal(b.id, slug('act', 'Break'));
  assert.equal(b.isEscape, true);
  assert.equal(E.breakActivity(true), b);
  assert.equal(S().activities.length, 1);
  b.name = 'Pause';
  assert.equal(E.breakActivity(), b);            // found by its id after a rename
  efresh(st => st.activities.push({ ...eact('x', 'tracked', true), name: 'Break' }));
  assert.equal(E.breakActivity().id, 'x');       // else the first escape named Break
});

function comboAfterBreak(plan) {
  const work = eact('work'), brk = eact('brk', 'tracked', true);
  work.sessions.push(esess(9, 0, 9, 25), esess(9, 30, 9, 55));
  brk.sessions.push(esess(9, 25, 9, 30, plan ? { plan: 'p1' } : {}));
  efresh(st => st.activities.push(work, brk));
  return E.comboWalk(Y).longest;
}
test('a planned break keeps the combo, an unplanned one resets it', () => {
  assert.equal(comboAfterBreak(true), 2);
  assert.equal(comboAfterBreak(false), 1);
});

test('splitSession cuts a break at the overrun', () => {
  const work = eact('work'), brk = eact('brk', 'tracked', true);
  work.sessions.push(esess(9, 30, 10, 0), esess(10, 30, 11, 0));
  brk.sessions.push(esess(10, 0, 10, 30, { plan: 'p1' }));
  efresh(st => st.activities.push(work, brk));
  assert.equal(E.comboWalk(Y).longest, 2);
  assert.equal(E.splitSession('brk', at(Y, 10, 0), at(Y, 11, 0)), false);   // outside the session
  assert.equal(E.splitSession('nope', at(Y, 10, 0), at(Y, 10, 12)), false);
  assert.equal(E.splitSession('brk', at(Y, 10, 0), at(Y, 10, 12)), true);
  const [a, b] = S().activities[1].sessions;
  assert.deepEqual([a.start, a.end, a.dur, a.plan], [at(Y, 10, 0), at(Y, 10, 12), 12 * MIN, 'p1']);
  assert.deepEqual([b.start, b.end, b.dur, b.plan, b.date], [at(Y, 10, 12), at(Y, 10, 30), 18 * MIN, undefined, Y]);
  assert.equal(E.comboWalk(Y).longest, 1);
});

test('splitSession on a running break closes it at the cut and keeps running unplanned', () => {
  const brk = eact('brk', 'tracked', true);
  efresh(st => st.activities.push(brk));
  const real = Date.now, t = real();
  try {
    Date.now = () => t - 20 * MIN;
    E.startActivity('brk', { plan: 'p1' });
    Date.now = () => t;
    assert.equal(E.splitSession('brk', t - 20 * MIN, t - 8 * MIN), true);
  } finally { Date.now = real; }
  const a = S().activities[0];
  assert.equal(a.sessions.length, 1);
  assert.equal(a.sessions[0].plan, 'p1');
  assert.equal(a.sessions[0].end, t - 8 * MIN);
  assert.equal(a.isRunning, true);
  assert.equal(a.lastStart, t - 8 * MIN);
  assert.equal(a.runPlan, null);
});

test('run plan and block survive a sync merge', () => {
  const mk = (runPlan, runBlk, _m) => { const st = defaultState(); st.activities.push({ ...eact('w'), isRunning: true, lastStart: 5, runPlan, runBlk, _m }); return st; };
  const m = mergeStates(mk('p1', 'p1:1', 200), mk(null, null, 100));
  assert.equal(m.activities[0].runPlan, 'p1');
  assert.equal(m.activities[0].runBlk, 'p1:1');
});

function comboWhileBreakRuns(plan) {
  const work = eact('work'), brk = eact('brk', 'tracked', true), now = Date.now();
  work.sessions.push({ date: today(), start: now - 40 * MIN, end: now - 10 * MIN, dur: 30 * MIN, eff: 1 });
  efresh(st => st.activities.push(work, brk));
  const real = Date.now;
  try { Date.now = () => now - 5 * MIN; E.startActivity('brk', plan ? { plan: 'p1' } : {}); } finally { Date.now = real; }
  return E.comboWalk(today()).chain;
}
test('a running planned break keeps the combo, a running unplanned one resets it', () => {
  assert.equal(comboWhileBreakRuns(true), 1);
  assert.equal(comboWhileBreakRuns(false), 0);
});
