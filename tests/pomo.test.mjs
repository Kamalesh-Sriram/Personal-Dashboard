/* Pomodoro maths and store defaults. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, defaultState, normalize } from '../app/js/store.js';
import { _setStateForTests, S, onChange } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { mergeStates } from '../app/js/merge.js';
import { today, addDays, parseYmd, slug, dayStartTs, dayEndTs } from '../app/js/util.js';
import * as P from '../app/js/pomo.js';
import { pomoReminder, pomoAlerts, planFrom, phaseClock, nextFocusMs, breakFor, overrunAt, focusDone, openPhase, ladderFinished, applyPreset, parseSteps, findAddable, browseAddable, cycleMap } from '../app/js/pomocalc.js';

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
  assert.equal(nextFocusMs(done(4)), 50 * MIN);   // after the last step the ladder restarts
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

test('a long break of 0 minutes gives the normal break; 52/17 never gives a long one', () => {
  const four = plan => { const ph = []; for (let i = 0; i < 4; i++) ph.push(fphase(t0 + i * 30 * MIN, 25)); return sess(plan, ph); };
  assert.deepEqual(breakFor(four(planFrom({ ...F(), preset: 'custom', longBrk: 0, every: 4 })), 3, 25 * MIN), { ms: 5 * MIN, long: false });
  const lad = planFrom({ ...F(), ladder: { ...F().ladder, on: true, longBrk: 0 } });
  assert.deepEqual(breakFor(sess(lad, [fphase(t0, 10, { step: 4 })]), 0, 10 * MIN), { ms: 10 * MIN, long: false });
  const p = sess(planFrom({ ...F(), preset: '52-17' }), []);
  for (let i = 0; i < 8; i++) { p.phases.push(fphase(t0 + i * 70 * MIN, 52)); assert.equal(breakFor(p, i, 52 * MIN).long, false); }
  // and an open phase of 0 minutes draws an empty ring, not NaN
  assert.equal(ringSegments(sess(planFrom(F()), [{ k: 'b', start: t0, planMs: 0, end: null }]), t0 + MIN)[0].left, 0);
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

test('a Break made after the starter one was deleted gets a new id, so a merge keeps it', () => {
  efresh(st => { st.tomb[slug('act', 'Break')] = Date.now(); });   // deleted under Track
  const b = E.breakActivity(true);
  assert.notEqual(b.id, slug('act', 'Break'));
  assert.equal(E.breakActivity(), b);                               // found again by its name
  const m = mergeStates(JSON.parse(JSON.stringify(S())), JSON.parse(JSON.stringify(S())));
  assert.ok(m.activities.some(a => a.id === b.id));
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

/* ── session actions ── */
const card = (id, text, extra = {}) => ({ id, text, subs: [], ...extra });
function pfresh({ today: tc = [card('c1', 'One', { tagId: 'tg' }), card('c2', 'Two')], focus } = {}) {
  const st = efresh(s => {
    s.activities.push(eact('study'));
    s.tags.push({ id: 'tg', name: 'Study', activityId: 'study' });
    s.cards.today = tc;
    s.goals.push({ id: 'g1', name: 'Goal', milestones: [{ id: 'm1', name: 'M', tasks: [{ id: 'gt1', name: 'Goal task', done: false }] }] });
    if (focus) Object.assign(s.settings.focus, focus);
  });
  return st;
}
const run = () => E.runningActivity();

test('startSession fills the list from Today and starts the first task\'s activity', () => {
  pfresh();
  const p = P.startSession();
  assert.deepEqual(S().game.pomo.list, [{ c: 'c1' }, { c: 'c2' }]);
  assert.equal(run().id, 'study');
  assert.equal(run().runCardId, 'c1');
  assert.ok(run().runBlk.endsWith(':0'));
  assert.equal(run().runBlk, p.id + ':0');
  assert.equal(P.selected(), 0);
  assert.equal(p.phases[0].planMs, 25 * MIN);
});

test('starting from a goal task puts it first without touching the board', () => {
  pfresh();
  const before = JSON.stringify(S().cards);
  P.startSession({ t: 'gt1' });
  assert.deepEqual(S().game.pomo.list, [{ t: 'gt1' }, { c: 'c1' }, { c: 'c2' }]);
  assert.equal(run().runTaskId, 'gt1');
  assert.equal(JSON.stringify(S().cards), before);
  assert.equal(P.entries(S().game.pomo)[0].text, 'Goal task');
});

test('completeSelected moves to the next task and leaves the countdown alone', () => {
  pfresh();
  const p = P.startSession();
  const { start, planMs } = p.phases[0];
  P.completeSelected();
  assert.equal(S().game.pomo.phases[0].start, start);
  assert.equal(S().game.pomo.phases[0].planMs, planMs);
  assert.equal(run().runCardId, 'c2');
  assert.equal(run().runBlk, p.id + ':0');
  assert.deepEqual(S().cards.done.map(c => c.id), ['c1']);
  assert.equal(P.entries(S().game.pomo)[0].done, true);
});

test('a task deleted elsewhere is skipped', () => {
  pfresh();
  P.startSession();
  S().cards.today = S().cards.today.filter(c => c.id !== 'c2');
  P.completeSelected();
  assert.equal(P.entries(S().game.pomo)[1].missing, true);
  assert.equal(run().runCardId, null);
  assert.equal(run().id, E.focusActivity().id);
});

test('an empty Today starts a session with no task', () => {
  pfresh({ today: [] });
  P.startSession();
  assert.equal(run().id, E.focusActivity().id);
  assert.equal(run().runCardId, null);
  assert.equal(P.selected(), -1);
});

