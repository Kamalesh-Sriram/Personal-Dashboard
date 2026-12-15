/* Pomodoro session actions: the list, blocks, breaks, ratings. DOM-free.
   Every action reads S() at call time, finds things by id, touches game.pomo and saves. */
import { S, save, touch } from './store.js';
import * as E from './engine.js';
import { uid, today } from './util.js';
import { planFrom, openPhase, nextFocusMs, nextStep, breakFor, overrunAt } from './pomocalc.js';

const DAY = 86400000;
/* One write at a time. main.js reconciles on every save, and an engine call inside an action saves
   half-way through it (creating the Break, stopping the timer): reconcile must not repair that. */
let busy = false;
const one = fn => (...args) => {
  if (busy) return fn(...args);
  busy = true;
  try { return fn(...args); } finally { busy = false; }
};

/* With sync on, a copy that has not pulled since the page woke may be hours old: ending or splitting from it
   would undo what another device did meanwhile. main.js says when the copy is fresh; `fresh(t)` also asks for a
   pull begun after `t`. An overrun waits for one begun 10 s past the grace end, time for the other device's push. */
let fresh = () => true;
export const setFresh = fn => { fresh = fn; };

const cur = () => S().game.pomo;
const phase =(k, start, planMs, extra = {}) => ({ k, start, planMs, end: null, step: null, long: false, choice: null, over: false, rate: null, ...extra });

function look(e) {
  if (e.c) { const f = E.findCard(e.c); return { kind: 'c', id: e.c, text: f ? f.card.text : '', done: !!f && f.col === 'done', missing: !f }; }
  const f = E.findGoalTask(e.t);
  return { kind: 't', id: e.t, text: f ? f.t.name : '', done: !!f && !!f.t.done, missing: !f };
}
export const entries = p => (p ? p.list : []).map(look);

export function selected(p = cur()) {
  const a = E.runningActivity(), ph = p && openPhase(p);
  if (!a || !ph || ph.k !== 'f' || !String(a.runBlk || '').startsWith(p.id + ':')) return -1;
  return p.list.findIndex(e => (e.c ? e.c === a.runCardId : e.t === a.runTaskId));
}

/** Run entry i (or the default focus activity) under a block tag. */
function runEntry(p, i, blk) {
  const e = i >= 0 ? p.list[i] : null;
  if (e && e.c) {
    const f = E.findCard(e.c);
    const gt = E.findGoalTask(f && f.card.goalTask) ? f.card.goalTask : null;   // sent over from a goal: its time counts there too
    if (f) return E.startActivity(E.activityForCard(f.card, true).id, { cardId: e.c, taskId: gt, blk });
  } else if (e) {
    const f = E.findGoalTask(e.t);
    if (f) return E.startActivity(E.activityForGoal(f.g, true).id, { taskId: e.t, blk });
  }
  return E.startActivity(E.focusActivity(true).id, { blk });
}
export const nextOpen = p => entries(p).findIndex(x => !x.done && !x.missing);
const blkOf = p => { const i = p.phases.indexOf(openPhase(p)); return p.id + ':' + i; };
/** Start the first open entry under the open focus phase's tag. */
function runNext(p) { runEntry(p, nextOpen(p), blkOf(p)); }
const inFocus = p => { const ph = p && openPhase(p); return !!ph && ph.k === 'f'; };
const done = p => { touch(p); save(); return p; };

function openFocus(p) {
  p.phases.push(phase('f', Date.now(), nextFocusMs(p), { step: nextStep(p) }));
  touch(p); runNext(p);
}

export const startSession = one((first = null) => {
  const st = S();
  if (st.game.pomo) return st.game.pomo;
  const list = first ? [first] : [];
  for (const c of st.cards.today || []) if (!list.some(e => e.c === c.id)) list.push({ c: c.id });
  const p = touch({ id: uid(), startedAt: Date.now(), endedAt: null, plan: planFrom(st.settings.focus), list, phases: [] });
  st.game.pomo = p;
  openFocus(p);
  return done(p);
});

