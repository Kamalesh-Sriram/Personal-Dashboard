/* ══════════════════════════════════════════════════════════════════════
   ENGINE: every number on the dashboard is computed here.

   Nothing in this file touches the DOM, so it runs unchanged under
   `node --test` (see /tests).

   Design rule carried over from v4: store facts, derive scores. Sessions,
   habit check-offs and settled-day verdicts are stored; XP, streaks,
   reputation, rank and records are folded from them on demand. Derived
   numbers cannot drift between devices because there is nothing to drift.
   ══════════════════════════════════════════════════════════════════════ */
import { S, save, saveQuiet, touch, tombstone, onChange } from './store.js';
import * as CC from './campcalc.js';
import { nightMin } from './sleepcalc.js';
import { today, ymd, addDays, parseYmd, daysBetween, clamp, avg, hmToMin, uid, slug, dateOf, dayStartTs, dayEndTs, minOfDay, clockToDayMin, fmtDur, fmtMins, fmtMinOfDay } from './util.js';

/* ── constants ── */
export const TIERS = {
  deep:    { label: 'Deep',    mult: 1,    focus: true,  note: 'Starts the day clock and builds combo.' },
  upkeep:  { label: 'Upkeep',  mult: 0.5,  focus: true,  note: 'Counts as work and builds combo.' },
  tracked: { label: 'Tracked', mult: 0.15, focus: false, note: 'Logged, but breaks a combo chain.' }
};
export const COMBO = { gapMs: 15 * 60000, minMs: 5 * 60000, step: 0.2, cap: 3 };
export const MIN_SESSION_MS = 15 * 1000;       // shorter is a mis-tap
export const MAX_RUN_MS = 12 * 3600000;        // a forgotten timer is capped, not trusted
export const FOCUS_GATE_MS = 25 * 60000;       // focus needed before a break goes unchallenged
export const LOCK_MIN_MS = 90 * 1000;          // lock-in minimum before exit unlocks (the default; see lockMs)
/** How long a Lock in holds before Stop unlocks. Settings > Day & scoring. */
export const lockMs = () => Math.max(clamp(Number(S().settings.lockSecs ?? 90), 0, 3600), isV2() ? campaignRules().lock || 0 : 0) * 1000;
/** Ms until Stop and Hide unlock, derived from when the run started (never from when a window was opened). */
export const lockLeftMs = (start, now = Date.now(), lock = lockMs()) => Math.max(0, lock - (now - start));
/** From this day on, a deep block pays in proportion to how focused it was
 *  (see blockRate). Earlier blocks keep paying as they always did, so the
 *  rule does not rewrite levels already earned. */
export const RATED_FROM = '2026-11-23';
export const UNRATED_RATE = 0.6;                // a deep block not rated yet pays as a 3/5

export const HABIT_DIFF = {
  trivial: { label: 'Trivial', gain: 50, loss: 15, days: 21 },
  easy:    { label: 'Easy',    gain: 35, loss: 10, days: 30 },
  medium:  { label: 'Medium',  gain: 25, loss: 8,  days: 45 },
  hard:    { label: 'Hard',    gain: 15, loss: 5,  days: 66 }
};
/** When in the day a habit belongs. Missing means Unscheduled. Before bed is the routine the wind-down cue names. */
export const HABIT_GROUPS = [['morning', 'Morning'], ['evening', 'Evening'], ['bed', 'Before bed'], ['none', 'Unscheduled']];
export const groupOf = h => (HABIT_GROUPS.some(g => g[0] === h.group) ? h.group : 'none');
export const groupRank = h => HABIT_GROUPS.findIndex(g => g[0] === groupOf(h));
export const HABIT_LEVELS = [
  { level: 1, name: 'Starting', min: 0 },
  { level: 2, name: 'Building', min: 200 },
  { level: 3, name: 'Consistent', min: 500 },
  { level: 4, name: 'Established', min: 800 },
  { level: 5, name: 'Mastered', min: 1000 }
];
export const STREAK_MILESTONES = [7, 14, 21, 30, 66];
export const OBJ_WEIGHT = { critical: 0.5, primary: 0.35, fallback: 0.15 };

/* ── caches, dropped whenever the document changes ── */
let _idx = null;
const _memo = new Map();
export function invalidate() { _idx = null; _memo.clear(); }
onChange(invalidate);
function memo(key, fn) {
  if (_memo.has(key)) return _memo.get(key);
  if (_memo.size > 600) _memo.clear();          // live keys are per-second; never let them pile up
  const v = fn(); _memo.set(key, v); return v;
}
/** Board cards sent over from a goal, card id to goal task id. */
function cardGoalTasks() {
  const m = new Map();
  Object.values(S().cards).forEach(col => (col || []).forEach(c => { if (c.goalTask) m.set(c.id, c.goalTask); }));
  return m;
}
function index() {
  if (_idx) return _idx;
  const byDate = new Map(), byCard = new Map(), byTask = new Map(), linked = cardGoalTasks();
  S().activities.forEach(a => (a.sessions || []).forEach(s => {
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push({ a, s });
    if (s.cardId) byCard.set(s.cardId, (byCard.get(s.cardId) || 0) + s.dur);
    const task = s.taskId || linked.get(s.cardId);     // older Pomodoro sessions on a card from a goal carry only the card
    if (task) { if (!byTask.has(task)) byTask.set(task, []); byTask.get(task).push(s); }
  }));
  _idx = { byDate, byCard, byTask, linked };
  return _idx;
}

/* ══════════════════════ TIME & SESSIONS ══════════════════════ */

export function winMinutes() {
  const w = S().settings.window;
  const start = hmToMin(w.start);
  let end = hmToMin(w.end);
  // an end before the start means the next morning: 07:00 to 01:00 is a 18-hour window ending at minute 1500
  if (end <= start) end = end > 0 && end < start ? end + 24 * 60 : 24 * 60;
  return { start, end, total: end - start };
}
/** What the Home hours figure shows: time left in the working day, time until it starts, or that it ended. */
export function dayLeft(now, w) {
  if (now < w.start) { const f = fmtMins(Math.ceil(w.start - now)); return { figure: f, label: 'until your day starts', title: `Your day starts in ${f}` }; }
  if (now >= w.end) return { figure: '', label: 'Your day has ended', title: 'Your working day has ended' };
  const f = fmtMins(Math.floor(w.end - now));
  return { figure: f, label: 'left today', title: `${f} left of the ${fmtMins(w.total)} you set` };
}
export function nowMinutes() { return minOfDay(Date.now(), today()); }

/** Name with the owner's own icon in front, if they gave it one. */
export const label = x => (x ? (x.emoji ? x.emoji + ' ' : '') + x.name : '');
/* Saved calendar marks (calendar.js): one list, no duplicates, at most MARKS_MAX. */
export const MARKS_MAX = 16;
export const marksAdd = (list, m) => (list.includes(m) || list.length >= MARKS_MAX ? list : [...list, m]);
export const marksRemove = (list, m) => list.filter(x => x !== m);
export const tierOf = a => (a && TIERS[a.weight] ? a.weight : 'upkeep');
export const isEscape = a => !!(a && a.isEscape);
export const countsAsFocus = a => TIERS[tierOf(a)].focus && !isEscape(a);
export const isDeep = a => tierOf(a) === 'deep' && !isEscape(a);
export const runningActivity = () => S().activities.find(a => a.isRunning && a.lastStart) || null;

/** Sessions on a date, oldest first. A running timer appears as a live
 *  session holding only what it has accrued today, capped. */
export function sessionsOn(date, includeRunning = true) {
  const out = (index().byDate.get(date) || []).slice();
  if (includeRunning && date === today()) {
    const a = runningActivity();
    if (a) {
      const start = Math.max(a.lastStart, dayStartTs(date));
      const dur = clamp(Date.now() - start, 0, MAX_RUN_MS);
      out.push({ a, s: { date, start, end: start + dur, dur, eff: null, live: true, cardId: a.runCardId || null, taskId: a.runTaskId || null, ...(a.runPlan ? { plan: a.runPlan } : {}), ...(a.runBlk ? { blk: a.runBlk } : {}) } });
    }
  }
  return out.sort((x, y) => x.s.start - y.s.start);
}
/** Focus hours are Deep work only. Upkeep still earns its half rate and builds the combo,
 *  but it is not focus. */
export const focusMsOn = date => sessionsOn(date).reduce((n, { a, s }) => n + (isDeep(a) ? s.dur : 0), 0);
export const trackedMsOn = date => sessionsOn(date).reduce((n, { s }) => n + s.dur, 0);
export const actMsOn = (a, date) => sessionsOn(date).reduce((n, x) => n + (x.a === a ? x.s.dur : 0), 0);

/** Time logged against a board card, from sessions that carry its id. */
export function cardMs(cardId) {
  let ms = index().byCard.get(cardId) || 0;
  const a = runningActivity();
  if (a && a.runCardId === cardId) ms += clamp(Date.now() - a.lastStart, 0, MAX_RUN_MS);
  return ms;
}

/** Time logged against a goal task. `since` (a YYYY-MM-DD date) limits it
 *  to sessions on or after that day. A running timer counts as it goes. */
export function taskMs(taskId, since = null) {
  let ms = 0;
  (index().byTask.get(taskId) || []).forEach(s => { if (!since || s.date >= since) ms += s.dur; });
  const a = runningActivity();
  if (a && (a.runTaskId || index().linked.get(a.runCardId)) === taskId) ms += clamp(Date.now() - a.lastStart, 0, MAX_RUN_MS);
  return ms;
}
export function findGoalTask(id) {
  if (!id) return null;
  for (const g of S().goals) for (const m of g.milestones || []) {
    if (m.id === id) return { g, m, t: m };          // a milestone with no tasks of its own is timed as one
    const t = (m.tasks || []).find(x => x.id === id);
    if (t) return { g, m, t };
  }
  return null;
}
/** Tick a goal task off, or a milestone with every task under it. Returns true if it changed. */
export function completeGoalTask(id) {
  const f = findGoalTask(id);
  if (!f || f.t.done) return false;
  f.t.done = true;
  if (f.t === f.m) for (const t of f.m.tasks || []) t.done = true;
  S().game.notif.lastTaskAt = Date.now();
  f.m.done = (f.m.tasks || []).length ? f.m.tasks.every(x => x.done) : true;
  stampMilestone(f.m);
  touch(f.g);
  return true;
}
/** Sub tasks on a goal task: the same {id, t, done} steps a board card has. Ticking one never completes the task. */
export function addGoalSub(t, text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const sub = { id: uid(), t: s, done: false };
  (t.subs || (t.subs = [])).push(sub);
  return sub;
}
export function toggleGoalSub(t, id) {
  const s = (t.subs || []).find(x => x.id === id);
  if (s) s.done = !s.done;
  return !!s;
}
export function removeGoalSub(t, id) { t.subs = (t.subs || []).filter(x => x.id !== id); }
/** What a running timer is for, in words: the board task, else the goal task, else nothing. */
export function runningTaskName(a = runningActivity()) {
  if (!a) return '';
  const f = a.runCardId ? findCard(a.runCardId) : null;
  if (f) return f.card.text;
  const g = findGoalTask(a.runTaskId);
  return g ? g.t.name : '';
}

/** What share of its full XP a block pays. Only a 5/5 deep block pays in
 *  full; a 4/5 pays 80%, and so on down. A deep block of five minutes or more
 *  that has not been rated yet (a running one included) pays as a 3/5, so
 *  rating it is always worth doing. Everything else, and anything before
 *  RATED_FROM, pays in full. */
export function blockRate(a, s) {
  if (!isDeep(a) || s.date < RATED_FROM) return 1;
  if (s.eff != null) return clamp(s.eff, 0, 1);
  return s.dur >= COMBO.minMs || s.live ? UNRATED_RATE : 1;
}

/** Duration-weighted mean of the sessions that were rated (0..1), or null. */
export function efficiencyOn(date) {
  let ws = 0, td = 0;
  sessionsOn(date, false).forEach(({ s }) => { if (s.eff != null) { ws += s.eff * s.dur; td += s.dur; } });
  return td ? ws / td : null;
}

/** Minutes from the window opening to the first deep block: the direct
 *  measure of activation energy. Breaks and upkeep do not count as starting. */
export function ttfbFor(date) {
  const starts = sessionsOn(date).filter(({ a }) => isDeep(a)).map(({ s }) => s.start);
  if (!starts.length) return null;
  return Math.max(0, Math.round(minOfDay(Math.min(...starts), date) - winMinutes().start));
}

/** Walk a day's sessions and work out the combo chain each one sat in.
 *  Uninterrupted work compounds, so back-to-back blocks pay more; a long
 *  gap or anything that is not work resets the chain. */