test('endBlock break opens a break sized to the work under the Break activity', () => {
  pfresh({ focus: { preset: '50-10' } });
  const p = P.startSession();
  p.phases[0].start -= 70 * MIN;
  P.endBlock('break');
  const q = S().game.pomo;
  assert.equal(q.phases[0].choice, 'break');
  assert.ok(q.phases[0].end);
  assert.equal(q.phases[1].k, 'b');
  assert.equal(q.phases[1].planMs, 14 * MIN);
  assert.equal(run().id, E.breakActivity().id);
  assert.equal(run().runPlan, p.id);
});

test('endBlock keep only records the choice', () => {
  pfresh();
  P.startSession();
  P.endBlock('keep');
  assert.equal(S().game.pomo.phases[0].choice, 'keep');
  assert.equal(S().game.pomo.phases[0].end, null);
  assert.equal(run().id, 'study');
});

test('rateBlock rates every session of the block', () => {
  pfresh();
  const p = P.startSession();
  S().activities[0].sessions.push(esess(9, 0, 9, 20, { blk: p.id + ':0' }), esess(9, 30, 9, 40, { blk: p.id + ':2' }));
  S().activities.push({ ...eact('other'), sessions: [esess(9, 20, 9, 30, { blk: p.id + ':0' })] });
  P.rateBlock(0, 4);
  assert.equal(S().game.pomo.phases[0].rate, 4);
  assert.deepEqual(S().activities[0].sessions.map(s => s.eff), [0.8, 1]);
  assert.equal(S().activities[1].sessions[0].eff, 0.8);
});

test('endBlock rates the focus session it has just closed', () => {
  pfresh();
  const p = P.startSession();
  S().activities[0].lastStart -= 20 * MIN;
  P.endBlock('break', 4);
  assert.equal(S().activities[0].sessions[0].blk, p.id + ':0');
  assert.equal(S().activities[0].sessions[0].eff, 0.8);
});

test('nextBlock closes the break and opens the next focus block on the first open task', () => {
  pfresh();
  const p = P.startSession();
  P.endBlock('break');
  P.nextBlock();
  const q = S().game.pomo;
  assert.equal(q.phases.length, 3);
  assert.ok(q.phases[1].end);
  assert.equal(q.phases[2].k, 'f');
  assert.equal(run().runCardId, 'c1');
  assert.equal(run().runBlk, p.id + ':2');
});

test('the ladder restarts after its last step', () => {
  pfresh({ focus: { ladder: { on: true, steps: [50, 40, 30, 20, 10], brk: 10, longBrk: 20 } } });
  P.startSession();
  for (let i = 0; i < 4; i++) { P.endBlock('break'); P.nextBlock(); }
  const last = S().game.pomo.phases.at(-1);
  assert.deepEqual([last.step, last.planMs], [4, 10 * MIN]);
  P.endBlock('break');
  assert.equal(S().game.pomo.phases.at(-1).long, true);
  P.nextBlock();
  assert.deepEqual([S().game.pomo.phases.at(-1).step, S().game.pomo.phases.at(-1).planMs], [0, 50 * MIN]);
  // now: no break, straight back to step 0
  for (let i = 0; i < 4; i++) { P.endBlock('break'); P.nextBlock(); }
  const n = S().game.pomo.phases.length;
  P.afterLadder('now', 5);
  const ph = S().game.pomo.phases;
  assert.equal(ph.length, n + 1);
  assert.equal(ph[n - 1].rate, 5);
  assert.deepEqual([ph[n].k, ph[n].step], ['f', 0]);
});

test('selectEntry switches the running task in a focus block and queues it in a break', () => {
  pfresh();
  const p = P.startSession();
  P.selectEntry(1);
  assert.equal(run().runCardId, 'c2');
  assert.equal(run().runBlk, p.id + ':0');
  P.endBlock('break');
  P.selectEntry(1);
  assert.deepEqual(S().game.pomo.list, [{ c: 'c1' }, { c: 'c2' }]);   // the focus pick swapped them to c2 c1; the break pick brings c1 to the front
  P.nextBlock();
  assert.equal(run().runCardId, 'c1');
});

test('selectEntry in a focus block swaps the old task into the chosen one\'s slot', () => {
  pfresh();
  P.startSession();
  S().cards.today.push(card('c3', 'Three'), card('c4', 'Four'));
  P.addEntry({ c: 'c3' }); P.addEntry({ c: 'c4' });          // list c1 c2 c3 c4, c1 running
  P.selectEntry(3);
  assert.deepEqual(S().game.pomo.list, [{ c: 'c4' }, { c: 'c2' }, { c: 'c3' }, { c: 'c1' }]);
  assert.equal(run().runCardId, 'c4');
  P.selectEntry(1);
  assert.deepEqual(S().game.pomo.list, [{ c: 'c2' }, { c: 'c4' }, { c: 'c3' }, { c: 'c1' }]);
  assert.equal(run().runCardId, 'c2');
});

test('removeEntry and addTask change the list, not the board, except a new card', () => {
  pfresh();
  P.startSession();
  P.removeEntry(0);
  assert.deepEqual(S().game.pomo.list, [{ c: 'c2' }]);
  assert.equal(S().cards.today.length, 2);
  assert.equal(run().runCardId, 'c2');
  const e = P.addTask('Three');
  assert.equal(S().cards.today.at(-1).text, 'Three');
  assert.deepEqual(S().game.pomo.list.at(-1), { c: e.c });
});

