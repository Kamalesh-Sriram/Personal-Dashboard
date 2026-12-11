/* Pomodoro session actions: the list, blocks, breaks, ratings. DOM-free.
   Every action reads S() at call time, finds things by id, touches game.pomo and saves. */
import { S, save, touch } from './store.js';
import * as E from './engine.js';
import { uid } from './util.js';
import { planFrom, openPhase, nextFocusMs, nextStep, breakFor } from './pomocalc.js';

const DAY = 86400000;
const cur = () => S().game.pomo;
const phase = (k, start, planMs, extra = {}) => ({ k, start, planMs, end: null, step: null, long: false, choice: null, over: false, rate: null, ...extra });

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
    if (f) return E.startActivity(E.activityForCard(f.card, true).id, { cardId: e.c, blk });
  } else if (e) {
    const f = E.findGoalTask(e.t);
    if (f) return E.startActivity(E.activityForGoal(f.g, true).id, { taskId: e.t, blk });
  }
  return E.startActivity(E.focusActivity(true).id, { blk });
}
const nextOpen = p => entries(p).findIndex(x => !x.done && !x.missing);
const blkOf = p => { const i = p.phases.indexOf(openPhase(p)); return p.id + ':' + i; };
/** Start the first open entry under the open focus phase's tag. */
function runNext(p) { runEntry(p, nextOpen(p), blkOf(p)); }
const inFocus = p => { const ph = p && openPhase(p); return !!ph && ph.k === 'f'; };
const done = p => { touch(p); save(); return p; };

function openFocus(p) {
  p.phases.push(phase('f', Date.now(), nextFocusMs(p), { step: nextStep(p) }));
  touch(p); runNext(p);
}

export function startSession(first = null) {
  const st = S();
  if (st.game.pomo) return st.game.pomo;
  const list = first ? [first] : [];
  for (const c of st.cards.today || []) if (!list.some(e => e.c === c.id)) list.push({ c: c.id });
  const p = touch({ id: uid(), startedAt: Date.now(), endedAt: null, plan: planFrom(st.settings.focus), list, phases: [] });
  st.game.pomo = p;
  openFocus(p);
  return done(p);
}

export function selectEntry(i) {
  const p = cur();
  if (!p || !p.list[i]) return;
  if (inFocus(p)) runEntry(p, i, blkOf(p));
  else p.list.unshift(...p.list.splice(i, 1));
  done(p);
}

export function removeEntry(i) {
  const p = cur();
  if (!p || !p.list[i]) return;
  const was = selected(p) === i;
  p.list.splice(i, 1);
  if (was) runNext(p);
  done(p);
}

export function addTask(text) {
  const p = cur();
  if (!p) return null;
  const e = { c: E.saveCard(null, 'today', { text, subs: [] }) };
  p.list.push(e);
  if (inFocus(p) && selected(p) < 0) runNext(p);
  done(p);
  return e;
}

export function completeSelected() {
  const p = cur(), i = p ? selected(p) : -1;
  if (i < 0) return;
  const e = p.list[i];
  if (e.c) E.moveCard(e.c, 'done'); else { E.completeGoalTask(e.t); save(); }
  runNext(p);
  done(p);
}

export function rateBlock(phaseIndex, rate) {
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
}

/** Close the open focus phase with a choice; the break (if any) opens after it. */
function closeFocus(p, choice) {
  const ph = openPhase(p), i = p.phases.indexOf(ph), now = Date.now();
  ph.choice = choice; ph.end = now;
  return { i, worked: now - ph.start, now };
}

export function endBlock(choice, rate = null) {
  const p = cur();
  if (!inFocus(p)) return;
  if (choice === 'keep') { openPhase(p).choice = 'keep'; return done(p); }
  const { i, worked, now } = closeFocus(p, 'break');
  const b = breakFor(p, i, worked);
  p.phases.push(phase('b', now, b.ms, { long: b.long }));
  touch(p);
  E.startActivity(E.breakActivity(true).id, { plan: p.id });   // closes the focus session, so it is recorded before it is rated
  if (rate) rateBlock(i, rate); else done(p);
}
export const breakNow = (rate = null) => endBlock('break', rate);

export function nextBlock() {
  const p = cur(), ph = p && openPhase(p);
  if (!ph || ph.k !== 'b') return;
  ph.end = Date.now();
  openFocus(p);
  done(p);
}

export function afterLadder(choice, rate = null) {
  if (choice === 'long') return endBlock('break', rate);
  if (choice === 'stop') return stopSession(rate);
  const p = cur();
  if (!inFocus(p)) return;
  const { i } = closeFocus(p, 'now');
  openFocus(p);                                   // nextStep wraps to 0 after the last step
  if (rate) rateBlock(i, rate); else done(p);
}

export function stopSession(rate = null) {
  let p = cur();
  if (!p) return;
  E.stopRunning();
  const ph = openPhase(p), i = ph ? p.phases.indexOf(ph) : -1, now = Date.now();
  if (ph) { ph.end = now; if (ph.k === 'f') ph.choice = 'stop'; }
  if (rate && ph && ph.k === 'f') rateBlock(i, rate);
  p = cur();
  p.endedAt = now;
  const { list, ...rest } = p;
  const log = S().game.pomoLog;
  log.push(touch(rest));
  S().game.pomoLog = log.filter(x => x.startedAt >= now - 60 * DAY);
  S().game.pomo = null;
  save();
}