export function comboWalk(date) {
  const list = sessionsOn(date).map(x => ({ ...x, mult: 1, chain: 0 }));
  let chain = 0, prevEnd = null, longest = 0;
  for (const it of list) {
    if (isEscape(it.a) && it.s.plan) { prevEnd = it.s.end; continue; }   // a planned break keeps the chain
    if (!countsAsFocus(it.a)) { chain = 0; prevEnd = null; continue; }
    if (!it.s.live && it.s.dur < COMBO.minMs) continue;            // too short to join, too short to break
    if (prevEnd !== null && it.s.start - prevEnd > COMBO.gapMs) chain = 0;
    chain++; prevEnd = it.s.end;
    longest = Math.max(longest, chain);
    it.chain = chain;
    it.mult = chain > 1 ? round1(Math.min(COMBO.cap, 1 + COMBO.step * (chain - 1))) : 1;
  }
  const alive = date === today() && prevEnd !== null && Date.now() - prevEnd <= COMBO.gapMs;
  const cur = alive ? chain : 0;
  return { list, longest, chain: cur, mult: cur > 1 ? round1(Math.min(COMBO.cap, 1 + COMBO.step * (cur - 1))) : 1, dropsAt: alive ? prevEnd + COMBO.gapMs : null };
}

/* ══════════════════════ ACTIVITY TIMERS ══════════════════════ */

/** Record [start, end) against an activity, split where one day turns into
 *  the next so each day owns only its own time. */
function recordSpan(a, start, end, extra = {}) {
  if (!a.sessions) a.sessions = [];
  let kept = false, s = start;
  while (s < end) {
    const date = dateOf(s), e = Math.min(end, Math.max(s + 1, dayEndTs(date)));
    if (e - s >= MIN_SESSION_MS) { a.sessions.push({ date, start: s, end: e, dur: e - s, eff: null, ...extra }); kept = true; }
    s = e;
  }
  return kept;
}
function stopOne(a, at = Date.now()) {
  const start = a.lastStart, extra = { ...(a.runCardId ? { cardId: a.runCardId } : {}), ...(a.runTaskId ? { taskId: a.runTaskId } : {}), ...(a.runPlan ? { plan: a.runPlan } : {}), ...(a.runBlk ? { blk: a.runBlk } : {}) };
  a.isRunning = false; a.lastStart = 0; a.runCardId = null; a.runTaskId = null; a.runPlan = null; a.runBlk = null;
  touch(a);
  return recordSpan(a, start, Math.min(at, start + MAX_RUN_MS), extra);
}
/** Stop whatever is running. Returns { activity, kept } or null. */
export function stopRunning() {
  const a = runningActivity();
  if (!a) return null;
  const kept = stopOne(a);
  invalidate(); save();
  return { activity: a, kept };
}
/** Start an activity (stopping any other first). `cardId` links the time
 *  to a board task, `taskId` to a task inside a goal. */
export function startActivity(id, { cardId = null, taskId = null, plan = null, blk = null } = {}) {
  const a = S().activities.find(x => x.id === id);
  if (!a) return null;
  S().activities.forEach(o => { if (o.isRunning && o !== a) stopOne(o); });
  // switching to another task under the same activity closes the block so far (it stays with the
  // task it was for) and starts a new one from zero; the same task keeps running
  if (a.isRunning && ((a.runCardId || null) !== cardId || (a.runTaskId || null) !== taskId || (a.runPlan || null) !== plan || (a.runBlk || null) !== blk)) stopOne(a);
  if (!a.isRunning) { a.isRunning = true; a.lastStart = Date.now(); }
  a.runCardId = cardId;
  a.runTaskId = taskId;
  a.runPlan = plan;
  a.runBlk = blk;
  touch(a);
  invalidate(); save();
  return a;
}
/** The Break activity Pomodoro breaks are logged against: by id, else the first escape named Break,
 *  else (when asked to) a fresh one. */
export function breakActivity(create = false) {
  const acts = S().activities, id = slug('act', 'Break');
  const found = acts.find(x => x.id === id) || acts.find(x => isEscape(x) && x.name === 'Break');
  if (found || !create) return found || null;
  // a deleted Break left a tombstone on its id, and every merge would drop a new one made with it
  const a = { id: S().tomb[id] ? uid() : id, name: 'Break', emoji: '', color: '#9AA0A8', weight: 'tracked', isEscape: true, isRunning: false, lastStart: 0, sessions: [] };
  touch(a); acts.push(a); invalidate(); save();
  return a;
}
/** The Nap activity planned naps are logged against: by id, else the first escape named Nap, else (when asked to) a fresh one. */
export function napActivity(create = false) {
  const acts = S().activities, id = slug('act', 'Nap');
  const found = acts.find(x => x.id === id) || acts.find(x => isEscape(x) && x.name === 'Nap');
  if (found || !create) return found || null;
  const a = { id: S().tomb[id] ? uid() : id, name: 'Nap', emoji: '', color: '#7C86C8', weight: 'tracked', isEscape: true, isRunning: false, lastStart: 0, sessions: [] };
  touch(a); acts.push(a); invalidate(); save();
  return a;
}
/** Cut the session starting at `start` in two at `at`. The first half keeps its plan tag, the second
 *  does not (a break that overran stops being planned). A running activity is closed at `at` and
 *  carries on unplanned. */
export function splitSession(actId, start, at) {
  const a = S().activities.find(x => x.id === actId);
  if (!a) return false;
  if (a.isRunning && a.lastStart === start) {
    if (!(at > start && at < Date.now())) return false;
    stopOne(a, at);
    a.isRunning = true; a.lastStart = at; a.runPlan = null;
    touch(a); invalidate(); save();
    return true;
  }
  const i = (a.sessions || []).findIndex(x => x.start === start);
  const s = i < 0 ? null : a.sessions[i];
  if (!s || !(at > s.start && at < s.end)) return false;
  const { plan, ...rest } = s;
  a.sessions.splice(i, 1, { ...s, end: at, dur: at - s.start }, { ...rest, date: dateOf(at), start: at, dur: s.end - at });
  touch(a); invalidate(); save();
  return true;
}
export const HOLD_MS = 15 * 60000;              // "work 15 minutes first"
export const HOLD_GRACE_MS = 45 * 60000;        // after which the break is yours for this long, unchallenged
/** Is a break about to be challenged? Every time, by default (Settings >
 *  Game: always, during a campaign, or off), except on a rest day and in the
 *  while after holding the line for the 15 minutes asked. */
export const EARNED_MS = 30 * 60000;           // a break this soon after real work is earned, not an escape
export function needsEscapeChallenge(a) {
  const st = S(), t = today(), now = Date.now();
  if (!isEscape(a) || isRest(t) || !breakCheckOn() || fmDay(t)) return false;
  if (foodOpen()) return true;                                            // a campaign's food rule challenges even an earned break
  const until = st.game.notif.holdUntil || 0;
  if (now >= until && now < until + HOLD_GRACE_MS) return false;          // held the line: the break is yours
  return !breakEarned();
}
/** Is the break check on? Settings > Game says always, during a campaign or off; a signed campaign with a fold limit or the food rule forces it on. */
export function breakCheckOn() {
  const st = S(), mode = st.settings.breakCheck || 'always';
  if (mode === 'always' || (mode === 'campaign' && st.game.campaign.on)) return true;
  if (!campCovers(today())) return false;
  const r = campaignRules();
  return 'folds' in r || 'food' in r;
}
/** The food rule is still open: a campaign day with no real Deep block of 15 minutes yet. */
export function foodOpen() {
  const t = today();
  return campCovers(t) && 'food' in campaignRules(t) && !sessionsOn(t).some(({ a, s }) => isDeep(a) && !s.manual && s.dur >= HOLD_MS);
}
/** A fold: took the break anyway. Counts for the week, the day and the campaign. The caller saves. */
export function addFold() {
  const g = S().game, t = today();
  g.folds = (g.folds || 0) + 1; breakWeek().folds++;
  if (!g.foldDay) g.foldDay = {};
  g.foldDay[t] = (g.foldDay[t] || 0) + 1;
}
/** Is a break earned right now? When the day's focus target is reached, or
 *  within 30 minutes of finishing a Deep block (five minutes or longer, the
 *  one running now included) or of completing a task. */
export function breakEarned() {
  const st = S(), t = today(), now = Date.now();
  if (focusMsOn(t) >= Math.max(0.5, Number(st.settings.targets.hours) || 6) * 3600000) return true;
  if (now - (st.game.notif.lastTaskAt || 0) < EARNED_MS) return true;
  return sessionsOn(t).some(({ a, s }) => isDeep(a) && s.dur >= COMBO.minMs && (s.live || now - s.end < EARNED_MS));
}
/** This week's record against breaks, Monday to Sunday: it starts again each week. */
export function breakWeek() {
  const g = S().game, t = today(), monday = addDays(t, -((parseYmd(t).getDay() + 6) % 7));
  if (!g.breakWeek || g.breakWeek.week !== monday) g.breakWeek = { week: monday, holds: 0, folds: 0 };
  return g.breakWeek;
}

/** Timers left running across midnight or past the cap are closed where
 *  they should have ended, so they neither inflate today nor grow forever. */
export function closeStaleTimers() {
  let changed = false;
  S().activities.forEach(a => {
    if (!a.isRunning || !a.lastStart) return;
    const startDay = dateOf(a.lastStart);
    if (startDay === today() && Date.now() - a.lastStart <= MAX_RUN_MS) return;
    stopOne(a, Math.min(Date.now(), dayEndTs(startDay) - 1));
    changed = true;
  });
  if (changed) { invalidate(); save(); }
  return changed;
}

/** The activity LOCK IN falls back to when a task has no linked tag.
 *  Rendering only needs to name it; it is created for real (`create`) the
 *  first time a timer actually starts. */
export function focusActivity(create = false) {
  const st = S();
  let a = st.activities.find(x => x.id === st.game.focusActId) || st.activities.find(x => isDeep(x));
  if (!a) {
    a = { id: slug('act', 'Deep Work'), name: 'Deep Work', emoji: '', color: '#2BD4F0', weight: 'deep', isEscape: false, isRunning: false, lastStart: 0, sessions: [] };
    if (create) st.activities.unshift(a);
  }
  return a;
}
/** Where a task's time is logged: the activity set on the task itself,
 *  else the one its tag is linked to, else its goal's, else the default. */
export function activityForCard(card, create = false) {
  const st = S();
  const own = card && card.activityId && st.activities.find(x => x.id === card.activityId);
  if (own) return own;
  const tag = card && st.tags.find(t => t.id === card.tagId);
  if (tag) { const a = st.activities.find(x => x.id === tag.activityId); if (a) return a; }
  const from = card && card.goalTask ? findGoalTask(card.goalTask) : null;     // sent over from a goal
  return from ? activityForGoal(from.g, create) : focusActivity(create);
}
/** A goal can name the activity its time is logged under. */
export function activityForGoal(g, create = false) {
  return (g && S().activities.find(a => a.id === g.activityId)) || focusActivity(create);
}

/* ══════════════════════ BOARD ══════════════════════ */

export function findCard(id) {
  const st = S();
  for (const col of st.columns) {
    const i = (st.cards[col.id] || []).findIndex(c => c.id === id);
    if (i >= 0) return { card: st.cards[col.id][i], col: col.id, index: i };
  }
  return null;
}
export function moveCard(id, toCol, toIndex = null) {
  const f = findCard(id);
  if (!f) return;
  const st = S();
  st.cards[f.col].splice(f.index, 1);
  const dest = st.cards[toCol] || (st.cards[toCol] = []);
  if (toCol === 'done') {
    if (!f.card.doneAt) { f.card.doneAt = today(); f.card.pace = paceMult(f.card); }
    S().game.notif.lastTaskAt = Date.now();
    completeGoalTask(f.card.goalTask);                   // it came from a goal: tick it there too
  } else { delete f.card.doneAt; delete f.card.pace; }
  dest.splice(toIndex === null ? dest.length : clamp(toIndex, 0, dest.length), 0, touch(f.card));
  invalidate(); save();
}
/** Tasks completed on a date: the ones still sitting in Done, plus any
 *  that were cleared out of it since (counted when they were cleared). */
export const tasksDoneOn = date => (S().cards.done || []).filter(c => c.doneAt === date).length + ((S().days[date] || {}).tasksArchived || 0);

/** Tasks done and tasks still open in Today, for the efficacy the app works out. Only today's list is known:
 *  what was left over on a past day was never recorded, so a past day has no open count. */
export function efficacyCounts(st, date) {
  const done = (st.cards.done || []).filter(c => c.doneAt === date).length + ((st.days[date] || {}).tasksArchived || 0);
  return { done, open: date === today() ? (st.cards.today || []).length : null };
}
/** Efficacy worked out from the tasks (derived, never stored): done / (done + still open), whole percent.
 *  null when there is nothing to go on: no tasks at all, or a past day (see efficacyCounts). */
export function autoEfficacy(st, date) {
  const { done, open } = efficacyCounts(st, date);
  return open == null || done + open === 0 ? null : Math.round(100 * done / (done + open));
}
/** The figure shown everywhere: what he saved, else the worked-out value. */
export function efficacyOn(date, st = S()) {
  const v = (st.days[date] || {}).efficacy;
  return Number.isFinite(v) ? v : autoEfficacy(st, date);
}