test('addEntry puts an existing card or goal task on the list once, without switching to it', () => {
  pfresh();
  assert.equal(P.addEntry({ c: 'c1' }), -1);                 // no session
  P.startSession();
  S().cards.today.push(card('c3', 'Three'));
  assert.equal(P.addEntry({ c: 'c3' }), 2);
  assert.equal(P.addEntry({ c: 'c3' }), 2);                  // already there: same index, no duplicate
  assert.equal(P.addEntry({ t: 'gt1' }), 3);
  assert.equal(P.addEntry({ c: 'c1' }), 0);
  assert.deepEqual(S().game.pomo.list, [{ c: 'c1' }, { c: 'c2' }, { c: 'c3' }, { t: 'gt1' }]);
  assert.equal(run().runCardId, 'c1');
  P.selectEntry(P.addEntry({ t: 'gt1' }));
  assert.equal(run().runTaskId, 'gt1');
});

test('stopSession archives the session', () => {
  pfresh();
  P.startSession();
  P.stopSession(3);
  assert.equal(S().game.pomo, null);
  assert.equal(S().game.pomoLog.length, 1);
  assert.equal(S().game.pomoLog[0].list, undefined);
  assert.ok(S().game.pomoLog[0].endedAt);
  assert.equal(S().game.pomoLog[0].phases[0].rate, 3);
  assert.equal(S().game.pomoLog[0].phases[0].choice, 'stop');
  assert.equal(run(), null);
});

test('stopSession drops log entries older than 60 days', () => {
  pfresh();
  S().game.pomoLog.push({ id: 'old', startedAt: Date.now() - 61 * 86400000 }, { id: 'new', startedAt: Date.now() - 59 * 86400000 });
  P.startSession();
  P.stopSession();
  assert.deepEqual(S().game.pomoLog.map(x => x.id).slice(0, 1), ['new']);
  assert.equal(S().game.pomoLog.length, 2);
});

/* ── reconcile: the running timer is the source of truth ── */
const brk = () => E.breakActivity();
const lastLog = () => S().game.pomoLog.at(-1);

test('stopping the timer elsewhere ends the session', () => {
  pfresh();
  const p = P.startSession();
  S().activities[0].lastStart -= 20 * MIN;
  E.stopRunning();
  const end = S().activities[0].sessions[0].end;
  assert.equal(P.reconcile(), true);
  assert.equal(S().game.pomo, null);
  assert.equal(lastLog().id, p.id);
  assert.equal(lastLog().endedAt, end);
  assert.deepEqual([lastLog().phases[0].end, lastLog().phases[0].choice], [end, 'stop']);
  assert.equal(P.reconcile(), false);
});

test('day turnover mid-session ends it cleanly', () => {
  pfresh();
  const end = dayEndTs(Y), real = Date.now;
  try { Date.now = () => end - 2 * 3600000; P.startSession(); } finally { Date.now = real; }
  E.closeStaleTimers();
  assert.equal(P.reconcile(), true);
  assert.equal(S().game.pomo, null);
  assert.deepEqual([lastLog().endedAt, lastLog().phases[0].end], [end - 1, end - 1]);
  for (const a of S().activities) for (const s of a.sessions) assert.ok(s.end <= dayEndTs(s.date));
});

test('an escape started mid-block ends the session where it started; other work does not', () => {
  pfresh();
  S().activities.push(eact('code'), eact('meal', 'tracked', true));
  P.startSession();
  E.startActivity('code');
  assert.equal(P.reconcile(), false);
  assert.ok(S().game.pomo);
  E.startActivity('meal');
  assert.equal(P.reconcile(), true);
  assert.equal(S().game.pomo, null);
  assert.equal(run().id, 'meal');
  assert.equal(lastLog().endedAt, run().lastStart);
});

test('the selected task ticked done elsewhere starts the next one, countdown untouched', () => {
  pfresh();
  const p = P.startSession(), { start, planMs } = p.phases[0];
  E.moveCard('c1', 'done');
  assert.equal(P.reconcile(), true);
  assert.deepEqual([run().runCardId, run().runBlk], ['c2', p.id + ':0']);
  assert.deepEqual([S().game.pomo.phases[0].start, S().game.pomo.phases[0].planMs], [start, planMs]);
  assert.deepEqual(S().cards.done.map(c => c.id), ['c1']);
  assert.equal(P.reconcile(), false);
  pfresh();
  P.startSession({ t: 'gt1' });
  E.completeGoalTask('gt1');
  assert.equal(P.reconcile(), true);
  assert.equal(run().runCardId, 'c1');
});

test('the selected task deleted elsewhere starts the next one, and is never next up', () => {
  pfresh();
  const p = P.startSession();
  S().cards.today = S().cards.today.filter(c => c.id !== 'c1'); S().tomb.c1 = Date.now();
  assert.equal(P.reconcile(), true);
  assert.deepEqual([run().runCardId, run().runBlk], ['c2', p.id + ':0']);
  assert.equal(P.reconcile(), false);
  assert.equal(P.nextOpen(S().game.pomo), 1);        // what the phone alert names as next up
});

const ago = m => Date.now() - m * MIN;
/** A 50-10 session on its 10-minute break, which began at t after a 50-minute block. */
function onBreak(t, mutate) {
  pfresh({ focus: { preset: '50-10' } });
  if (mutate) mutate(S());
  const real = Date.now;
  let p;
  try {
    Date.now = () => t - 50 * MIN; p = P.startSession();
    Date.now = () => t; P.endBlock('break');
  } finally { Date.now = real; }
  return { p, t };
}

test('an overrun is split, drops the combo and counts once', () => {
  const real = Date.now, T = dayStartTs(today()) + 8 * 3600000;
  Date.now = () => T;                              // a frozen midday, so the last 70 minutes all fall today
  try {
    const { p, t } = onBreak(ago(20));
    assert.equal(S().game.pomo.phases[1].planMs, 10 * MIN);
    assert.equal(E.comboWalk(today()).chain, 1);
    assert.equal(P.reconcile(), true);
    assert.deepEqual(brk().sessions.map(s => [s.start, s.end, s.plan]), [[t, t + 12 * MIN, p.id]]);
    assert.deepEqual([brk().isRunning, brk().lastStart, brk().runPlan], [true, t + 12 * MIN, null]);
    assert.equal(S().game.pomo.phases[1].over, true);
    assert.equal(E.comboWalk(today()).chain, 0);
    assert.equal(S().game.folds, 1);
    assert.equal(E.breakWeek().folds, 1);
    assert.equal(P.reconcile(), false);
    assert.equal(S().game.folds, 1);
    assert.equal(brk().sessions.length, 1);
  } finally { Date.now = real; }
});