export const selectEntry = one((i) => {
  const p = cur();
  if (!p || !p.list[i]) return;
  if (inFocus(p)) {
    const s = selected(p);
    if (s >= 0 && s !== i) [p.list[s], p.list[i]] = [p.list[i], p.list[s]];   // a true swap: the old task takes the chosen one's place in Up next
    runEntry(p, s >= 0 && s !== i ? s : i, blkOf(p));
  } else p.list.unshift(...p.list.splice(i, 1));
  done(p);
});

export const removeEntry = one((i) => {
  const p = cur();
  if (!p || !p.list[i]) return;
  const was = selected(p) === i;
  p.list.splice(i, 1);
  if (was) runNext(p);
  done(p);
});

export const addTask = one((text) => {
  const id = cur() && cur().id;
  if (!id) return null;
  const e = { c: E.saveCard(null, 'today', { text, subs: [] }) };
  const p = cur();                                  // saving the card can take in another tab's copy
  if (!p || p.id !== id) return null;
  p.list.push(e);
  if (inFocus(p) && selected(p) < 0) runNext(p);
  done(p);
  return e;
});

/** Put an existing card ({ c }) or goal task ({ t }) on the list once; its index, or -1 with no session. */
export const addEntry = one((e) => {
  const p = cur();
  if (!p || !e || !(e.c || e.t)) return -1;
  const i = p.list.findIndex(x => (e.c ? x.c === e.c : x.t === e.t));
  if (i >= 0) return i;
  p.list.push(e.c ? { c: e.c } : { t: e.t });
  done(p);
  return p.list.length - 1;
});

export const completeSelected = one(() => {
  const p = cur(), i = p ? selected(p) : -1;
  if (i < 0) return;
  const e = p.list[i];
  if (e.c) E.moveCard(e.c, 'done'); else { E.completeGoalTask(e.t); save(); }
  runNext(p);
  done(p);
});

export const rateBlock = one((phaseIndex, rate) => {
  const p = cur(), ph = p && p.phases[phaseIndex];
  if (!ph || !(rate >= 1 && rate <= 5)) return;
  ph.rate = rate;
  const blk = p.id + ':' + phaseIndex;
  for (const a of S().activities) {
    let hit = false;
    for (const s of a.sessions || []) if (s.blk === blk) { s.eff = rate / 5; hit = true; }
    if (hit) touch(a);
  }
  E.invalidate();
  done(p);
});

/** Close the open focus phase with a choice; the break (if any) opens after it. */
function closeFocus(p, choice) {
  const ph = openPhase(p), i = p.phases.indexOf(ph), now = Date.now();
  ph.choice = choice; ph.end = now;
  return { i, worked: now - ph.start, now };
}

export const endBlock = one((choice, rate = null) => {
  const p = cur();
  if (!inFocus(p)) return;
  if (choice === 'keep') { openPhase(p).choice = 'keep'; return done(p); }
  const { i, worked, now } = closeFocus(p, 'break');
  const b = breakFor(p, i, worked);
  p.phases.push(phase('b', now, b.ms, { long: b.long }));
  touch(p);
  E.startActivity(E.breakActivity(true).id, { plan: p.id });   // closes the focus session, so it is recorded before it is rated
  if (rate) rateBlock(i, rate); else done(p);
});
export const breakNow = (rate = null) => endBlock('break', rate);

export const nextBlock = one(() => {
  if (cur()) overrun(cur(), Date.now());           // back after the grace end: seen here, so no pull need confirm it
  const p = cur(), ph = p && openPhase(p);         // read after its save, which may take in another tab's copy
  if (!ph || ph.k !== 'b') return;
  ph.end = Date.now();
  openFocus(p);
  done(p);
});

export const afterLadder = one((choice, rate = null) => {
  if (choice === 'long') return endBlock('break', rate);
  if (choice === 'stop') return stopSession(rate);
  const p = cur();
  if (!inFocus(p)) return;
  const { i } = closeFocus(p, 'now');
  openFocus(p);                                   // nextStep wraps to 0 after the last step
  if (rate) rateBlock(i, rate); else done(p);
});