/** What finishing a task pays against its estimate, as a multiple of the usual task XP.
 *  Done in the estimate or less pays more: +1% for each 1% of the estimate to spare, up to
 *  +50% at half the estimate or under. Over it pays less: -0.5% for each 1% over, down to
 *  a floor of 0.25 (paid as 0.3, the multiplier rounds to a tenth) at two and a half times the estimate. A task with no estimate, or with under a minute
 *  timed against it, pays the usual. */
const PRI_RANK = { high: 3, med: 2, low: 1 };
/** Where a task of this priority lands in a column: just under the last task ranked above it (ignoring itself). */
export function priSlot(list, pri, selfId = null) {
  const r = PRI_RANK[pri] || 0, rest = list.filter(c => c.id !== selfId);
  let i = rest.length;
  while (i > 0 && (PRI_RANK[rest[i - 1].pri] || 0) <= r) i--;
  return i;
}

/* Dialog saves. A dialog can stay open while sync or another tab replaces the
   whole state, so these look their target up by id in the state as it is now,
   never in the copy the dialog opened with. null: it was deleted meanwhile. */

/** The task dialog: a new task (id null) or an edit. A task added with a priority,
 *  or whose priority changes, goes to the top of its band in the column. */
export function saveCard(id, col, fields) {
  const st = S(), to = st.cards[col] ? col : 'today', list = st.cards[to];
  const slot = to !== 'done' && fields.pri ? priSlot(list, fields.pri, id) : null;
  if (id == null) {
    const nc = touch({ id: uid(), ...fields });
    if (to === 'done') nc.doneAt = today();
    if (slot !== null) list.splice(slot, 0, nc); else list.push(nc);
    invalidate(); save();
    return nc.id;
  }
  const f = findCard(id);
  if (!f) return null;
  const changed = f.card.pri !== fields.pri;
  Object.assign(f.card, fields); touch(f.card);
  if (f.col !== to) { save(); moveCard(id, to, slot); return id; }
  if (changed && slot !== null && f.index !== slot) { moveCard(id, to, slot); return id; }
  invalidate(); save();
  return id;
}
/** The activity dialog: a new activity (id null) or an edit. */
export function saveActivity(id, fields) {
  const st = S();
  if (id == null) {
    const a = touch({ id: uid(), ...fields, order: activitiesIn(st.activities, tierOf(fields)).length, isRunning: false, lastStart: 0, sessions: [] });
    st.activities.push(a); invalidate(); save();
    return a.id;
  }
  const a = st.activities.find(x => x.id === id);
  if (!a) return null;
  // a new kind puts it at the end of that kind's list
  if (tierOf(fields) !== tierOf(a)) fields = { ...fields, order: activitiesIn(st.activities, tierOf(fields)).length };
  Object.assign(a, fields); touch(a); invalidate(); save();
  return id;
}
/** One kind's activities in the order they are shown. A missing `order` (older data) sorts first, in list order. */
export const activitiesIn = (list, kind) => list.filter(a => tierOf(a) === kind)
  .sort((x, y) => (typeof x.order === 'number' ? x.order : -1) - (typeof y.order === 'number' ? y.order : -1));
/** A drop: the activity goes to kind `toKind` at index `toIndex` of that kind's list (counted without it). Returns
 *  { id, weight, order } for every activity, in shown order. A break stays Tracked, as the Edit window keeps it. */
export function moveActivity(list, id, toKind, toIndex) {
  const groups = Object.fromEntries(Object.keys(TIERS).map(k => [k, activitiesIn(list, k).map(a => a.id)]));
  const from = Object.keys(groups).find(k => groups[k].some(x => String(x) === String(id)));
  if (from) {
    const item = groups[from].find(x => String(x) === String(id));
    groups[from] = groups[from].filter(x => x !== item);
    const kind = list.find(a => a.id === item).isEscape ? 'tracked' : (TIERS[toKind] ? toKind : from);
    groups[kind].splice(clamp(toIndex, 0, groups[kind].length), 0, item);
  }
  return Object.entries(groups).flatMap(([k, ids]) => ids.map((x, i) => ({ id: x, weight: k, order: i })));
}
/** The tags dialog: its list replaces the tags it knew about. A tag added
 *  elsewhere while it was open stays; removed ones are tombstoned; one deleted
 *  elsewhere is not brought back. Returns how many of those were skipped. */
export function saveTags(edited, removedIds) {
  const st = S(), known = new Set([...edited.map(t => t.id), ...removedIds]);
  const live = edited.filter(t => !st.tomb[String(t.id)]);
  st.tags = [...live.map(t => touch({ ...t })), ...st.tags.filter(t => !known.has(t.id))];
  removedIds.forEach(tombstone);
  save();
  return edited.length - live.length;
}
/** A session's focus rating, given from a toast that can outlive a state replace. */
export function rateSession(actId, start, eff) {
  const a = S().activities.find(x => x.id === actId), s = a && (a.sessions || []).find(x => x.start === start);
  if (!s) return false;
  s.eff = eff; touch(a); invalidate(); save();
  return true;
}
export const PACE_MAX = 1.5, PACE_MIN = 0.25;
/** A multiplier at one decimal, rounded half up, once: what is shown is exactly what is paid. */
export const round1 = m => Math.round(m * 10 + 1e-9) / 10;
export const fmtMult = m => round1(m).toFixed(1) + '\u00d7';
export function paceMult(c, ms = cardMs(c.id)) {
  const est = Number(c.est) || 0;
  if (!est || ms < 60000) return 1;
  const r = ms / (est * 60000);
  return round1(r <= 1 ? Math.min(PACE_MAX, 2 - r) : Math.max(PACE_MIN, 1 - (r - 1) / 2));
}
/** Tasks completed on a date in task XP units: each counts its pace, fixed when it was finished. */
export const taskUnitsOn = date => (S().cards.done || []).reduce((n, c) => n + (c.doneAt === date ? (c.pace ?? 1) : 0), 0)
  + ((S().days[date] || {}).tasksArchived || 0) + ((S().days[date] || {}).tasksPace || 0);

/** Empty the Done column. `before` limits it to tasks finished before that
 *  date; the day each one was finished keeps the credit. */
export function clearDone(before = null) {
  const st = S();
  let n = 0;
  st.cards.done = (st.cards.done || []).filter(c => {
    if (before && (c.doneAt || '') >= before) return true;
    const d = c.doneAt || today(), day = st.days[d] || (st.days[d] = {});
    day.tasksArchived = (day.tasksArchived || 0) + 1;
    if (c.pace != null && c.pace !== 1) day.tasksPace = Math.round(((day.tasksPace || 0) + c.pace - 1) * 100) / 100;   // its pace goes with it
    tombstone(c.id); n++;
    return false;
  });
  if (n) { invalidate(); save(); }
  return n;
}

/* ── main goals for the day: free text, fresh every morning ── */
export const dayGoals = date => ((S().days[date] || {}).goals || []);
/** XP for writing your goals out today. Capped, so the reward is for the
 *  habit of rewriting them, not for making the list longer. */
export function goalXP(date) {
  const x = S().settings.xp;
  return Math.min(dayGoals(date).filter(g => g && g.t).length, x.goalCap) * x.goal;
}
/** The most recent earlier day that had goals: shown faintly as a prompt. */
export function prevDayGoals(date) {
  for (let i = 1; i <= 21; i++) {
    const g = dayGoals(addDays(date, -i)).filter(x => x && x.t);
    if (g.length) return g;
  }
  return [];
}
/** Take a goal out of the day's list; the ones after it move up. */
export function removeDayGoal(date, i) {
  const st = S(), day = st.days[date] || (st.days[date] = {});
  const list = (day.goals || []).slice();
  if (i < list.length) list.splice(i, 1);
  while (list.length && !list[list.length - 1].t) list.pop();
  day.goals = list;
  save();
}
export function setDayGoal(date, i, patch) {
  const st = S(), day = st.days[date] || (st.days[date] = {});
  const list = (day.goals || []).slice();
  while (list.length <= i) list.push({ t: '', done: false });
  list[i] = { ...list[i], ...patch };
  if (!list[i].t) list[i].done = false;
  while (list.length && !list[list.length - 1].t) list.pop();
  day.goals = list;
  save();
}

/* ══════════════════════ REST DAYS ══════════════════════ */

export const isRest = date => !!(S().days[date] && S().days[date].rest);

/** Rest days used in the 7 days ending on `date`, against the allowance. */
export function restBudget(date = today()) {
  let used = 0;
  for (let i = 0; i < 7; i++) if (isRest(addDays(date, -i))) used++;
  const allowed = S().settings.restPerWeek;
  return { used, allowed, left: Math.max(0, allowed - used) };
}
/** Mark or unmark a rest day. A rest day is scored as nothing at all:
 *  no win, no loss, no reputation change, and habit streaks freeze. */
export function setRest(date, on) {
  const st = S();
  const day = st.days[date] || (st.days[date] = {});
  day.rest = !!on;                   // an explicit false, so a merge cannot resurrect it
  if (date < today()) {
    st.habits.forEach(h => {
      if (!isHabitDueOn(h, date)) return;
      if (on && h.history[date] !== 'done') { h.history[date] = 'rest'; touch(h); }
      if (!on && h.history[date] === 'rest' && !(h.frozen && h.frozen[date])) { h.history[date] = 'missed'; touch(h); }
    });
    delete st.game.days[date];      // re-settled below under the new rule
  }
  invalidate(); save();
  settlePending();
}

/* ══════════════════════ HABITS ══════════════════════ */

export function isHabitDueOn(h, date) {
  if (date < (h.startDate || date)) return false;
  const sch = h.schedule || { type: 'daily' };
  if (sch.type === 'interval') return daysBetween(h.startDate || date, date) % Math.max(1, sch.every || 1) === 0;
  if (sch.type === 'weekdays') return (sch.days || []).includes(parseYmd(date).getDay());
  return true;
}
/** Due on a date, leaving out a habit frozen that day: a frozen habit is asked nothing. */
export const habitsDue = date => S().habits.filter(h => isHabitDueOn(h, date) && h.history[date] !== 'rest');
/** The Before bed habits still to do on a date, in list order. */
export const bedRoutine = date => habitsDue(date).filter(h => groupOf(h) === 'bed' && h.history[date] !== 'done').map(h => h.name);
/** Frozen for a day with a reason (ill, an emergency): no miss, the streak holds. */
export const frozenReason = (h, date = today()) => (h.history[date] === 'rest' && h.frozen && h.frozen[date]) || '';
export function freezeHabit(id, reason, date = today()) {
  const h = S().habits.find(x => x.id === id);
  if (!h || h.history[date] === 'done') return false;
  h.history[date] = 'rest';
  h.frozen = { ...(h.frozen || {}), [date]: String(reason).trim().slice(0, 200) };
  touch(h); invalidate(); save();
  return true;
}
export function unfreezeHabit(id, date = today()) {
  const h = S().habits.find(x => x.id === id);
  if (!h || h.history[date] !== 'rest') return false;
  if (date === today()) delete h.history[date];
  else h.history[date] = isRest(date) ? 'rest' : 'missed';
  if (h.frozen) delete h.frozen[date];
  touch(h); invalidate(); save();
  return true;
}
export const habitsDoneOn = date => S().habits.filter(h => h.history[date] === 'done').length;

export function streakBonus(streak) {
  if (streak >= 66) return 2;
  if (streak >= 30) return 1.75;
  if (streak >= 21) return 1.5;
  if (streak >= 14) return 1.25;
  if (streak >= 7) return 1.1;
  return 1;
}
export function levelInfo(xp) {
  const lv = [...HABIT_LEVELS].reverse().find(l => xp >= l.min) || HABIT_LEVELS[0];
  const next = HABIT_LEVELS.find(l => l.level === lv.level + 1) || null;
  return { lv, next, pct: next ? clamp(Math.round((xp - lv.min) / (next.min - lv.min) * 100), 0, 100) : 100 };
}

/** Fold a habit's history into XP, streak and level. 'rest' entries are
 *  skipped entirely, which is what freezes a streak across a rest day. */
export function habitStats(h) {
  return memo('hab:' + h.id, () => {
    const diff = HABIT_DIFF[h.difficulty] || HABIT_DIFF.easy;
    let xp = 0, streak = 0, longest = 0, done = 0, missed = 0, frozen = false;
    Object.keys(h.history || {}).sort().forEach(d => {
      const v = h.history[d];
      if (v === 'done') { streak++; longest = Math.max(longest, streak); xp += Math.round(diff.gain * streakBonus(streak)); done++; frozen = false; }
      else if (v === 'missed') { streak = 0; xp = Math.max(0, xp - diff.loss); missed++; frozen = false; }
      else if (v === 'rest') frozen = true;
    });
    const t = today();
    const doneToday = h.history[t] === 'done';
    const nextGain = Math.round(diff.gain * streakBonus(streak + 1));
    const milestone = STREAK_MILESTONES.find(m => m > streak) || null;
    return { xp, streak, longest, done, missed, doneToday, nextGain, milestone, bonus: streakBonus(streak),
             frozen: frozen || (isRest(t) && !doneToday), rate: done + missed ? Math.round(done / (done + missed) * 100) : null, ...levelInfo(xp) };
  });
}