test('a break left running overnight is still an overrun when the day turnover stops it', () => {
  const end = dayEndTs(Y), { p, t } = onBreak(end - 60 * MIN);
  E.closeStaleTimers();
  assert.equal(P.reconcile(), true);
  assert.equal(S().game.pomo, null);
  assert.deepEqual(brk().sessions.map(s => [s.start, s.end, s.plan]), [[t, t + 12 * MIN, p.id], [t + 12 * MIN, end - 1, undefined]]);
  assert.deepEqual([lastLog().phases[1].over, lastLog().endedAt], [true, end - 1]);
  assert.equal(S().game.folds, 1);
  assert.equal(P.reconcile(), false);
});

function splitNotCounted(t) {
  assert.equal(P.reconcile(), true);
  assert.equal(brk().sessions[0].end, t + 12 * MIN);
  assert.equal(S().game.pomo.phases[1].over, true);
  assert.equal(S().game.folds, 0);
  assert.equal(E.breakWeek().folds, 0);
}
test('with the rival off an overrun still splits but is not counted', () => {
  splitNotCounted(onBreak(ago(20), st => { st.settings.modules.shadow = false; }).t);
});
test('on a rest day an overrun is not counted', () => {
  splitNotCounted(onBreak(ago(20), st => { st.days[today()] = { rest: true }; }).t);
});
test('an overrun counts only when a break challenge applies', () => {
  for (const [bc, on, n] of [['off', false, 0], ['campaign', false, 0], ['campaign', true, 1]]) {
    onBreak(ago(20), st => { st.settings.breakCheck = bc; st.game.campaign.on = on; });
    assert.equal(P.reconcile(), true);
    assert.equal(S().game.folds, n, `${bc}, campaign ${on}`);
  }
});

test('a break stopped or swapped elsewhere ends the session where the break ended', () => {
  for (const swap of [() => E.stopRunning(), () => E.startActivity('study')]) {
    onBreak(ago(5));
    swap();
    const end = brk().sessions.at(-1).end;
    assert.equal(P.reconcile(), true);
    assert.equal(S().game.pomo, null);
    assert.deepEqual([lastLog().endedAt, lastLog().phases[1].end], [end, end]);
  }
});

test('reconciling on every save leaves an action\'s half-made change alone', () => {
  pfresh();
  const off = onChange(k => { if (k === 'save') P.reconcile(); });   // what main.js does
  try {
    P.startSession();
    P.endBlock('break');                     // creates the Break activity, which saves before the Break runs
    assert.equal(S().game.pomo.phases[1].k, 'b');
    assert.equal(run().id, brk().id);
    P.nextBlock();
    P.stopSession(3);                        // stopping the timer saves before the session is archived
    assert.equal(S().game.pomo, null);
    assert.equal(lastLog().phases[2].rate, 3);
  } finally { off(); }
});

const mk = (rev, pomo, log = []) => { const st = defaultState(); st._rev = rev; st.game.pomo = pomo; st.game.pomoLog = log; return st; };
test('the open session merges by its edit stamp and stays ended once logged', () => {
  const x = { id: 'x', _m: 100 }, y = { id: 'y', _m: 200 };
  assert.equal(mergeStates(mk(9, x), mk(1, y)).game.pomo.id, 'y');                    // both open: the newer edit
  assert.equal(mergeStates(mk(9, null), mk(1, x)).game.pomo.id, 'x');                 // the newer copy has not seen it
  assert.equal(mergeStates(mk(9, x), mk(1, null, [{ ...x, endedAt: 150, _m: 150 }])).game.pomo, null);   // ended there
  assert.equal(mergeStates(mk(9, null), mk(1, null)).game.pomo, null);
  assert.deepEqual(mergeStates(mk(9, null, [{ id: 'a', _m: 1 }]), mk(1, null, [{ id: 'b', _m: 1 }])).game.pomoLog.map(l => l.id), ['a', 'b']);
});

test('a logged session never revives in a merge, whichever copy is newer', () => {
  // B stopped X and started Y; A, not yet synced, edited X after B last edited Y
  const x = { id: 'x', _m: 300 }, y = { id: 'y', _m: 200 };
  const a = mk(1, x), b = mk(1, y, [{ ...x, endedAt: 250, _m: 250 }]);
  for (const [l, r] of [[a, b], [b, a]]) {
    const m = mergeStates(l, r);
    assert.equal(m.game.pomo.id, 'y');
    assert.deepEqual(m.game.pomoLog.map(e => e.id), ['x']);
  }
});

test('archiving a session already in the log replaces its entry', () => {
  pfresh();
  const p = P.startSession();
  S().game.pomoLog.push({ id: p.id, startedAt: p.startedAt, endedAt: 1, phases: [], _m: 1 });
  P.stopSession();
  assert.equal(S().game.pomoLog.filter(l => l.id === p.id).length, 1);
  assert.ok(lastLog().endedAt > 1);
});

// ---- the ring ----
import { ringSegments } from '../app/js/pomocalc.js';
import { ladderRing } from '../app/js/charts.js';
const ladderPlan = () => planFrom({ ...F(), ladder: { ...F().ladder, on: true } });
const bphase = (start, mins, extra = {}) => ({ ...fphase(start, mins), k: 'b', ...extra });