/** Close the open phase at `at`, move the session to the log and save. */
function archive(p, at) {
  const ph = openPhase(p);
  if (ph) { ph.end = at; if (ph.k === 'f') ph.choice = 'stop'; }
  p.endedAt = at;
  const { list, ...rest } = p;
  S().game.pomoLog = [...S().game.pomoLog.filter(x => x.id !== p.id && x.startedAt >= at - 60 * DAY), touch(rest)];   // one entry per session
  S().game.pomo = null;
  save();
  return true;
}

export const stopSession = one((rate = null) => {
  const p = cur();
  if (!p) return;
  overrun(p, Date.now());                          // stopped after the grace end: seen here, so no pull need confirm it
  // a merge in the saves below may end this session or swap in another one: touch only this one
  const id = p.id, same = () => (cur() && cur().id === id ? cur() : null);
  E.stopRunning();
  const q = same(), ph = q && openPhase(q);
  if (rate && ph && ph.k === 'f') rateBlock(q.phases.indexOf(ph), rate);
  if (same()) archive(same(), Date.now());
});

/** The latest end among recorded sessions that pass `test(activity, session)`, else null. */
function lastEnd(test) {
  let t = null;
  for (const a of S().activities) for (const s of a.sessions || []) if (test(a, s) && s.end > t) t = s.end;
  return t;
}

/** The running timer is the source of truth: repair the open session from it, wherever the timer was changed
 *  (Track, another device, the day-turnover cleanup). Returns true when it saved; a second call then does nothing. */
export const reconcile = (now = Date.now()) => (busy ? false : one(repair)(now));
function repair(now) {
  const st = S(), p = st.game.pomo, ph = p && openPhase(p);
  if (!ph) return false;
  const a = E.runningActivity();
  if (ph.k === 'f') {
    const blk = blkOf(p);
    if (!a) return fresh() && archive(p, lastEnd((x, s) => s.blk === blk) || now);
    if (E.isEscape(a) && !a.runPlan) return fresh() && archive(p, a.lastStart);
    const i = selected(p), x = i >= 0 && look(p.list[i]);
    if (!x || !(x.done || x.missing)) return false;
    runNext(p);                                     // as completeSelected does once the task is ticked or deleted; starting it saves
    return true;
  }
  const b = E.breakActivity(), at = overrunAt(p, st.settings.focus.grace);
  if (!(a && b && a.id === b.id && (a.runPlan === p.id || (ph.over && !a.runPlan)))) {
    if (!fresh()) return false;
    // the Break stopped or gave way: if it had already run past the grace (stopped at the day turnover, say), that is still an overrun
    const s = !ph.over && b && (b.sessions || []).find(x => x.plan === p.id && x.start >= ph.start && x.end > at);
    if (s) overran(st, ph);
    archive(p, lastEnd((x, y) => x === b && y.start >= ph.start) || now);
    if (s) E.splitSession(b.id, s.start, at);
    return true;
  }
  return fresh(at + 10000) && overrun(p, now);
}

/** The open Break of `p` still running at `now`, past its grace end: mark the overrun and split the Break's timer
 *  at the grace end. Returns true when it saved. */
function overrun(p, now) {
  const st = S(), ph = openPhase(p), a = E.runningActivity(), b = E.breakActivity(), at = overrunAt(p, st.settings.focus.grace);
  if (!ph || ph.k !== 'b' || ph.over || now <= at || !(a && b && a.id === b.id && a.runPlan === p.id)) return false;   // strictly past it: splitSession cuts only before the clock
  overran(st, ph);                                 // marked before the split, whose save carries it
  touch(p);
  if (!E.splitSession(b.id, a.lastStart, at)) save();
  return true;
}

/** Mark the break overrun. A fold counts only with the rival on, off a rest day, and when a break challenge applies. */
function overran(st, ph) {
  ph.over = true;
  const bc = st.settings.breakCheck || 'always';
  if (st.settings.modules.shadow && !E.isRest(today()) && (bc === 'always' || (bc === 'campaign' && st.game.campaign.on))) { st.game.folds = (st.game.folds || 0) + 1; E.breakWeek().folds++; }
}