/** Check or uncheck a habit for a date. Returns the XP swing for the UI. */
export function toggleHabit(id, date = today()) {
  const h = S().habits.find(x => x.id === id);
  if (!h) return 0;
  const before = habitStats(h).xp;
  if (h.history[date] === 'done') {
    // a habit done on a day it was not due was a bonus: undoing it leaves no miss
    if (date === today() || !isHabitDueOn(h, date)) delete h.history[date];
    else h.history[date] = isRest(date) ? 'rest' : 'missed';
  } else h.history[date] = 'done';
  touch(h); invalidate(); save();
  return habitStats(h).xp - before;
}

/** Fill in every due day that passed without a check-off. */
export function processHabitMisses() {   // "today" is the working day, which can run past midnight
  const st = S(), t = today();
  let d = st.lastActiveDay || t, changed = false, guard = 0;
  while (d < t && guard++ < 800) {
    st.habits.forEach(h => {
      if (!isHabitDueOn(h, d) || h.history[d]) return;
      h.history[d] = isRest(d) ? 'rest' : 'missed';
      changed = true;
    });
    d = addDays(d, 1);
  }
  if (st.lastActiveDay !== t) { st.lastActiveDay = t; changed = true; }
  if (changed) { invalidate(); saveQuiet(); }
}

/* ── consistency rewards ── */

/** Count back consecutive days satisfying `ok`, skipping rest days and days
 *  where `applies` is false (nothing was asked of that day). */
function chainBack(from, ok, applies, floor) {
  let n = 0, d = from, guard = 0;
  while (d >= floor && guard++ < 800) {
    if (isRest(d) || !applies(d)) { d = addDays(d, -1); continue; }
    if (!ok(d)) break;
    n++; d = addDays(d, -1);
  }
  return n;
}
const habitFloor = () => S().habits.reduce((m, h) => (h.startDate && h.startDate < m ? h.startDate : m), today());

/** Every habit that was due got done. */
export function isSweep(date) {
  const due = habitsDue(date);
  return due.length > 0 && due.every(h => h.history[date] === 'done');
}
/** Consecutive clean sweeps ending on `date`. */
export const sweepChain = date => memo('sweep:' + date, () =>
  chainBack(date, isSweep, d => habitsDue(d).length > 0, habitFloor()));
/** The chain as it stands right now: today's if earned, else yesterday's (still alive). */
export function sweepStatus() {
  const t = today();
  const done = isSweep(t);
  const chain = done ? sweepChain(t) : sweepChain(addDays(t, -1));
  const x = S().settings.xp;
  const bonusFor = n => (n > 0 ? Math.min(x.sweepCap, x.sweep + x.sweepStep * (n - 1)) : 0);
  return { done, chain, bonus: bonusFor(done ? chain : chain + 1), earned: done };
}
export function sweepBonus(date) {
  if (!isSweep(date)) return 0;
  const x = S().settings.xp;
  return Math.min(x.sweepCap, x.sweep + x.sweepStep * (sweepChain(date) - 1));
}

/** The four things worth writing down each day. Paid for being logged,
 *  never for the value entered: the reward is for evidence, not a high
 *  self-rating. */
/** Anything written for the day review counts: what went right, wrong, the fix, or three good things. */
export const hasJournal = e => !!(e && [e.w, e.l, e.f, e.g].some(v => String(v || '').trim()));

export function goalUnits(g) {
  let tot = 0, done = 0;
  (g.milestones || []).forEach(m => {
    const ts = m.tasks || [];
    if (ts.length) ts.forEach(t => { tot++; if (t.done) done++; });
    else { tot++; if (m.done) done++; }
  });
  return { tot, done, pct: tot ? Math.round(done / tot * 100) : 0 };
}

export function logbook(date) {
  const st = S(), day = st.days[date] || {}, j = st.journal[date] || {};
  // only deep work is rated for focus; a meal or admin has no focus score to give
  const real = sessionsOn(date, false).filter(({ a, s }) => s.dur >= COMBO.minMs && isDeep(a));
  const items = {
    sleep: !!(day.sleep && day.sleep.hrs > 0),
    rated: real.length > 0 && real.every(({ s }) => s.eff != null),
    efficacy: day.efficacy != null,
    journal: hasJournal(j)
  };
  const count = Object.values(items).filter(Boolean).length;
  return { ...items, count, complete: count === 4, unrated: real.filter(({ s }) => s.eff == null).length };
}
export const logChain = date => memo('log:' + date, () =>
  chainBack(date, d => logbook(d).complete, () => true, S().profile.createdAt || today()));
export function logStatus() {
  const t = today(), lb = logbook(t);
  return { ...lb, chain: lb.complete ? logChain(t) : logChain(addDays(t, -1)) };
}

/* ══════════════════════ SCORING ══════════════════════ */

export const socialMinsOn = date => (S().journal[date] || {}).sm || 0;
export function socialPenalty(date) {
  const x = S().settings.xp;
  return Math.round(Math.max(0, socialMinsOn(date) - x.socialFreeMins) * x.socialPerMin);
}

/** A day's XP with its parts, so the dashboard can explain the number. */
export function dayScore(date) {
  const live = date === today();
  const key = 'score:' + date + (live ? ':' + Math.floor(Date.now() / 1000) : '');
  return memo(key, () => {
    const x = S().settings.xp;
    const walk = comboWalk(date);
    let focus = 0;
    walk.list.forEach(it => { focus += (it.s.dur / 3600000) * TIERS[tierOf(it.a)].mult * it.mult * blockRate(it.a, it.s) * x.perHour; });
    const habits = habitsDoneOn(date) * x.habit;
    const tasks = Math.round(taskUnitsOn(date) * x.task);
    const eff = (efficiencyOn(date) || 0) * x.efficiency;
    const sweep = sweepBonus(date);
    const log = logbook(date).count * x.log;
    const goals = goalXP(date);
    const penalty = socialPenalty(date);
    const total = Math.max(0, Math.round(habits + focus + tasks + eff + sweep + log + goals - penalty));
    return { total, habits, focus: Math.round(focus), tasks, eff: Math.round(eff), sweep, log, goals, penalty, combo: walk };
  });
}
export const dayXP = date => dayScore(date).total;

/** What a full day at target would pay. Used for scale, never as a bar. */
export function maxXP(date) {
  const st = S(), x = st.settings.xp, due = habitsDue(date).length;
  return Math.round(due * x.habit + st.settings.targets.hours * x.perHour + st.settings.targets.tasks * x.task +
    x.efficiency + (due ? x.sweep : 0) + 4 * x.log + x.goal * Math.min(3, x.goalCap));
}

/* ══════════════════════ THE SHADOW ══════════════════════
   He is rebuilt every morning from what you actually did:

     recent form = 60% of your 7-day average + 40% of your last day
     his bar     = recent form × (1 + edge)

   so he is always a step ahead of how you have been performing, and a
   strong week raises him the next day. Three guard rails keep him fair:

     • never above your best day of the last 30: you have already done it
     • never falls more than 8% in one day: a slump is not rewarded at once
     • never below a quarter of a full target day

   Rest days are invisible to him. Until three days are on record he runs
   at 60% of a full target day. */
export function shadowInfo(date = today()) {
  return memo('shadow:' + date, () => {
    const g = S().game, edge = S().settings.shadow.edge;
    const full = maxXP(date);
    const floor = Math.round(full * 0.25);
    const cut = addDays(date, -30);
    const hist = Object.keys(g.days).filter(d => d < date && d >= cut && g.days[d].v !== 'R').sort();
    if (hist.length < 3) return { xp: Math.round(full * 0.6), calibrating: true, need: 3 - hist.length, floor };
    const xs = hist.map(d => g.days[d].x || 0);
    const last = xs[xs.length - 1], avg7 = avg(xs.slice(-7)), best = Math.max(...xs);
    const prev = g.days[hist[hist.length - 1]].s || 0;
    const raw = (0.6 * avg7 + 0.4 * last) * (1 + edge / 100);
    const cap = Math.max(best, floor);
    const held = prev * 0.92 > raw;
    const xp = Math.round(Math.min(cap, Math.max(raw, prev * 0.92, floor)));
    return { xp, calibrating: false, last, avg7: Math.round(avg7), best, edge, prev, floor,
             capped: Math.max(raw, prev * 0.92) > cap, held, delta: prev ? xp - prev : 0 };
  });
}
export const shadowXP = date => shadowInfo(date).xp;
export function shadowBasis(date = today()) {
  const i = shadowInfo(date);
  if (i.calibrating) return `Still learning your pace. ${i.need} more day${i.need === 1 ? '' : 's'} to go.`;
  return `Based on your 7-day average of ${i.avg7} XP and your last day of ${i.last} XP.`;
}
/** He works the whole window evenly, so his pace is knowable at any minute. */
export function shadowPaceNow() {
  const w = winMinutes();
  return Math.round(shadowXP(today()) * clamp((nowMinutes() - w.start) / w.total, 0, 1));
}

/* ══════════════════════ MISSION / EXECUTION / REPUTATION ══════════════════════ */

export const missionFor = d => S().game.missions[d] || null;
export function hasMission(d) {
  const m = missionFor(d);
  return !!(m && ((m.c && m.c.t) || (m.p || []).some(x => x.t) || (m.f && m.f.t)));
}
/** Weighted completion of the declared mission. Tiers left blank hand their
 *  weight to the ones that were declared, so a critical-only day can reach 100%. */
export function execScoreFor(d) {
  const m = missionFor(d);
  if (!m) return null;
  const parts = [];
  if (m.c && m.c.t) parts.push({ w: OBJ_WEIGHT.critical, done: m.c.done ? 1 : 0 });
  const ps = (m.p || []).filter(x => x.t);
  if (ps.length) parts.push({ w: OBJ_WEIGHT.primary, done: ps.filter(x => x.done).length / ps.length });
  if (m.f && m.f.t) parts.push({ w: OBJ_WEIGHT.fallback, done: m.f.done ? 1 : 0 });
  if (!parts.length) return null;
  const total = parts.reduce((s, p) => s + p.w, 0);
  return Math.round(parts.reduce((s, p) => s + p.w * p.done, 0) / total * 100);
}
/** Asymmetric on purpose: earned slowly, lost quickly. Declaring nothing
 *  is its own kind of failure and costs more than a weak day. */
export function repDelta(exec) {
  if (exec === null || exec === undefined) return -2;
  if (exec >= 80) return 3;
  if (exec >= 60) return 1.5;
  if (exec >= 40) return 0.5;
  if (exec >= 20) return -1;
  return -3;
}

/* ── settlement: freeze the verdict for each day that has ended ── */
function settleDay(date) {
  const g = S().game;
  if (g.days[date] || date >= today() || date < g.start) return null;
  const score = dayScore(date), camp = campCovers(date) ? g.campaign : null;
  const base = { x: score.total, h: Math.round(focusMsOn(date) / 36000) / 100, tt: ttfbFor(date), cb: Math.max(g.combo[date] || 0, score.combo.longest) };
  if (camp && camp.fmUsed && camp.fmUsed[date]) return (g.days[date] = { ...base, v: 'R', s: 0, ex: null, rd: 0, cr: { b: [], c: 0, fm: 1 } });
  if (isRest(date)) return (g.days[date] = { ...base, v: 'R', s: 0, ex: null, rd: 0, ...(camp ? { cr: { b: [], c: 0 } } : {}) });
  const s = shadowXP(date);
  const missions = S().settings.modules.mission;
  const ex = missions ? execScoreFor(date) : null;
  const row = { ...base, v: score.total >= s ? 'W' : 'L', s, ex: missions ? (ex ?? 0) : null, nd: missions && ex === null ? 1 : 0, rd: missions ? repDelta(ex) : 0 };
  if (camp) {
    const b = CC.judgeDay(campaignRules(date), campaignFacts(date, true)).b, c = CC.slipCost(b);
    row.cr = { b, c };
    // a full slip is a loss on the scoreboard whatever the XP; level XP keeps reading the natural verdict (xv)
    if (c === 1) { if (S().settings.modules.shadow && row.v !== 'L') { row.xv = row.v; row.v = 'L'; } row.rd -= 2; }
    else if (c === 0.5) row.rd -= 1;
    else row.rd += 1;
  }
  return (g.days[date] = row);
}
/** Settle every day from the scoreboard start to yesterday, in order.
 *  A day the app was never opened is still a day that happened. */
export function settlePending() {
  const g = S().game, t = today(), out = [];
  const before = scoreboard().rep;
  let d = g.start, guard = 0;
  while (d < t && guard++ < 1200) {
    if (!g.days[d]) { invalidate(); const r = settleDay(d); if (r) out.push({ date: d, ...r }); }
    d = addDays(d, 1);
  }
  if (out.length) { invalidate(); saveQuiet(); }
  return { settled: out, repBefore: before, repAfter: scoreboard().rep };
}