test('a ladder session shows only the current block, in its step colour', () => {
  const p = sess(ladderPlan(), [
    fphase(t0, 50, { step: 0 }), bphase(t0 + 50 * MIN, 10),
    { ...fphase(t0 + 60 * MIN, 40, { step: 1 }), end: null }
  ]);
  const s = ringSegments(p, t0 + 78.5 * MIN);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].k, s[0].ci, s[0].from, s[0].to, s[0].state], ['f', 1, 0, 1, 'cur']);
  assert.ok(Math.abs(s[0].left - 0.5375) < 1e-9);
});

test('a preset session shows one arc', () => {
  const p = sess(planFrom(F()), [fphase(t0, 25), fphase(t0 + 30 * MIN, 25), { ...fphase(t0 + 60 * MIN, 25), end: null }]);
  const s = ringSegments(p, t0 + 70 * MIN);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].k, s[0].ci, s[0].from, s[0].to, s[0].state], ['f', 2, 0, 1, 'cur']);
  assert.ok(Math.abs(s[0].left - 0.6) < 1e-9);
});

test('ladderRing draws the current block with its tip and labels itself', () => {
  const p = sess(ladderPlan(), [
    fphase(t0, 50, { step: 0 }), bphase(t0 + 50 * MIN, 10),
    { ...fphase(t0 + 60 * MIN, 40, { step: 1 }), end: null }
  ]);
  const svg = ladderRing(ringSegments(p, t0 + 78.5 * MIN), { label: 'Block 2 of 5, 21 min left' });
  assert.ok(svg.includes('aria-label="Block 2 of 5, 21 min left"'));
  assert.ok(svg.includes('role="img"'));
  assert.ok(svg.includes('var(--blk-2)'));
  assert.ok(svg.includes('class="tip"'));
  assert.equal((svg.match(/<path/g) || []).length, 2);   // the current block's track + its bright time-left arc
  assert.ok(!ladderRing([], { label: 'x' }).includes('class="tip"'));
});

test('an open overrun break is bright with a tip; a closed one is a done arc', () => {
  const mkp = end => sess(ladderPlan(), [
    fphase(t0, 50, { step: 0 }), { ...bphase(t0 + 50 * MIN, 10, { over: true }), end }
  ]);
  const open = ladderRing(ringSegments(mkp(null), t0 + 70 * MIN), { label: 'x' });
  const brk = open.split('<path').find(x => x.includes('var(--over)'));
  assert.ok(brk.includes('class="cur"') && !brk.includes('stroke-opacity') && brk.includes('stroke-width="18"'));
  assert.ok(open.includes('class="tip"'));
  const closed = ladderRing([{ k: 'b', ci: -1, from: 0, to: 1, state: 'over', left: 0, open: false }], { label: 'x' });
  const cb = closed.split('<path').find(x => x.includes('var(--over)'));
  assert.ok(cb.includes('stroke-opacity="0.45"') && !cb.includes('class="cur"'));
  assert.ok(!closed.includes('class="tip"'));
});

test('the current arc retreats with left and survives left = 0', () => {
  const sweep = left => {
    const svg = ladderRing([{ k: 'f', ci: 0, from: 0, to: 0.5, state: 'cur', left }], { label: 'x' });
    assert.ok(!svg.includes('NaN'));
    const d = svg.split('<path').filter(x => x.includes('var(--blk-1)')).map(x => x.match(/d="([^"]+)"/)[1]);
    return d.map(x => x.match(/A[\d.]+ [\d.]+ 0 \d 1 (\S+) (\S+)/)).map(m => m[1] + "," + m[2]);
  };
  const [track, half] = sweep(0.5), [t2, full] = sweep(1), [, none] = sweep(0);
  assert.notEqual(half, track);       // shorter than its track
  assert.equal(full, t2);             // left = 1 is as long as the track
  assert.ok(none);                    // left = 0 still draws
});

test('editing focus minutes makes the preset custom', () => {
  const fs = defaultSettings().focus;
  const p = applyPreset(fs, '50-10');
  assert.deepEqual([p.preset, p.focus, p.brk, p.longBrk, p.every], ['50-10', 50, 10, 20, 3]);
  assert.equal(fs.preset, 'classic');   // the input is untouched
  const c = applyPreset({ ...p, focus: 40 }, 'custom');
  assert.deepEqual([c.preset, c.focus, c.brk, c.every], ['custom', 40, 10, 3]);
  assert.deepEqual(c.ladder, fs.ladder);
});

test('the ladder steps parse and clamp', () => {
  assert.deepEqual(parseSteps('50, 40,x, 200'), [50, 40, 120]);
  assert.deepEqual(parseSteps('1,2'), [5, 5]);
  assert.equal(parseSteps('10,20,30,40,50,60,70,80,90,100').length, 8);
  assert.deepEqual(parseSteps('nothing'), []);
});

test('focus minutes and counts are whole numbers within their range', async () => {
  const { wholeIn } = await import('../app/js/pomocalc.js');
  assert.equal(wholeIn('2.5', 0, 12), 3);            // a fractional "every" would never give the long break
  assert.equal(wholeIn('0.4', 0, 60), 0);
  assert.equal(wholeIn('200', 5, 120), 120);
  assert.equal(wholeIn('-3', 0, 12), 0);
  assert.ok(Number.isNaN(wholeIn('', 0, 12)));        // an empty field changes nothing
});

test('pomoReminder: a block that has run out says a break is due, once it is due and not before', () => {
  const plan = planFrom({ ...F(), preset: 'classic' });
  const p = { id: 'a', plan, phases: [{ ...fphase(t0, 25), end: null }] };
  assert.equal(pomoReminder(p, t0 + 25 * MIN - 1), null);
  const r = pomoReminder(p, t0 + 25 * MIN + 2000);
  assert.equal(r.key, 'pomo:a:0:break');
  assert.equal(r.title, 'Time for a break.');
  assert.equal(r.body, 'Five minutes, then back to it.');
  assert.equal(pomoReminder(p, t0 + 25 * MIN + 10 * MIN), null);          // a long-stale one (tab asleep, app reopened) is not announced
  assert.equal(pomoReminder({ ...p, phases: [{ ...p.phases[0], choice: 'keep' }] }, t0 + 25 * MIN + 2000), null);   // kept going
  assert.equal(pomoReminder({ ...p, phases: [fphase(t0, 25, { choice: 'break' })] }, t0 + 25 * MIN + 2000), null);   // already closed: no open phase
});

test('pomoReminder: a break that has run out says it is over, and names the task', () => {
  const plan = planFrom({ ...F(), preset: 'classic' });
  const brk = { k: 'b', start: t0 + 25 * MIN, planMs: 5 * MIN, end: null, step: null, long: false, choice: null, over: false, rate: null };
  const p = { id: 'a', plan, phases: [fphase(t0, 25, { choice: 'break' }), brk] };
  assert.equal(pomoReminder(p, t0 + 30 * MIN - 1, { next: 'Email supervisor' }), null);
  const r = pomoReminder(p, t0 + 30 * MIN + 1000, { next: 'Email supervisor' });
  assert.equal(r.key, 'pomo:a:1:back');
  assert.equal(r.title, "Break's over.");
  assert.equal(r.body, 'Back to Email supervisor.');
  assert.equal(pomoReminder(p, t0 + 30 * MIN + 1000).body, 'Back to it.');
  assert.equal(pomoReminder(null, t0), null);                              // a stopped session is gone from the state
});

test('pomoReminder: the break length is the real one, in words up to twenty', () => {
  const plan = planFrom({ ...F(), preset: '50-10' });
  const p = { id: 'a', plan, phases: [{ ...fphase(t0, 50), end: null }] };
  assert.equal(pomoReminder(p, t0 + 50 * MIN + 1000).body, 'Ten minutes, then back to it.');
  assert.equal(pomoReminder({ ...p, plan: { ...plan, brk: 1 } }, t0 + 50 * MIN + 1000).body, 'Two minutes, then back to it.');   // breaks are at least two minutes
});

test('pomoAlerts plans block end, break end and grace end', () => {
  const plan = planFrom({ ...F(), preset: 'classic' });
  const focus = { ...fphase(t0, 25), end: null };
  const f = pomoAlerts({ id: 'a', plan, phases: [focus] }, t0 + MIN, { graceMin: 2 });
  assert.equal(f.length, 1);
  assert.equal(f[0].key, 'pomo:a:0:block');
  assert.equal(f[0].at, t0 + 25 * MIN);
  assert.equal(f[0].title, 'Your block is done.');
  assert.equal(f[0].body, 'Keep going, or take 5 minutes off.');
  const brk = { k: 'b', start: t0 + 25 * MIN, planMs: 5 * MIN, end: null, step: null, long: false, choice: null, over: false, rate: null };
  const p = { id: 'a', plan, phases: [fphase(t0, 25, { choice: 'break' }), brk] };
  const b = pomoAlerts(p, t0 + 26 * MIN, { graceMin: 2, next: 'Email supervisor' });
  assert.deepEqual(b.map(x => [x.key, x.at]), [['pomo:a:1:break', t0 + 30 * MIN], ['pomo:a:1:grace', t0 + 32 * MIN]]);
  assert.equal(b[0].title, 'Your break is over.');
  assert.equal(b[0].body, 'Next up: Email supervisor.');
  assert.equal(b[1].body, 'After this, your break counts as an escape.');
  assert.equal(pomoAlerts(p, t0 + 26 * MIN, { graceMin: 2 })[0].body, 'Time for your next block.');
  assert.equal(pomoAlerts(p, t0 + 26 * MIN, { graceMin: 2, comboText: '×1.4' })[1].body, 'Come back now to keep your ×1.4 combo.');
});

test('pomoAlerts keeps only future moments and skips kept or closed phases', () => {
  const plan = planFrom({ ...F(), preset: 'classic' });
  const brk = { k: 'b', start: t0, planMs: 5 * MIN, end: null, step: null, long: false, choice: null, over: false, rate: null };
  const p = { id: 'a', plan, phases: [fphase(t0 - 30 * MIN, 25, { choice: 'break' }), brk] };
  assert.deepEqual(pomoAlerts(p, t0 + 6 * MIN, { graceMin: 2 }).map(x => x.key), ['pomo:a:1:grace']);
  assert.equal(pomoAlerts(p, t0 + 8 * MIN, { graceMin: 2 }).length, 0);
  const kept = { id: 'a', plan, phases: [{ ...fphase(t0, 25, { choice: 'keep' }), end: null }] };
  assert.equal(pomoAlerts(kept, t0 + MIN, { graceMin: 2 }).length, 0);
  assert.equal(pomoAlerts({ id: 'a', plan, phases: [fphase(t0, 25)] }, t0 + MIN, { graceMin: 2 }).length, 0);
});

/* ── findAddable: what the session's Add a task field offers ── */
const addState = () => ({
  cards: {
    today: [{ id: 'c1', text: 'Email supervisor' }, { id: 'c2', text: 'Write report' }],
    backlog: [{ id: 'c3', text: 'Email the bank' }],
    done: [{ id: 'c4', text: 'Email archive' }]
  },
  goals: [{ id: 'g1', name: 'Thesis', milestones: [
    { id: 'm1', name: 'Email committee', done: false, tasks: [{ id: 't1', name: 'Emailed draft', done: false }, { id: 't2', name: 'Email old', done: true }] },
    { id: 'm2', name: 'Finished email chapter', done: true, tasks: [] }
  ] }]
});