/** Everything folded from the settled days. Reputation is lifetime; the
 *  win-loss record and streak are scoped to the current scoreboard start. */
export function scoreboard() {
  return memo('board', () => {
    const g = S().game;
    let rep = 0, peak = 0, w = 0, l = 0, r = 0, streak = 0;
    Object.keys(g.days).sort().forEach(d => {
      const day = g.days[d];
      rep = Math.max(0, rep + (day.rd || 0)); peak = Math.max(peak, rep);
      if (d < g.start) return;
      if (day.v === 'W') { w++; streak++; } else if (day.v === 'L') { l++; streak = 0; } else r++;
    });
    return { rep, peak, w, l, r, streak };
  });
}
/** One calendar month of verdicts. The record you play for starts again on
 *  the 1st, so a bad stretch is never more than a few weeks from a clean
 *  slate, and "win the month" is always a number of days you can count.
 *
 *  Each day is W, L, R (rest), T (today, still open), '' (still to come)
 *  or '-' (before the scoreboard started). */
export function monthBoard(month = today().slice(0, 7)) {
  return memo('month:' + month + ':' + today(), () => {
    const g = S().game, t = today(), [y, mo] = month.split('-').map(Number);
    const daysIn = new Date(y, mo, 0).getDate(), days = [];
    let w = 0, l = 0, r = 0, open = 0;
    for (let d = 1; d <= daysIn; d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`, s = g.days[date];
      let v = '-';
      if (s) v = s.v;
      else if (date > t) v = '';
      else if (isRest(date)) v = 'R';
      else if (date === t) v = 'T';
      if (v === 'W') w++; else if (v === 'L') l++; else if (v === 'R') r++; else if (v === 'T' || v === '') open++;
      days.push({ date, v });
    }
    // more wins than losses once every open day is played
    const need = Math.floor((w + l + open) / 2) + 1 - w;
    return { month, days, w, l, r, open, need: Math.max(0, need), secured: need <= 0 && w > 0, outOfReach: need > open,
             over: open === 0, result: w > l ? 'won' : w < l ? 'lost' : 'level' };
  });
}

/** When the morning brief and the night debrief happen, in minutes of the
 *  day. Left unset they follow the window: the brief as it opens, the
 *  debrief half an hour before it closes. */
export const briefMin = () => { const v = S().settings.notify.briefAt; return v ? clockToDayMin(v) : winMinutes().start; };
export const debriefMin = () => { const v = S().settings.notify.debriefAt; return v ? clockToDayMin(v) : Math.max(0, winMinutes().end - 30); };

/** The working hours changed and "today" moved back onto a day that had
 *  already been closed (switching to late hours after midnight). Open it
 *  again: drop its verdict and the misses that were written at midnight. */
export function reopenDay(date) {
  const st = S();
  delete st.game.days[date];
  st.habits.forEach(h => { if (h.history[date] === 'missed') { delete h.history[date]; touch(h); } });
  st.lastActiveDay = date;
  invalidate(); save();
}

export function rankFor(rep) {
  const ranks = [...S().settings.ranks].sort((a, b) => a.at - b.at);
  let cur = ranks[0], next = null;
  ranks.forEach((rk, i) => { if (rep >= rk.at) { cur = rk; next = ranks[i + 1] || null; } });
  return { cur, next, pct: next ? clamp(Math.round((rep - cur.at) / (next.at - cur.at) * 100), 0, 100) : 100 };
}

const scoredDays = (n) => {
  const g = S().game;
  return Object.keys(g.days).filter(d => d >= g.start && g.days[d].v !== 'R' && g.days[d].ex != null).sort().slice(-n);
};
/** Trajectory over the last five scored days. One bad day inside a good
 *  run leaves the state intact: that is the point of using it over a streak. */
export function momentum() {
  const g = S().game, days = scoredDays(5);
  if (days.length < 3) return { key: 'establishing', label: 'Establishing', tone: 'mute', sub: `Needs ${3 - days.length} more day${3 - days.length === 1 ? '' : 's'}` };
  const vals = days.map(d => g.days[d].ex);
  const a = avg(vals), sub = `${Math.round(a)}% average over ${vals.length} days`;
  if (a >= 75 && Math.min(...vals) >= 40) return { key: 'peak', label: 'Peak', tone: 'good', sub };
  if (a >= 60) return { key: 'high', label: 'High', tone: 'good', sub };
  if (a >= 40) return { key: 'building', label: 'Building', tone: 'accent', sub };
  if (a >= 25) return { key: 'weakening', label: 'Weakening', tone: 'warn', sub };
  return { key: 'lost', label: 'Lost', tone: 'bad', sub };
}
export function exec7() {
  const g = S().game, days = scoredDays(7);
  return days.length ? Math.round(avg(days.map(d => g.days[d].ex))) : null;
}

/* ── records ── */
export const RECORD_DEFS = {
  xp:    { label: 'Highest day XP',     lower: false, unit: 'xp' },
  hours: { label: 'Most focused hours', lower: false, unit: 'h' },
  combo: { label: 'Longest combo',      lower: false, unit: 'blocks' },
  exec:  { label: 'Best execution',     lower: false, unit: '%' },
  ttfb:  { label: 'Fastest start',      lower: true,  unit: 'min' },
  rep:   { label: 'Peak reputation',    lower: false, unit: '' }
};
const DAY_FIELD = { xp: 'x', hours: 'h', combo: 'cb', exec: 'ex', ttfb: 'tt' };
/** Best settled value per record, before today. */
export function records() {
  return memo('records', () => {
    const g = S().game, out = {};
    Object.keys(g.days).sort().forEach(d => {
      const day = g.days[d];
      Object.keys(DAY_FIELD).forEach(k => {
        const v = day[DAY_FIELD[k]];
        if (v === null || v === undefined || (k !== 'ttfb' && v <= 0)) return;
        const cur = out[k];
        if (!cur || (RECORD_DEFS[k].lower ? v < cur.v : v > cur.v)) out[k] = { v, d };
      });
    });
    const peak = scoreboard().peak;
    if (peak > 0) out.rep = { v: Math.round(peak * 10) / 10, d: null };
    return out;
  });
}
/** Today's live values against the standing records. Returns the records
 *  broken for the first time today: celebration is budgeted, so each is
 *  reported once. */
export function checkLiveRecords() {
  const g = S().game, t = today(), rec = records(), broken = [];
  const score = dayScore(t);
  if (score.combo.longest > (g.combo[t] || 0)) { g.combo[t] = score.combo.longest; saveQuiet(); }
  const live = { xp: score.total, hours: Math.round(focusMsOn(t) / 36000) / 100, combo: g.combo[t] || 0, ttfb: ttfbFor(t) };
  if (Object.keys(g.days).length < 3) return broken;
  Object.keys(live).forEach(k => {
    const v = live[k], cur = rec[k];
    if (v === null || !cur) return;
    const better = RECORD_DEFS[k].lower ? v < cur.v : v > cur.v;
    if (better && g.notif['rec:' + k] !== t) { g.notif['rec:' + k] = t; broken.push({ key: k, v, prev: cur.v, prevDate: cur.d }); }
  });
  if (broken.length) saveQuiet();
  return broken;
}
export function fmtRecord(key, v) {
  if (v === null || v === undefined) return '-';
  if (key === 'ttfb') return v >= 60 ? `${Math.floor(v / 60)}h ${v % 60}m` : `${v}m`;
  if (key === 'hours') return `${Number(v).toFixed(1)}h`;
  if (key === 'combo') return `${v} blocks`;
  if (key === 'exec') return `${v}%`;
  if (key === 'xp') return `${v} XP`;
  return String(Math.round(v));
}

export function logFriction() {
  const g = S().game, t = today();
  g.friction[t] = (g.friction[t] || 0) + 1;
  save();
  return g.friction[t];
}

/* ══════════════════════ CAMPAIGN ══════════════════════ */

/* ── campaign v2: a signed set of rules, judged each day (campcalc.js has the rules; the spec is campaign-mode-design.md) ── */
export const isV2 = () => { const c = S().game.campaign; return !!(c.on && c.rules); };
/** Is the red theme on? Legacy campaigns always; a signed one when its preset is Hard or War (Normal and Custom keep your own theme). */
export const campaignRed = () => { const c = S().game.campaign; return !!c.on && (!c.rules || !!c.red); };
export const campEnd = (c = S().game.campaign) => addDays(c.start, c.len - 1);
export const campCovers = date => { const c = S().game.campaign; return !!(c.on && c.rules && date >= c.start && date <= campEnd(c)); };
/** What the start flow may offer: the target hours the campaign was signed with, and which modules exist. */
export function campCtx() {
  const st = S(), c = st.game.campaign;
  return { hours: Math.max(1, Number((c.on && c.snap && c.snap.hours) || st.settings.targets.hours) || 6), mission: st.settings.modules.mission !== false,
           habits: st.habits.length > 0, sleep: !!(st.sleep && st.sleep.plan && st.sleep.plan.on) };
}
export const campaignRules = (date = today()) => (isV2() ? CC.rulesOn(S().game.campaign, date) : {});
/** The day's facts the rules read. Manual time counts for the floor, never for starting or the longest block; planned breaks never count against the break rules. */
export function campaignFacts(date, final = false, now = Date.now()) {
  const st = S(), c = st.game.campaign, w = winMinutes();
  const min = ts => minOfDay(ts, date), list = sessionsOn(date);
  const signedMin = date === c.start && c.pledge && dateOf(c.pledge.at) === date ? min(c.pledge.at) : null;
  const deep = list.filter(({ a, s }) => isDeep(a) && !s.manual);
  const esc = list.filter(({ a, s }) => isEscape(a) && !s.plan && !s.manual && (signedMin == null || min(s.start) >= signedMin));
  const first = (arr, f = () => true) => { const m = arr.filter(f).map(({ s }) => min(s.start)); return m.length ? Math.min(...m) : null; };
  const m = missionFor(date), due = habitsDue(date), j = st.journal[date];
  return {
    now: final ? Infinity : min(now), w0: w.start, wEnd: w.end, final, signedMin,
    firstDeep: first(deep), firstDeep15: first(deep, ({ s }) => s.dur >= HOLD_MS), firstEscape: first(esc),
    missionAt: hasMission(date) && m.at ? min(m.at) : null,
    focusMin: focusMsOn(date) / 60000, longestMin: Math.max(0, ...deep.map(({ s }) => s.dur / 60000)),
    escapeMin: esc.reduce((n, { s }) => n + s.dur / 60000, 0), folds: (st.game.foldDay || {})[date] || 0,
    debrief: !!(j && (hasJournal(j) || j.m || j.e)), exec: st.settings.modules.mission ? execScoreFor(date) : null,
    critDone: !!(m && m.c && m.c.t && m.c.done), crit: c.preset === 'war',
    habitsPct: due.length ? Math.round(due.filter(h => h.history[date] === 'done').length / due.length * 100) : null,
    social: socialMinsOn(date), ...bedFacts(date)
  };
}
/** The night before `date` (it is logged under the date he wakes): when he went to bed, and the goal in force that night. */
function bedFacts(date) {
  const st = S(), sl = (st.days[date] || {}).sleep, plan = st.sleep && st.sleep.plan;
  return { bedMin: sl && sl.start ? nightMin(sl.start) : null, bedGoal: sl && sl.goal != null ? sl.goal : plan && plan.on ? plan.step : null };
}
/** One rule's state now, with its number and its sentence. */
export function ruleStatus(id, date = today(), now = Date.now()) {
  const rules = campaignRules(date), n = rules[id], f = campaignFacts(date, false, now), c = S().game.campaign;
  const label = CC.dailyLabel(id, n, { w0: f.w0, h24: S().settings.clock24 !== false, crit: f.crit, goal: f.bedGoal });
  return { ...CC.ruleState(id, n, f), id, n, label };
}
export function campaignToday(now = Date.now()) {
  const c = S().game.campaign, t = today(), ids = CC.RULES.map(r => r.id).filter(id => id in campaignRules(t) && id !== 'lock');
  const rows = ids.map(id => ruleStatus(id, t, now));
  return { day: daysBetween(c.start, t) + 1, len: c.len, rows, held: rows.filter(r => r.state === 'held').length, total: rows.length,
           cost: CC.slipCost(rows.filter(r => r.state === 'broken').map(r => r.id)) };
}
export function campaignStanding() {
  const g = S().game, c = g.campaign, last = [campEnd(c), addDays(today(), -1)].sort()[0], rows = [];
  for (let d = c.start; d <= last; d = addDays(d, 1)) if (g.days[d] && g.days[d].cr) rows.push({ date: d, v: g.days[d].v, cr: g.days[d].cr });
  return CC.standing(rows, c.slips);
}
export const campaignDay = () => daysBetween(S().game.campaign.start, today()) + 1;
export function campaignStats() {
  const g = S().game, sb = scoreboard();
  const days = Object.keys(g.days).filter(d => d >= g.start);
  const ex = days.map(d => g.days[d].ex).filter(v => v != null);
  const hours = days.reduce((n, d) => n + (g.days[d].h || 0), 0) + focusMsOn(today()) / 3600000;
  return { days: days.length, execAvg: ex.length ? Math.round(avg(ex)) : 0, hours: Math.round(hours * 10) / 10, w: sb.w, l: sb.l };
}
/** Sign a campaign. Returns '' or the reason it was refused. The scoreboard restarts from its first day. */
export function startCampaign({ preset, rules, len, start, name, pledge }, now = Date.now()) {
  const st = S(), g = st.game, t = today(), P = CC.PRESETS[preset];
  if (g.campaign.on) return 'A campaign is already running.';
  if (!P) return 'Pick how hard this should be.';
  const bad = CC.validate(rules || {}, campCtx());
  if (bad) return bad;
  if (!(len >= 7 && len <= 120)) return 'A campaign runs for 7 to 120 days.';
  if (start !== t && start !== addDays(t, 1)) return 'A campaign starts today or tomorrow.';
  const w = winMinutes();
  if (start === t && minOfDay(now, t) >= w.start + w.total / 3) return 'Today has passed its first third, so the campaign starts tomorrow.';
  if (!pledge || !String(pledge.text || '').trim() || !String(pledge.ifThen || '').trim()) return 'Write your pledge and your if-then line first.';
  const x = st.settings;
  g.campaign = { ...g.campaign, on: true, name: String(name || '').trim().slice(0, 30) || `${P.label} campaign`, start, len, preset, rules: { ...rules },
    slips: CC.slipsFor(len, preset), fm: P.fm, restCap: P.restCap, red: P.red, fmUsed: {}, eased: [],
    pledge: { text: String(pledge.text).trim(), ifThen: String(pledge.ifThen).trim(), at: Date.now() },
    snap: { hours: x.targets.hours, tasks: x.targets.tasks, winStart: x.window.start, winEnd: x.window.end, restPerWeek: x.restPerWeek, lockSecs: x.lockSecs, breakCheck: x.breakCheck, shadow: x.modules.shadow, mission: x.modules.mission } };
  g.start = start <= t ? start : t;
  invalidate(); save();
  settlePending();
  return '';
}
export const LOCKED_PATHS = ['settings.targets.hours', 'settings.targets.tasks', 'settings.window.start', 'settings.window.end', 'settings.restPerWeek', 'settings.lockSecs', 'settings.breakCheck', 'settings.modules.shadow', 'settings.modules.mission'];
/** A setting a signed campaign holds still until it ends. */
export const lockedPath = path => isV2() && LOCKED_PATHS.includes(path);
const fmDay = date => !!(campCovers(date) && (S().game.campaign.fmUsed || {})[date]);
/** A campaign day that is being judged: a signed campaign, today inside it, not a rest day, not excused. */
export const campLive = () => { const t = today(); return isV2() && campCovers(t) && !isRest(t) && !fmDay(t); };

/** Rest days inside a campaign: never for a past day, declared before a third of the window has gone, and capped. '' = allowed. */
export function restBlock(date, on, now = Date.now()) {
  if (!campCovers(date)) return '';
  const c = S().game.campaign, t = today(), w = winMinutes();
  if (date < t) return 'A campaign day that has ended cannot change.';
  if (!on) return '';
  if (date === t) {
    const by = w.start + w.total / 3;
    if (minOfDay(now, t) >= by) return `In a campaign, rest days are declared before ${fmtMinOfDay(by, S().settings.clock24 !== false)}. Today counts.`;
  }
  const cap = Math.min(c.snap ? c.snap.restPerWeek : S().settings.restPerWeek, c.restCap);
  return restBudget(date).used >= cap ? 'You have no rest days left this week' : '';
}
export const fmLeft = () => (isV2() ? Math.max(0, (S().game.campaign.fm || 0) - Object.keys(S().game.campaign.fmUsed || {}).length) : 0);
/** Yesterday may be excused only until today's start deadline has passed. */
export function fmYesterdayOpen(now = Date.now()) {
  const t = today(), w = winMinutes();
  return minOfDay(now, t) <= w.start + (campaignRules(t).start || 60);
}
/** Excuse a day for a real emergency. It never costs a slip and never uses the weekly rest cap. Returns '' or the reason it was refused. */
export function declareForceMajeure(date, reason, now = Date.now()) {
  const g = S().game, c = g.campaign, t = today(), why = String(reason || '').trim();
  if (!isV2()) return 'No campaign is running.';
  if (date !== t && date !== addDays(t, -1)) return 'Force majeure covers today or yesterday.';
  if (date !== t && !fmYesterdayOpen(now)) return 'Yesterday can only be excused until your start deadline today.';
  if (!campCovers(date)) return 'That day is outside your campaign.';
  if (c.fmUsed[date]) return 'That day is already excused.';
  if (fmLeft() <= 0) return 'No force majeure left';
  if (why.length < 3) return 'Write what happened first.';
  c.fmUsed[date] = why.slice(0, 140);
  if (date !== t) delete g.days[date];
  invalidate(); save(); settlePending();
  return '';
}
/** Ask to change the rules. Harder takes effect now; easier, removing a rule, or ending early after the delay. */
export function requestChange(changes, end, now = Date.now()) {
  const c = S().game.campaign, t = today(), no = (err, harder = false) => ({ err, eff: null, harder });
  if (!isV2()) return no('No campaign is running.');
  const cur = campaignRules(t), next = { ...cur }, list = [];
  Object.keys(changes || {}).forEach(id => {
    const to = changes[id], r = CC.rule(id), was = cur[id];
    if (!r || to === was) return;
    if (to === false) { delete next[id]; list.push({ id, to, harder: false }); return; }
    next[id] = to;
    list.push({ id, to, harder: was === undefined || (typeof to === 'number' && r.dir * (to - was) > 0) });
  });
  if (!list.length && !end) return no('Change something first.');
  if (list.length) { const bad = CC.validate(next, campCtx()); if (bad) return no(bad); }
  const soon = CC.easeEffective({ today: t, now, signedAt: c.pledge.at, end: campEnd(c), past: campaignStanding().past });
  const out = [...list.map(x => ({ id: x.id, to: x.to, at: now, eff: x.harder ? t : soon })), ...(end ? [{ id: 'end', to: true, at: now, eff: soon }] : [])];
  out.forEach((e, i) => { e.at += i; c.eased.push(e); });
  invalidate(); save();
  return { err: '', eff: out.some(e => e.eff > t) ? soon : t, harder: !end && list.every(x => x.harder) };
}
export function canConclude() {
  const c = S().game.campaign;
  if (!c.on) return false;
  if (!c.rules) return campaignDay() > c.len;
  const e = CC.endEff(c);
  return today() > campEnd(c) || !!(e && e <= today());
}
/* ── campaign voice: the orb's lines. Spoken lines follow the rival's voice setting like every other line (Silent says nothing);
   timed cues (a deadline closing) fall back to the Direct register so a deadline is never missed in silence. ── */
/** voice(), but a Silent rival still gets the Direct line. For deadline cues and window titles. */
export function cueLine(kind, vars = {}) {
  const t = voice(kind, vars);
  if (t) return t;
  const pool = voicePreset('cold', kind);
  return pool.length ? pool[0].replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : '';
}
const full = s => { s = String(s || '').trim(); return /[.!?]$/.test(s) ? s : s + '.'; };
const BROKE = { start: 'The start window has closed', mission: 'The mission deadline has passed', food: 'You took a break before your first block', breaks: 'Your breaks went over the limit',
  folds: 'You folded past your limit', social: 'Social media went over the limit', long: 'No block reached the length you set', debrief: 'The debrief was not saved', habits: 'Your habits fell short', bed: 'You went to bed after the plan' };
const dailyIds = rules => CC.RULES.map(r => r.id).filter(id => id in rules && id !== 'lock');
/** Every variable the campaign lines use, worked out from the live state. `over` replaces any of them. */
export function campaignVars(over = {}) {
  const c = S().game.campaign, t = today(), st = campaignStanding(), rules = campaignRules(t), ids = dailyIds(rules), h24 = S().settings.clock24 !== false;
  const w0 = winMinutes().start, day = Math.max(1, daysBetween(c.start, t) + 1), left = Math.max(0, c.len - day + 1);
  const first = 'start' in rules ? `a block started by ${fmtMinOfDay(w0 + rules.start, h24)}` : 'mission' in rules ? `your mission declared by ${fmtMinOfDay(w0 + rules.mission, h24)}` : `${CC.spokenHours(rules.floor || 0)} of focus`;
  const Y = addDays(t, -1), yr = (S().game.days[Y] || {}).cr, yids = yr ? yr.b : [];
  const dailyOf = id => CC.dailyLabel(id, campaignRules(Y)[id], { w0, h24, crit: c.preset === 'war' });
  const rule = yids.length > 1 ? `${CC.numWord(yids.length)} rules` : yids[0] === 'floor' ? 'the focus floor' : yids[0] === 'exec' ? 'your mission' : yids[0] ? dailyOf(yids[0]).replace(/^./, x => x.toLowerCase()) : '';
  const cost = yr && yr.c === 1 ? 'a slip' : 'half a slip';
  const f = campaignFacts(t), fl = rules.floor || 0, folds = f.folds, limit = rules.folds;
  const broken = campaignToday().rows.filter(r => r.state === 'broken').map(r => r.id);
  const v = {
    day, len: c.len, n: CC.numWord(ids.length), first, ifthen: full(c.pledge && c.pledge.ifThen), pledge: full(c.pledge && c.pledge.text),
    fold: `${CC.numWord(folds)} fold${folds === 1 ? '' : 's'}`, limit: limit === 0 ? 'zero' : CC.numWord(limit ?? 0),
    broke: BROKE[broken[0]] || BROKE.start, tleft: CC.spokenMins(Math.max(0, winMinutes().end - nowMinutes())), need: CC.spokenMins(Math.max(0, fl - f.focusMin)),
    streak: st.run >= 2 ? `, ${CC.numWord(st.run)} days in a row` : '', rule, cost, left: CC.spokenNum(st.left), allowed: CC.spokenNum(c.slips),
    days: String(left), used: CC.spokenSlips(st.used), held: st.held, verdict: st.past ? 'That is a defeat, and the record shows the truth.' : 'That is a victory.', ...over
  };
  ['n', 'fold', 'tleft', 'cost', 'days'].forEach(k => { v[CC.cap(k)] = CC.cap(String(v[k])); });
  return v;
}
/** The record's own numbers for `campaign-end`. */
export function campaignEndVars(e) {
  const verdict = e.outcome === 'Victory' ? 'That is a victory.' : e.outcome === 'Defeat' ? 'That is a defeat, and the record shows the truth.' : `You stood down on day ${e.day}.`;
  return { held: e.held, len: e.len, verdict };
}
/** What the orb says about the campaign, in order: yesterday read back, today opened, the last days. */
export function campaignLines() {
  const c = S().game.campaign, t = today(), g = S().game;
  if (!campLive()) return [];
  const out = [], Y = addDays(t, -1), yr = campCovers(Y) && g.days[Y] && g.days[Y].v !== 'R' ? g.days[Y].cr : null;
  const top = (S().cards.today || [])[0], vars = campaignVars();
  if (yr) {
    const n = CC.numWord(dailyIds(CC.rulesOn(c, Y)).length);
    const text = yr.c === 0 ? say('campaign-held', { ...vars, n, N: CC.cap(n) }) : say('campaign-broken', vars);
    if (text) out.push({ text, card: null });
  }
  const open = say('campaign-open', vars);
  if (open) out.push({ text: open, card: top ? top.id : null });
  if (+vars.days <= 3) { const late = say('campaign-late', vars).replace(/\b(One|one) days\b/, '$1 day'); if (late) out.push({ text: late, card: null }); }
  return out;
}
/** A timed cue that is due now and not yet said (once a day; out of slips once a campaign). Marks it said. */
export function campaignCue(now = Date.now()) {
  const g = S().game, c = g.campaign, t = today();
  if (!campLive()) return null;
  const stamp = k => g.notif['cmp:' + k], mark = (k, v = t) => { g.notif['cmp:' + k] = v; saveQuiet(); };
  const rules = campaignRules(t), vars = () => campaignVars(), min = minOfDay(now, t), w = winMinutes();
  const say1 = (kind, v = vars()) => { const text = cueLine(kind, v); if (!text) return null; mark(kind, kind === 'campaign-out' ? c.no : t); return { kind, text, card: null }; };
  if (campaignStanding().past && stamp('campaign-out') !== c.no) { const r = say1('campaign-out'); if (r) return r; }
  const risky = id => id in rules && stamp(id === 'start' ? 'campaign-risk' : 'campaign-mrisk') !== t && (() => { const r = ruleStatus(id, t, now); return r.state === 'risk' && !r.skip; })();
  if (risky('start')) return say1('campaign-risk');
  if (risky('mission')) return say1('campaign-mrisk');
  if (stamp('campaign-half') !== t && campaignToday(now).cost === 0.5) return say1('campaign-half');
  if ('floor' in rules && stamp('campaign-evening') !== t && min >= w.end - 90 && min < w.end && focusMsOn(t) / 60000 < rules.floor) return say1('campaign-evening');
  return null;
}
/** Archive the campaign and return to the owner's own theme. Returns the outcome. */
export function concludeCampaign() {
  const g = S().game, c = g.campaign, s = campaignStats();
  if (!c.rules) {
    const verdict = s.w > s.l && s.execAvg >= 50 ? 'Victory' : 'Defeat';
    g.campaigns.push({ n: c.no, name: c.name, start: c.start, end: today(), w: s.w, l: s.l, execAvg: s.execAvg, hours: s.hours, verdict });
    g.campaign.on = false; g.campaign.no++;
    g.start = today();
    invalidate(); save();
    return verdict;
  }
  const st = campaignStanding(), last = [campEnd(c), addDays(today(), -1)].sort()[0], byRule = {};
  let w = 0, l = 0, hours = 0; const ex = [];
  for (let d = c.start; d <= last; d = addDays(d, 1)) {
    const row = g.days[d];
    if (!row || !row.cr) continue;
    hours += row.h || 0;
    if (row.ex != null) ex.push(row.ex);
    if (row.v === 'W') w++; else if (row.v === 'L') l++;
    if (row.v === 'R') continue;
    Object.keys(CC.rulesOn(c, d)).forEach(id => { if (id === 'lock') return; const r = byRule[id] || (byRule[id] = { held: 0, n: 0 }); r.n++; if (!row.cr.b.includes(id)) r.held++; });
  }
  const outcome = st.past ? 'Defeat' : today() <= campEnd(c) ? 'Stood down' : 'Victory';
  g.campaigns.push({ n: c.no, name: c.name, start: c.start, end: today(), w, l, execAvg: ex.length ? Math.round(avg(ex)) : 0, hours: Math.round(hours * 10) / 10,
    verdict: outcome === 'Victory' ? 'Victory' : 'Defeat', len: c.len, preset: c.preset, rules: { ...c.rules }, slips: { allowed: c.slips, used: st.used },
    held: st.held, half: st.half, broken: st.broken, rest: st.rest, fm: st.fm, best: st.best, byRule, pledge: { ...c.pledge }, outcome,
    eased: (c.eased || []).map(e => ({ ...e })), fmUsed: { ...c.fmUsed }, day: Math.min(c.len, Math.max(1, campaignDay())) });
  g.campaign = { on: false, name: c.name, start: today(), len: c.len, no: c.no + 1 };
  g.start = today();
  invalidate(); save();
  return outcome;
}

/** Identity as cumulative evidence rather than affirmation. */
export function serviceRecord() {
  return memo('service', () => {
    const st = S(), g = st.game;
    let hours = 0, blocks = 0;
    st.activities.forEach(a => { if (isDeep(a)) (a.sessions || []).forEach(s => { hours += s.dur / 3600000; blocks++; }); });
    const stats = st.habits.map(habitStats);
    const ex = Object.values(g.days).map(d => d.ex).filter(v => v != null);
    const tt = Object.values(g.days).map(d => d.tt).filter(v => v != null);
    return {
      hours: Math.round(hours), blocks,
      habitDays: stats.reduce((n, s) => n + s.done, 0),
      mastered: stats.filter(s => s.lv.level >= 5).length,
      execAvg: ex.length ? Math.round(avg(ex)) : null,
      ttfbAvg: tt.length ? Math.round(avg(tt)) : null,
      daysScored: Object.values(g.days).filter(d => d.v !== 'R').length,
      campaigns: g.campaigns.length
    };
  });
}

/* ══════════════════════ SUBSCRIPTIONS ══════════════════════
   The due date is never stored, only an anchor date and a cycle. A stored
   "next due" goes stale the moment a payment passes with the app closed;
   deriving it means every device is right without anything having to run. */
export const SUB_CYCLES = { weekly: ['Weekly', 52], monthly: ['Monthly', 12], quarterly: ['Quarterly', 4], yearly: ['Yearly', 1], custom: ['Every N days', null] };

/** `n` months after `from`, on `day`, clamped into short months. Always
 *  measured from the original anchor: stepping month by month makes the
 *  clamp sticky (31 Jan, 28 Feb, 28 Mar, for ever). */
function addMonthsFrom(from, n, day) {
  const d = new Date(from.getFullYear(), from.getMonth() + n, 1);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  d.setHours(0, 0, 0, 0);
  return d;
}
/** Next occurrence on or after `from` (default: today, or the day after the last one marked paid). */
export function nextDueFor(sub, from) {
  let floor = new Date(from || Date.now()); floor.setHours(0, 0, 0, 0);
  if (!from && sub.paidThrough) { const p = parseYmd(addDays(sub.paidThrough, 1)); if (p > floor) floor = p; }
  const anchor = parseYmd(sub.anchor);
  if (isNaN(anchor)) return null;
  if (anchor >= floor) return anchor;
  let guard = 0;
  if (sub.cycle === 'weekly' || sub.cycle === 'custom') {
    const step = sub.cycle === 'weekly' ? 7 : Math.max(1, sub.every || 30);
    let d = anchor;
    while (d < floor && guard++ < 6000) { d = new Date(d); d.setDate(d.getDate() + step); d.setHours(0, 0, 0, 0); }   // whole days: safe across clock changes
    return d;
  }
  const stepM = sub.cycle === 'quarterly' ? 3 : sub.cycle === 'yearly' ? 12 : 1, day = anchor.getDate();
  let n = 0, d;
  do { n += stepM; d = addMonthsFrom(anchor, n, day); } while (d < floor && guard++ < 3000);
  return d;
}
/** Every cycle normalised to a monthly figure, so totals mean something. */
export function monthlyCost(sub) {
  const amt = Number(sub.amount) || 0;
  return sub.cycle === 'custom' ? amt * (365 / Math.max(1, sub.every || 30)) / 12 : amt * (SUB_CYCLES[sub.cycle] || SUB_CYCLES.monthly)[1] / 12;
}

/* ══════════════════════ VOICE ══════════════════════
   Two registers plus silence. "Cold" speaks in telemetry. "Ruthless" is
   contempt, kept from v4 for those who asked for it. Plain arrays: edit
   freely. */
const VOICE = {
  cold: {
    idle: ['Nothing is running right now. Pick one task and start.', "You've been idle for a while. One block gets you moving again.", 'Your day is still open. Start a timer.', "No timer is running. What's the next thing?", 'A short block now is better than a long one later.'],
    behind: ['{rival} is ahead of you. One focused block closes the gap.', "You're behind pace. Start the next block now.", "You're trailing, but the day isn't over."],
    ahead: ["You're ahead of {rival}. Keep going.", "You're in front. Don't ease off yet.", 'Good pace. Hold it.'],
    escape: ['Do 15 more minutes first, then take the break.', 'Is this a break or a way out? Give it 15 minutes first.', 'You can take it, but 15 minutes of work first would feel better.'],
    pb: ["That's a new record.", "That's your best yet. Now you know you can."],
    morning: ['Your day has started. Begin with the first block.', "Start with the critical task while you're fresh.", 'You know the first move. Make it.'],
    night: ["It's time to close the day. Write down what happened and set tomorrow's first task.", 'Wrap up the day and decide what tomorrow starts with.'],
    nomission: ["You haven't set a mission today. Decide what today is for.", 'There is no mission yet. Set one so the day has a target.'],
    habits: ['You still have {n} to check off today.', '{n} left today. Do them before the day ends.'],
    social: ['That time cost you some XP today.', "That's time you won't get back. Tomorrow, less."],
    rest: ['Enjoy the rest day. Nothing is scored today.']
  },
  harsh: {
    idle: ["Nothing running. Again. You are exactly the person you keep promising you're not.", "Still nothing. All that talk about what you're going to build, and you can't start one block.", "You've been 'about to start' for hours. That's your whole personality now.", "Look at the timer. Zero. That's not bad luck, that's you.", "Everyone you want to be ahead of is working right now. You're reading this.", "You're not tired. You're soft. There's a difference and you know which one applies.", 'Another day of being average. You said you were done with average.', 'You talk like someone with a plan and work like someone with an excuse.'],
    behind: ["I'm ahead of you and I'm not special. That's the humiliating part.", 'Losing to yourself. Not to talent, not to circumstance: to your own laziness.', "Every excuse you're assembling right now, I had too. I worked anyway.", "You're behind because you chose comfort. Say it plainly, it stings more that way.", "The scoreboard doesn't care about your potential. It never has."],
    ahead: ['Ahead. For once you look like who you claim to be.', 'Good. Now do it tomorrow, and the day after, before you start celebrating.', "One good day doesn't erase the record. Keep going.", "This is the baseline, not an achievement. Don't get comfortable."],
    escape: ["Hungry? You're not hungry. You're looking for a door.", 'Here it is. The exact moment you always fold. Same excuse, same hour, every time.', 'Tired after doing nothing. Do you hear yourself?', 'This is why nothing changes. Not luck. This. Right here.', 'Take the break. Add it to the list of things you quit early.'],
    pb: ['New record. So you CAN do it. Which makes every other day worse.', "Best day yet. Remember it: that's the standard you've been dodging.", 'Finally. Now stop acting like this is rare.'],
    morning: ['New day. Same you, unless you do something about it in the next ten minutes.', "The whole day gets decided in the first hour. Don't waste it deciding.", "Yesterday's excuses expired. Go."],
    night: ['Debrief. Be honest: lying to your own scoreboard is a new low.', 'Log what actually happened. Intentions are worthless here.'],
    nomission: ['No mission declared. Drifting, again.', "You committed to nothing today, so you'll achieve nothing. Simple maths.", 'No objective. No plan. Just vibes and excuses.'],
    social: ["Hours on your phone. That's the career you're actually building.", 'You scrolled instead of working, then wonder why nothing moves.', 'That time is gone. You traded it for nothing and you know it.'],
    habits: ['{n} still unchecked. Streaks die quietly.', '{n} left. You said these were non-negotiable.'],
    rest: ['Rest day. Earn the next one.']
  }
};
Object.assign(VOICE.cold, {
  "campaign-open": ["Day {day} of {len}. {N} rules today, and the first one is {first}. Shall we start now?"],
  "campaign-risk": ["Ten minutes left to start your first block. Food can wait until after it."],
  "campaign-mrisk": ["Ten minutes left to declare your mission. One line is enough."],
  "campaign-escape": ["You asked for a break before your first block. You wrote that when you feel hungry or tired you would {ifthen} Begin now."],
  "campaign-fold": ["You took the break anyway. That is {fold} today, and your limit is {limit}."],
  "campaign-half": ["{broke}, so today costs half a slip. The day is not lost. Your focus floor is still open, and that is the rule that matters most."],
  "campaign-evening": ["You have {tleft} left in the window and {need} still to log. It is possible. Start now."],
  "campaign-held": ["Yesterday held. All {n} rules{streak}."],
  "campaign-broken": ["Yesterday broke {rule}. That is {cost}, and you have {left} of {allowed} left. Same rules today. You wrote: {pledge}"],
  "campaign-late": ["{Days} days left. You have used {used}. You can still win this."],
  "campaign-out": ["You are out of slips. This will end as a defeat, but finish it and the record will show the truth."],
  "campaign-fm": ["Noted. Rest, and come back tomorrow."],
  "campaign-end": ["Campaign over. {held} days held out of {len}. {verdict}"]
});
Object.assign(VOICE.harsh, {
  "campaign-open": ["Day {day} of {len}. You signed {n} rules. The first is {first}. Stop reading and start."],
  "campaign-risk": ["Ten minutes. Then the first rule breaks, and you will know exactly why."],
  "campaign-mrisk": ["Ten minutes to say what today is for. If you cannot name it, you will not do it."],
  "campaign-escape": ["You wrote this yourself: when you feel hungry or tired you would {ifthen} So do it."],
  "campaign-fold": ["You folded. {Fold} today against a limit of {limit}. The record has it."],
  "campaign-half": ["{broke}. Half a slip, gone. Do not throw the other half after it."],
  "campaign-evening": ["{Tleft} left and {need} to go. Possible, if you stop negotiating. Start."],
  "campaign-held": ["Yesterday held{streak}. Do not get comfortable."],
  "campaign-broken": ["Yesterday broke {rule}. {Cost} gone, {left} of {allowed} left. You wrote: {pledge} Prove it."],
  "campaign-late": ["{Days} days left and {used} used. Finish it properly."],
  "campaign-out": ["Out of slips. It ends as a defeat. Finish anyway, or prove {rival} right."],
  "campaign-fm": ["Noted. Use it for what it is for."],
  "campaign-end": ["It is over. {held} of {len} days held. {verdict}"]
});
/** Every situation that speaks, in the order Settings lists them. */
export const VOICE_KINDS = [
  ['idle', 'Nothing is running', 'Sent now and then when no timer has run for a while inside your window; less often as your focus adds up.'],
  ['behind', 'You are behind pace', 'Sent when the rival passes you; also shown on Home while you trail.'],
  ['ahead', 'You are ahead of pace', 'Sent the first time each day you pull ahead; also shown on Home while you lead.'],
  ['nomission', 'No mission declared', 'Sent three hours into the window if nothing was declared.'],
  ['morning', 'Morning brief', 'Sent at your brief time, and shown at the top of the brief.'],
  ['night', 'Debrief reminder', 'Sent at your debrief time.'],
  ['habits', 'Habits still open', 'Sent at the reminder time. {n} becomes the number left.'],
  ['escape', 'A break is requested early', 'Shown in the break challenge when you start a break. When you hold off, a notification says when the 15 minutes are up.'],
  ['pb', 'A record is broken', 'Sent with the new-record notification, while the app is open somewhere.'],
  ['social', 'Social media time logged', 'Shown on screen after a debrief that costs XP.'],
  ['rest', 'Rest day', 'Shown on screen when you declare a rest day.'],
  ['campaign-open', 'A campaign day opens', 'Said when you open the app on a campaign day.'],
  ['campaign-risk', 'Ten minutes to the start rule', 'Said ten minutes before your first block is due.'],
  ['campaign-mrisk', 'Ten minutes to the mission rule', 'Said ten minutes before your mission is due.'],
  ['campaign-escape', 'A break before the first block', 'Shown in the break challenge during a campaign. {ifthen} is your own line.'],
  ['campaign-fold', 'A fold in a campaign', 'Said when you take the break anyway.'],
  ['campaign-half', 'Half a slip', 'Said when one small rule breaks.'],
  ['campaign-evening', 'Focus floor at risk', 'Said 90 minutes before your window closes with focus still to log.'],
  ['campaign-held', 'Yesterday held', 'Said the morning after a clean day.'],
  ['campaign-broken', 'Yesterday broke a rule', 'Said the morning after a slip.'],
  ['campaign-late', 'The last three days', 'Said on each of the last three days.'],
  ['campaign-out', 'Out of slips', 'Said once, when the slips run out.'],
  ['campaign-fm', 'Force majeure', 'Said when you excuse a day.'],
  ['campaign-end', 'Campaign over', 'The first line of the record.']
];
export const voicePreset = (register, kind) => ((VOICE[register] || VOICE.cold)[kind] || []).slice();
/** One line for a situation. The owner's own lines (Settings → Notifications)
 *  replace the built-in ones for that situation. {n} and {rival} are filled in. */
export function voice(kind, vars = {}) {
  const st = S(), sh = st.settings.shadow;
  if (sh.voice === 'off') return '';
  const custom = (st.settings.lines || {})[kind];
  const pool = custom && custom.length ? custom : voicePreset(sh.voice, kind);
  if (!pool.length) return '';
  const all = { rival: st.settings.labels.shadow, ...vars };
  return pool[Math.floor(Math.random() * pool.length)].replace(/\{(\w+)\}/g, (m, k) => (all[k] !== undefined ? all[k] : m));
}

/** voice(), but a situation gets one line a day: the first pick is kept in today's log so every screen shows the same words. */
export function say(kind, vars = {}) {
  const g = S().game, log = g.voiceLog && g.voiceLog.date === today() ? g.voiceLog : null;
  const had = log && log.lines.find(l => l.kind === kind);
  if (had) return had.text;
  const text = voice(kind, vars);
  if (!text) return '';
  g.voiceLog = log || { date: today(), lines: [] };
  g.voiceLog.lines.push({ at: Date.now(), kind, text });
  saveQuiet();
  return text;
}
/** Today's lines, oldest first. */
export function todayLines() {
  const log = S().game.voiceLog;
  return log && log.date === today() ? log.lines.map(l => ({ ...l })).sort((a, b) => a.at - b.at) : [];
}

export { tombstone, uid };

/* ══════════════════════ LEVEL ══════════════════════
   The long game. Day XP decides one day against the rival and then starts
   again; level XP only ever accumulates, toward level 100.

   Like every other score here it is not stored. Each day's level XP is
   worked out from facts that are stored (the mission and what was ticked
   off, habits kept, deep work logged, milestones cleared, the day's
   verdict), and the level is those days added up. Change a value in
   Settings and the whole history is re-read with it.

   What a day earns (all of it adjustable under Settings > Game):
     mission      a full mission's worth, shared out by objective weight
     habits       a step at 50%, 80% and 100% of the habits due
     linked       extra for each habit you marked as counting, when it is done
     deep         per hour of deep work, up to a cap
     milestones   each goal milestone cleared, and more for a whole goal
     tasks        per task completed (off unless you turn it on)
     result       won the day: plus. Lost it: minus.                        */
export const LEVEL_MAX = 100;
const lvCfg = () => S().settings.level;
/** XP it takes to go from `level` to the next one. This is Habitica's curve: 150 for the first level,
 *  3,580 for the last, 145,410 in all. */
export const levelCost = level => Math.round((0.25 * level * level + 10 * level + 139.75) / 10) * 10;
/** What you earn grows as you level, so the later levels stay within reach. At 100% growth earnings
 *  rise exactly as fast as levels cost (every level takes equally long); at 0% they never change.
 *  The default, 50%, is the square root of the cost: about x4.9 by level 99. */
export const levelGain = level => Math.pow(levelCost(clamp(level, 1, LEVEL_MAX - 1)) / levelCost(1), clamp(Number(lvCfg().growth ?? 50), 0, 100) / 100);
/** Total XP at which `level` begins. */
export function levelStart(level) { let x = 0; for (let l = 1; l < Math.min(level, LEVEL_MAX); l++) x += levelCost(l); return x; }
export function levelAt(xp) {
  let level = 1, left = Math.max(0, xp);
  while (level < LEVEL_MAX && left >= levelCost(level)) { left -= levelCost(level); level++; }
  const need = level >= LEVEL_MAX ? 0 : levelCost(level);
  return { level, into: Math.round(left), need, pct: need ? clamp(Math.round(left / need * 100), 0, 100) : 100 };
}
/** Which rank a level falls in. Ranks are bands of levels, named by you. */
export function rankForLevel(level) {
  const ranks = [...S().settings.ranks].sort((a, b) => (a.lv || 1) - (b.lv || 1));
  let cur = ranks[0], next = null;
  ranks.forEach((r, i) => { if (level >= (r.lv || 1)) { cur = r; next = ranks[i + 1] || null; } });
  const from = cur.lv || 1, to = next ? next.lv : LEVEL_MAX;
  return { cur, next, pct: next ? clamp(Math.round((level - from) / Math.max(1, to - from) * 100), 0, 100) : 100, from, to: next ? next.lv - 1 : LEVEL_MAX };
}
const msDoneOn = (m, date) => m.doneAt === date && ((m.tasks || []).length ? m.tasks.every(t => t.done) : !!m.done);
/** One day's level XP, with where it came from. `mult` is what the level you held that day multiplies it by. */
export function levelDay(date, mult = 1) {
  const st = S(), c = lvCfg(), rest = isRest(date), p = { mission: 0, habits: 0, linked: 0, deep: 0, milestones: 0, tasks: 0, result: 0 };
  if (!rest) {
    const ex = st.settings.modules.mission ? execScoreFor(date) : null;
    if (ex) p.mission = Math.round(c.mission * ex / 100);
    const due = habitsDue(date);
    if (due.length) {
      const share = due.filter(h => h.history[date] === 'done').length / due.length;
      p.habits = share >= 1 ? c.habits100 : share >= 0.8 ? c.habits80 : share >= 0.5 ? c.habits50 : 0;
    }
  }
  st.habits.forEach(h => { if (h.lvXp > 0 && h.history[date] === 'done') p.linked += Math.round(h.lvXp); });
  const deepMs = sessionsOn(date).reduce((n, { a, s }) => n + (isDeep(a) ? s.dur * blockRate(a, s) : 0), 0);
  p.deep = Math.round(Math.min(c.deepCap, deepMs / 3600000) * c.deepHour);
  st.goals.forEach(g => {
    const ms = g.milestones || [], cleared = ms.filter(m => msDoneOn(m, date)).length;
    p.milestones += cleared * c.milestone;
    // the goal itself: every milestone done, and the last of them today
    if (cleared && ms.length && ms.every(m => (m.tasks || []).length ? m.tasks.every(t => t.done) : m.done) && !ms.some(m => (m.doneAt || '') > date)) p.milestones += c.goal;
  });
  if (c.task) p.tasks = Math.round(taskUnitsOn(date) * c.task);
  const dd = st.game.days[date] || {}, v = dd.xv || dd.v;
  p.result = v === 'W' ? c.win : v === 'L' ? -c.loss : 0;
  if (mult !== 1) Object.keys(p).forEach(k => { p[k] = Math.round(p[k] * mult); });
  return { total: Object.values(p).reduce((a, b) => a + b, 0), parts: p };
}
/** Where you stand: every day since you began, folded into one total. */
export function levelState() {
  return memo('level:' + today(), () => {
    const st = S(), c = lvCfg(), t = today();
    const first = [st.game.start, st.profile.createdAt, Object.keys(st.game.days).sort()[0]].filter(Boolean).sort()[0] || t;
    let xp = 0, top = 1, d = first, guard = 0, earned = 0, lost = 0, gain = 1, day = null;
    const days = [];
    while (d <= t && guard++ < 4000) {
      gain = levelGain(levelAt(xp).level);                 // a day pays at the level you woke up with
      day = levelDay(d, gain);
      xp += day.total;
      Object.values(day.parts).forEach(v => { if (v > 0) earned += v; else lost -= v; });
      // a lost day costs XP, but (unless you turn this off) never a level you have reached
      xp = Math.max(c.keepLevel ? levelStart(top) : 0, xp);
      top = Math.max(top, levelAt(xp).level);
      days.push({ d, total: day.total });
      d = addDays(d, 1);
    }
    const at = levelAt(xp), rank = rankForLevel(at.level);
    return { xp: Math.round(xp), ...at, rank, gain, today: day || levelDay(t), days: days.slice(-14), since: first, earned, lost, toNextRank: rank.next ? Math.max(0, levelStart(rank.next.lv) - Math.round(xp)) : 0 };
  });
}
/** Today's measures against yesterday, one entry per Home radar axis. `share` is 0..1 for the chart, `shown` the label. */
export function homeMeasures(date = today()) {
  const st = S(), y = addDays(date, -1), mods = st.settings.modules, tg = st.settings.targets || {};
  const lv = levelState(), best = Math.max(1, ...lv.days.slice(-7).map(x => x.total));
  const lvOn = d => { const f = lv.days.find(x => x.d === d); return f ? f.total : levelDay(d).total; };
  const done = d => habitsDue(d).filter(h => h.history[d] === 'done').length;
  const pct = v => (v == null ? '-' : Math.round(v) + '%');
  const m = (key, label, tab, t, yv, share, shown) => ({ key, label, tab, today: t, yesterday: yv, share: clamp(Number.isFinite(share) ? share : 0, 0, 1), shown, delta: t == null || yv == null ? null : t - yv });
  const due = habitsDue(date).length, tasks = Math.max(1, Number(tg.tasks) || 5);
  // sleep is the night before the day (days[date].sleep); 8 hours fills its spoke
  const slept = d => { const v = st.days[d] && st.days[d].sleep && st.days[d].sleep.hrs; return v > 0 ? v : null; }, sleepGoal = Number(st.settings.sleep && st.settings.sleep.needH) || 8;
  const out = [
    m('habits', 'Habits', 'habits', done(date), done(y), due ? done(date) / due : 0, done(date) + '/' + due),
    m('tasks', 'Tasks today', 'board', tasksDoneOn(date), tasksDoneOn(y), tasksDoneOn(date) / tasks, tasksDoneOn(date) + '/' + tasks),
    m('sleep', 'Sleep', null, slept(date), slept(y), (slept(date) || 0) / sleepGoal, slept(date) == null ? '-' : slept(date) + 'h'),
  ];
  if (mods.mission) { const t = execScoreFor(date), yv = execScoreFor(y); out.push(m('mission', 'Mission', null, t, yv, (t || 0) / 100, pct(t))); }
  if (mods.rank) { const t = lvOn(date), yv = lvOn(y); out.push(m('level', 'Level XP today', null, t, yv, t / best, t > 0 ? '+' + t : String(t))); }
  const e = d => efficacyOn(d, st);
  out.push(m('efficacy', 'Efficacy', null, e(date), e(y), (e(date) || 0) / 100, pct(e(date))));
  return out;
}
/** A milestone remembers the day it was cleared, which is what its level XP hangs on. */
export function stampMilestone(m) {
  const done = (m.tasks || []).length ? m.tasks.every(t => t.done) : !!m.done;
  if (done) { if (!m.doneAt) m.doneAt = today(); } else delete m.doneAt;
  return m;
}