test('findAddable matches board cards in any column but Done, and open goal milestones and tasks', () => {
  const r = findAddable(addState(), { list: [] }, 'EMAIL');
  assert.deepEqual(r.tasks.map(x => [x.id, x.col]), [['c1', 'today'], ['c3', 'backlog']]);
  assert.deepEqual(r.goals.map(x => [x.id, x.goal]), [['m1', 'Thesis'], ['t1', 'Thesis']]);
});

test('findAddable leaves out what the session already lists', () => {
  const r = findAddable(addState(), { list: [{ c: 'c1' }, { t: 't1' }] }, 'email');
  assert.deepEqual(r.tasks.map(x => x.id), ['c3']);
  assert.deepEqual(r.goals.map(x => x.id), ['m1']);
});

test('findAddable gives at most 8 in all, tasks first', () => {
  const st = addState();
  st.cards.backlog = Array.from({ length: 10 }, (_, i) => ({ id: 'b' + i, text: 'Email ' + i }));
  const r = findAddable(st, { list: [] }, 'email');
  assert.equal(r.tasks.length + r.goals.length, 8);
  assert.equal(r.goals.length, 0);
});

test('findAddable with no text suggests Today cards only', () => {
  const r = findAddable(addState(), { list: [{ c: 'c2' }] }, '  ');
  assert.deepEqual(r.tasks.map(x => x.id), ['c1']);
  assert.deepEqual(r.goals, []);
});

/* ── browseAddable: the session's Browse picker ── */
const browseState = () => ({
  ...addState(),
  columns: [{ id: 'today', name: 'Today' }, { id: 'backlog', name: 'Backlog' }, { id: 'empty', name: 'Empty' }, { id: 'done', name: 'Done' }],
  tags: [{ id: 'tg', color: '#F2A65A' }]
});

test('browseAddable lists every open card by column and every open milestone and task by goal, marking what is listed', () => {
  const st = browseState();
  st.cards.today[0].tagId = 'tg';
  st.cards.today[0].est = 30;
  st.goals[0].color = '#8B7CF6';
  const r = browseAddable(st, { list: [{ c: 'c1' }, { t: 't1' }] }, '');
  assert.deepEqual(r.cols.map(k => [k.id, k.name, k.items.map(x => [x.c, x.listed])]),
    [['today', 'Today', [['c1', true], ['c2', false]]], ['backlog', 'Backlog', [['c3', false]]]]);
  assert.deepEqual([r.cols[0].items[0].color, r.cols[0].items[0].est], ['#F2A65A', 30]);
  assert.deepEqual(r.goals.map(g => [g.id, g.color, g.ms.map(m => [m.t, m.listed, m.tasks.map(x => [x.t, x.listed])])]),
    [['g1', '#8B7CF6', [['m1', false, [['t1', true]]]]]]);
});

test('browseAddable filters: a matching goal or milestone keeps everything under it', () => {
  const st = browseState();
  st.goals[0].milestones[0].tasks.push({ id: 't3', name: 'Book room', done: false });
  const byTask = browseAddable(st, { list: [] }, 'BOOK');
  assert.deepEqual(byTask.cols, []);
  assert.deepEqual(byTask.goals[0].ms.map(m => [m.t, m.tasks.map(x => x.t)]), [['m1', ['t3']]]);
  const byMs = browseAddable(st, { list: [] }, 'committee');
  assert.deepEqual(byMs.goals[0].ms[0].tasks.map(x => x.t), ['t1', 't3']);
  const byGoal = browseAddable(st, { list: [] }, 'thesis');
  assert.deepEqual(byGoal.goals[0].ms[0].tasks.map(x => x.t), ['t1', 't3']);
  assert.deepEqual(browseAddable(st, { list: [] }, 'report').cols.map(k => k.items.map(x => x.c)), [['c2']]);
});

/* ── cycleMap: the session map on desktop ── */
const mapOf = r => r.parts.map(x => `${x.k}${x.long ? 'L' : ''}${x.m}:${x.state}`);

test('cycleMap shows a Classic cycle up to the long break, marking what is done and where you are', () => {
  const p = sess(planFrom(F()), [fphase(t0, 25), bphase(t0 + 25 * MIN, 5), { ...fphase(t0 + 30 * MIN, 25), end: null }]);
  const r = cycleMap(p, t0 + 40 * MIN);
  assert.deepEqual(mapOf(r), ['f25:done', 'b5:done', 'f25:now', 'b5:ahead', 'f25:ahead', 'b5:ahead', 'f25:ahead', 'bL15:ahead']);
  assert.deepEqual([r.at, r.of, r.long], [2, 4, true]);
  assert.deepEqual(r.parts.filter(x => x.k === 'f').map(x => x.ci), [0, 1, 2, 3]);
});

test('cycleMap starts a new cycle after the long break', () => {
  const ph = [];
  for (let i = 0; i < 4; i++) ph.push(fphase(t0 + i * 30 * MIN, 25), bphase(t0 + i * 30 * MIN + 25 * MIN, i === 3 ? 15 : 5, { long: i === 3 }));
  ph.push({ ...fphase(t0 + 130 * MIN, 25), end: null });
  const r = cycleMap(sess(planFrom(F()), ph), t0 + 131 * MIN);
  assert.equal(r.at, 1);
  assert.deepEqual(mapOf(r).slice(0, 2), ['f25:now', 'b5:ahead']);
  assert.equal(r.parts[0].ci, 4);   // block 5 keeps block 5's colour
});

test('cycleMap with no long break (52/17) shows rounds of four with a normal break at the end', () => {
  const p = sess(planFrom({ ...F(), preset: '52-17', focus: 52, brk: 17, longBrk: 0, every: 0 }), [{ ...fphase(t0, 52), end: null }]);
  const r = cycleMap(p, t0);
  assert.deepEqual([r.of, r.long, mapOf(r).at(-1)], [4, false, 'b17:ahead']);
});

test('cycleMap shows a ladder step by step, and a break you skipped', () => {
  const plan = planFrom({ ...F(), ladder: { on: true, steps: [50, 40, 30], brk: 10, longBrk: 20 } });
  const p = sess(plan, [fphase(t0, 50, { step: 0 }), { ...fphase(t0 + 50 * MIN, 40, { step: 1 }), end: null }]);
  const r = cycleMap(p, t0 + 51 * MIN);
  assert.deepEqual(mapOf(r), ['f50:done', 'b10:skip', 'f40:now', 'b10:ahead', 'f30:ahead', 'bL20:ahead']);
  assert.deepEqual([r.at, r.of], [2, 3]);
});

/* ── ringSweeps: slice sizes for the donut ── */
import { ringSweeps } from '../app/js/charts.js';
test('ringSweeps keeps a spending ring in proportion with many categories', () => {
  const sw = ringSweeps([900, 400, 120, 80, 60, 50, 40, 30, 25, 20, 15, 10], 19.7);
  assert.ok(Math.abs(sw.reduce((a, x) => a + x, 0) - 360) < 1e-6);
  assert.ok(sw[0] > 3 * sw[11]);                       // not all the same size
  assert.ok(sw.every(x => x >= 19.7 - 1e-9));
});
test('ringSweeps takes a minimum per slice, so only the chosen one is held open', () => {
  const sw = ringSweeps([50, 10, 40, 10, 30], [10, 40, 10, 10, 10]);
  assert.ok(Math.abs(sw[1] - 40) < 1e-9);              // the chosen short slice gets its larger minimum
  assert.ok(sw[3] < sw[1]);                            // the other short one stays short
});
test('cycleMap shows the normal break after the last step of a ladder with no long break', () => {
  const plan = planFrom({ ...F(), ladder: { on: true, steps: [50, 40], brk: 10, longBrk: 0 } });
  const p = sess(plan, [fphase(t0, 50, { step: 0 }), bphase(t0 + 50 * MIN, 10), fphase(t0 + 60 * MIN, 40, { step: 1 }), { ...bphase(t0 + 100 * MIN, 8), end: null }]);
  assert.deepEqual(mapOf(cycleMap(p, t0 + 101 * MIN)), ['f50:done', 'b10:done', 'f40:done', 'b10:now']);
});
test('ringSweeps scales the minimums down when they would not fit, keeping the chosen slice larger', () => {
  const sw = ringSweeps(Array(18).fill(10), [...Array(17).fill(19.7), 30.1]);
  assert.ok(Math.abs(sw.reduce((a, x) => a + x, 0) - 360) < 1e-6);
  assert.ok(sw[17] > sw[0]);
});
test('ladderRing keeps a 5-minute break an arc, not a dot', () => {
  const plan = planFrom({ ...F(), ladder: { on: true, steps: [50, 40, 30, 20, 10], brk: 5, longBrk: 20 } });
  const p = sess(plan, [{ ...fphase(t0, 50, { step: 0 }), end: null }]);
  const svg = ladderRing(ringSegments(p, t0), { label: 'x' });
  const arcs = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)A\S+ \S+ \S+ \S+ \S+ ([\d.]+) ([\d.]+)"/g)];
  assert.ok(arcs.every(m => Math.hypot(m[3] - m[1], m[4] - m[2]) > 1), 'every arc has length');
});

/* ── time on goals: a board card sent over from a goal ── */
test('a session on a card sent over from a goal logs to the goal task too', () => {
  pfresh({ today: [card('c1', 'From goal', { goalTask: 'gt1' }), card('c2', 'Two')] });
  P.startSession();
  assert.equal(run().runCardId, 'c1');
  assert.equal(run().runTaskId, 'gt1');
});

test('past card-only sessions on a goal-linked card count for the goal task, once', () => {
  pfresh({ today: [card('c1', 'From goal', { goalTask: 'gt1' }), card('c2', 'Two')] });
  const study = S().activities.find(a => a.id === 'study');
  study.sessions.push(esess(9, 0, 9, 25, { cardId: 'c1' }), esess(10, 0, 10, 10, { cardId: 'c1', taskId: 'gt1' }), esess(11, 0, 11, 5, { cardId: 'c2' }));
  E.invalidate();
  assert.equal(E.taskMs('gt1'), 35 * MIN);
  assert.equal(E.cardMs('c1'), 35 * MIN);
});

test('a ladder\'s break after the last step shows as one full arc, not an empty ring', () => {
  const steps = ladderPlan().steps, ph = [];
  let at = t0;
  steps.forEach((m, s) => { if (s) { ph.push(bphase(at, 10)); at += 10 * MIN; } ph.push(fphase(at, m, { step: s })); at += m * MIN; });
  ph.push({ ...bphase(at, 30, { long: true }), end: null });
  const s = ringSegments(sess(ladderPlan(), ph), at + 15 * MIN);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].k, s[0].from, s[0].to, s[0].state, s[0].open], ['b', 0, 1, 'cur', true]);
  assert.ok(Math.abs(s[0].left - 0.5) < 1e-9);
});

test('a plan takes whole numbers even when the settings hold a fraction', () => {
  const p = planFrom({ ...F(), preset: 'custom', focus: 24.6, brk: 4.6, longBrk: 14.6, every: 2.5, ladder: { ...F().ladder, brk: 9.6, longBrk: 19.6 } });
  assert.deepEqual([p.focus, p.brk, p.longBrk, p.every, p.ladderBrk, p.ladderLongBrk], [25, 5, 15, 3, 10, 20]);
});
