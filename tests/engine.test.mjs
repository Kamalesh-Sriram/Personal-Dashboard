/* Engine and merge tests. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests, S, resyncClock, normalize } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { slug } from '../app/js/util.js';
import { mergeStates } from '../app/js/merge.js';
import { today, addDays, parseYmd, ymd, deepClone } from '../app/js/util.js';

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
// rated 5/5 unless a test says otherwise, so a sample block pays in full whatever today's date is
const session = (date, h0, m0, h1, m1, extra = {}) => ({ date, start: at(date, h0, m0), end: at(date, h1, m1), dur: at(date, h1, m1) - at(date, h0, m0), eff: 1, ...extra });
const habit = (id, start, history = {}) => ({ id, name: id, emoji: '', difficulty: 'easy', schedule: { type: 'daily' }, color: '#F0A44B', startDate: start, history });

test('habit streak and XP are folded from history, and a rest day freezes the streak', () => {
  const h = habit('h', addDays(T, -5), { [addDays(T, -4)]: 'done', [addDays(T, -3)]: 'done', [addDays(T, -2)]: 'rest', [Y]: 'done' });
  fresh(st => st.habits.push(h));
  let s = E.habitStats(h);
  assert.equal(s.streak, 3);
  assert.equal(s.xp, 105);                       // three easy check-offs at 35
  h.history[Y] = 'missed'; E.invalidate();
  s = E.habitStats(h);
  assert.equal(s.streak, 0);
  assert.equal(s.xp, 60);                        // 70 earned, 10 lost
});

test('toggling a habit today can be undone without leaving a miss behind', () => {
  const h = habit('h', Y);
  fresh(st => st.habits.push(h));
  assert.ok(E.toggleHabit('h') > 0);
  assert.equal(h.history[T], 'done');
  E.toggleHabit('h');
  assert.equal(h.history[T], undefined);
});

test('the rival runs at 60% of a full day until three days are on record', () => {
  fresh();
  const i = E.shadowInfo(T);
  assert.equal(i.calibrating, true);
  assert.equal(i.xp, Math.round(E.maxXP(T) * 0.6));
});

test('the rival is 60% of the 7-day average plus 40% of the last day, plus his edge', () => {
  fresh(st => {
    st.settings.shadow.edge = 8;
    [100, 120, 140, 160, 200].forEach((x, k) => { st.game.days[addDays(T, k - 5)] = { v: 'W', x, s: 150 }; });
  });
  const i = E.shadowInfo(T);
  assert.equal(i.avg7, 144);
  assert.equal(i.last, 200);
  assert.equal(i.xp, 180);                       // (0.6*144 + 0.4*200) * 1.08 = 179.7
});

test('the rival never asks for more than the best day of the last 30', () => {
  fresh(st => {
    st.settings.shadow.edge = 25;
    for (let k = 1; k <= 5; k++) st.game.days[addDays(T, -k)] = { v: 'W', x: 100, s: 90 };
  });
  assert.equal(E.shadowXP(T), 100);
  assert.equal(E.shadowInfo(T).capped, true);
});

test('the rival eases down at most 8% a day after a slump, and ignores rest days', () => {
  fresh(st => {
    st.settings.shadow.edge = 8;
    [200, 200, 200, 50, 50].forEach((x, k) => { st.game.days[addDays(T, k - 6)] = { v: 'L', x, s: 190 }; });
    st.game.days[Y] = { v: 'R', x: 0, s: 0 };     // yesterday was a rest day: invisible to him
  });
  const i = E.shadowInfo(T);
  assert.equal(i.last, 50);
  assert.equal(i.xp, 175);                       // 190 * 0.92, not the 112 his formula alone would give
  assert.equal(i.held, true);
});

test('execution redistributes the weight of tiers that were not declared', () => {
  fresh(st => { st.game.missions[T] = { c: { t: 'a', done: true }, p: [], f: { t: '', done: false } }; });
  assert.equal(E.execScoreFor(T), 100);
  S().game.missions[T] = { c: { t: 'a', done: true }, p: [{ t: 'b', done: true }, { t: 'c', done: false }], f: { t: 'd', done: false } };
  assert.equal(E.execScoreFor(T), 68);           // 0.5 + 0.35 * 0.5
  assert.equal(E.repDelta(68), 1.5);
  assert.equal(E.repDelta(null), -2);
});

test('a rest day is settled as nothing: no win, no loss, no reputation change', () => {
  const D2 = addDays(T, -2);
  fresh(st => {
    st.game.start = D2;
    const a = activity('work'); a.sessions.push(session(D2, 9, 0, 11, 0)); st.activities.push(a);
    st.days[Y] = { rest: true };
  });
  const r = E.settlePending();
  assert.equal(r.settled.length, 2);
  const g = S().game.days;
  assert.equal(g[D2].v, 'L');                    // 28 XP against a calibrating rival
  assert.equal(g[D2].x, 28 + S().settings.xp.efficiency + S().settings.xp.log);   // two hours at 14, a 5/5 rating's efficiency bonus, and the logbook entry for rating it
  assert.equal(g[Y].v, 'R');
  assert.equal(g[Y].rd, 0);
  const sb = E.scoreboard();
  assert.deepEqual([sb.w, sb.l, sb.r], [0, 1, 1]);
});

test('marking a past day as rest re-settles it and freezes the habit instead of breaking it', () => {
  const h = habit('h', addDays(T, -3), { [addDays(T, -3)]: 'done', [addDays(T, -2)]: 'done', [Y]: 'missed' });
  fresh(st => { st.game.start = addDays(T, -3); st.habits.push(h); st.settings.restPerWeek = 2; });
  E.settlePending();
  assert.equal(S().game.days[Y].v, 'L');
  assert.equal(E.habitStats(h).streak, 0);
  E.setRest(Y, true);
  assert.equal(S().game.days[Y].v, 'R');
  assert.equal(h.history[Y], 'rest');
  assert.equal(E.habitStats(h).streak, 2);
  assert.equal(E.restBudget(T).left, 1);
});

test('a clean-sweep chain counts across a rest day and pays a growing bonus', () => {
  const D3 = addDays(T, -3), D2 = addDays(T, -2);
  const mk = id => habit(id, D3, { [D3]: 'done', [D2]: 'rest', [Y]: 'done', [T]: 'done' });
  fresh(st => { st.habits.push(mk('a'), mk('b')); st.days[D2] = { rest: true }; });
  assert.equal(E.isSweep(T), true);
  assert.equal(E.sweepChain(T), 3);
  assert.equal(E.sweepBonus(T), 21);             // 15 + 3 for each of the two earlier days
  S().habits[1].history[T] = 'missed'; E.invalidate();
  assert.equal(E.sweepBonus(T), 0);
});

test('back-to-back blocks build a combo and a break resets it', () => {
  const work = activity('work'), brk = activity('break', 'tracked', true);
  work.sessions.push(session(Y, 9, 0, 10, 0), session(Y, 10, 5, 11, 0), session(Y, 11, 15, 12, 0));
  brk.sessions.push(session(Y, 11, 0, 11, 10));
  fresh(st => st.activities.push(work, brk));
  const w = E.comboWalk(Y);
  assert.deepEqual(w.list.map(x => x.mult), [1, 1.2, 1, 1]);
  assert.equal(w.longest, 2);
  assert.equal(E.dayScore(Y).focus, 40);         // 14 + 15.4 + 0.35 + 10.5
});

test('the logbook pays for writing things down', () => {
  const work = activity('work'); work.sessions.push(session(Y, 9, 0, 10, 0, { eff: 0.8 }));
  fresh(st => { st.activities.push(work); st.days[Y] = { sleep: { start: '23:00', end: '07:00', hrs: 8 }, efficacy: 70 }; st.journal[Y] = { w: 'ok' }; });
  const lb = E.logbook(Y);
  assert.equal(lb.complete, true);
  assert.equal(E.dayScore(Y).log, 12);
});

test('clearing the Done column keeps the credit for the day the task was finished', () => {
  fresh(st => { st.cards.done.push({ id: 'c1', text: 'x', doneAt: Y }, { id: 'c2', text: 'y', doneAt: T }); });
  assert.equal(E.tasksDoneOn(Y), 1);
  assert.equal(E.clearDone(T), 1);               // only what was finished before today
  assert.equal(S().cards.done.length, 1);
  assert.equal(E.tasksDoneOn(Y), 1);
  assert.ok(S().tomb.c1);
});

test('a timer running across midnight is split so each day owns its own time', () => {
  const work = activity('work');
  work.isRunning = true; work.lastStart = parseYmd(T).getTime() - 30 * 60000;
  fresh(st => st.activities.push(work));
  E.stopRunning();
  assert.equal(work.sessions[0].date, Y);
  assert.equal(work.sessions[0].dur, 30 * 60000);
  assert.equal(work.isRunning, false);
});

test('a task logs its time under the activity its tag is linked to', () => {
  const thesis = activity('thesis'), deep = activity('deep');
  fresh(st => { st.activities.push(deep, thesis); st.tags.push({ id: 't', name: 'Thesis', color: '#8B7CF6', activityId: 'thesis' }); });
  assert.equal(E.activityForCard({ id: 'c', tagId: 't' }).id, 'thesis');
  assert.equal(E.activityForCard({ id: 'c', tagId: null }).id, 'deep');
});

test('main goals start empty each day, show the last ones as a prompt, and earn XP up to a cap', () => {
  fresh(st => { st.days[Y] = { goals: [{ t: 'Make my first million' }] }; });
  assert.deepEqual(E.dayGoals(T), []);
  assert.equal(E.prevDayGoals(T)[0].t, 'Make my first million');
  assert.equal(E.goalXP(T), 0);
  for (let i = 0; i < 8; i++) E.setDayGoal(T, i, { t: 'Goal ' + i });
  assert.equal(E.dayGoals(T).length, 8);          // as many as you like
  assert.equal(E.goalXP(T), 10);                  // but only five of them pay, at 2 XP each
  assert.equal(E.dayScore(T).goals, 10);
});

test('custom notification lines replace the built-in ones and fill in placeholders', () => {
  fresh(st => { st.settings.lines = { habits: ['{n} left, {rival} is watching'] }; st.settings.labels.shadow = 'Rex'; });
  assert.equal(E.voice('habits', { n: 2 }), '2 left, Rex is watching');
  S().settings.shadow.voice = 'off';
  assert.equal(E.voice('habits', { n: 2 }), '');
});

test('a subscription billed on the 31st keeps its day, and weekly cycles survive a clock change', () => {
  const sub = { anchor: '2026-01-31', cycle: 'monthly' };
  assert.equal(ymd(E.nextDueFor(sub, new Date(2026, 1, 1))), '2026-02-28');
  assert.equal(ymd(E.nextDueFor(sub, new Date(2026, 2, 1))), '2026-03-31');
  assert.equal(ymd(E.nextDueFor({ anchor: '2026-10-19', cycle: 'weekly' }, new Date(2026, 9, 27))), '2026-11-02');
  assert.equal(Math.round(E.monthlyCost({ amount: 120, cycle: 'yearly' })), 10);
});

/* ── merge ── */
function pair() {
  const base = defaultState();
  base.cards.today.push({ id: 'x', text: 'task', _m: 100 }, { id: 'y', text: 'other', _m: 100 });
  base.habits.push(habit('h', Y, { [T]: 'done' }));
  base.habits[0]._m = 100;
  return [deepClone(base), deepClone(base)];
}

test('merge: a card belongs to whichever copy moved it last, whatever the revision', () => {
  const [local, remote] = pair();
  local.cards.today = local.cards.today.filter(c => c.id !== 'x');
  local.cards.done.push({ id: 'x', text: 'task', _m: 200, doneAt: T });
  local._rev = 3; remote._rev = 9;                 // the stale copy has the higher revision
  const m = mergeStates(local, remote, 'dev');
  assert.ok(m.cards.done.some(c => c.id === 'x'));
  assert.ok(!m.cards.today.some(c => c.id === 'x'));
  assert.ok(m.cards.today.some(c => c.id === 'y'));
});

test('merge: a deleted item is not resurrected by an older copy', () => {
  const [local, remote] = pair();
  local.cards.today = local.cards.today.filter(c => c.id !== 'y');
  local.tomb.y = Date.now();
  remote._rev = 5;
  const m = mergeStates(local, remote, 'dev');
  assert.ok(!Object.values(m.cards).flat().some(c => c.id === 'y'));
});

test('merge: un-checking a habit today is not undone by the other device', () => {
  const [local, remote] = pair();
  delete local.habits[0].history[T];
  local.habits[0]._m = 500;
  remote._rev = 7;
  const m = mergeStates(local, remote, 'dev');
  assert.equal(m.habits[0].history[T], undefined);
});

test('merge: where two devices froze a day differently, the verdict is dropped for re-settling', () => {
  const [local, remote] = pair();
  local.game.days[Y] = { v: 'W', x: 200, s: 150 };
  remote.game.days[Y] = { v: 'L', x: 90, s: 150 };
  const m = mergeStates(local, remote, 'dev');
  assert.equal(m.game.days[Y], undefined);
});

test('merge: merging twice changes nothing more (two devices settle instead of ping-ponging)', () => {
  const [local, remote] = pair();
  local.cards.week.push({ id: 'z', text: 'new', _m: 300 });
  remote.journal[Y] = { w: 'note' };
  const once = mergeStates(local, remote, 'a');
  const twice = mergeStates(remote, once, 'b');
  const strip = s => { const { _rev, _at, _dev, ...rest } = s; return rest; };
  const canon = o => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, key) => { a[key] = v[key]; return a; }, {}) : v));
  assert.equal(canon(strip(twice)), canon(strip(once)));
});

test('the month has its own record, and says how many more days win it', () => {
  const month = T.slice(0, 7), first = month + '-01';
  fresh(st => { st.game.start = addDays(first, -5); st.game.days[addDays(first, -1)] = { v: 'W', x: 10, s: 5 }; });   // last month's win is not counted
  let b = E.monthBoard(month);
  assert.equal(b.w + b.l, 0);
  assert.equal(b.days.length, new Date(+month.slice(0, 4), +month.slice(5), 0).getDate());
  assert.equal(b.days.find(d => d.date === T).v, 'T');
  assert.equal(b.need, Math.floor(b.open / 2) + 1);
  if (T > first) {
    fresh(st => { st.game.start = first; st.game.days[first] = { v: 'L', x: 1, s: 5 }; });
    b = E.monthBoard(month);
    assert.equal(b.l, 1);
    assert.equal(b.need, Math.floor((1 + b.open) / 2) + 1);
  }
});

test('the brief and the debrief follow the window until given their own times', () => {
  const st = fresh(s => { s.settings.window = { start: '07:00', end: '23:00' }; });
  assert.equal(E.briefMin(), 7 * 60);
  assert.equal(E.debriefMin(), 22 * 60 + 30);
  st.settings.notify.briefAt = '06:15'; st.settings.notify.debriefAt = '21:00';
  assert.equal(E.briefMin(), 6 * 60 + 15);
  assert.equal(E.debriefMin(), 21 * 60);
});

test('time on a goal task adds up on the task, and a card sent from a goal counts toward it', () => {
  const st = fresh(s => {
    s.activities.push(activity('thesis'));
    s.goals.push({ id: 'g1', name: 'Thesis', color: '#8B7CF6', activityId: 'thesis', milestones: [{ id: 'm1', name: 'Draft', done: false, tasks: [{ id: 'k1', name: 'Intro', done: false }, { id: 'k2', name: 'Method', done: false }] }] });
    s.activities[0].sessions.push(session(Y, 9, 0, 10, 0, { taskId: 'k1' }), session(Y, 11, 0, 11, 30, { taskId: 'k2' }), session(Y, 12, 0, 13, 0));
  });
  assert.equal(E.taskMs('k1'), 3600000);
  assert.equal(E.taskMs('k2'), 1800000);
  assert.equal(E.taskMs('k1', T), 0);                                  // nothing since today
  assert.equal(E.activityForGoal(st.goals[0]).id, 'thesis');
  st.cards.today.push({ id: 'c1', text: 'Intro', tagId: null, subs: [], goalTask: 'k1' });
  assert.equal(E.activityForCard(st.cards.today[0]).id, 'thesis');
  E.moveCard('c1', 'done');
  assert.equal(st.goals[0].milestones[0].tasks[0].done, true);          // finishing the card ticks the goal task
  assert.equal(st.goals[0].milestones[0].done, false);
});

test('working hours that run past midnight take the day with them', async () => {
  const U = await import('../app/js/util.js');
  assert.equal(U.dayOffsetFor({ start: '07:00', end: '23:00' }), 0);
  assert.equal(U.dayOffsetFor({ start: '07:00', end: '00:00' }), 0);
  assert.equal(U.dayOffsetFor({ start: '07:00', end: '01:00' }), 240);            // halfway between 01:00 and 07:00
  const st = fresh(s => { s.settings.window = { start: '07:00', end: '01:00' }; s.activities.push(activity('work')); });
  resyncClock();                                                                  // the app does this on every save
  assert.equal(U.dayOffsetMin(), 240);
  const w = E.winMinutes();
  assert.equal(w.end, 25 * 60); assert.equal(w.total, 18 * 60);
  const D = '2026-03-10', late = at(D, 24, 30), early = at(D, 27, 0), morning = at(D, 28, 0);
  assert.equal(U.dateOf(late), D);                                                // 00:30 still belongs to the 10th
  assert.equal(U.dateOf(early), D);                                               // so does 03:00
  assert.equal(U.dateOf(morning), '2026-03-11');                                  // 04:00 opens the 11th
  assert.equal(U.minOfDay(late, D), 1470);
  assert.equal(U.clockToDayMin('00:30'), 1470);
  assert.equal(U.clockToDayMin('20:00'), 1200);
  assert.equal(U.dayEndTs(D), morning);
  st.settings.notify.debriefAt = '00:30';
  assert.equal(E.debriefMin(), 1470);
  fresh();                                                                        // back to a midnight day for the other tests
  assert.equal(U.dayOffsetMin(), 0);
});

test('a task can name its own activity, ahead of its tag', () => {
  const st = fresh(s => {
    s.activities.push(activity('thesis'), activity('gym'));
    s.tags.push({ id: 'tg', name: 'Thesis', color: '#8AB4F8', activityId: 'thesis' });
  });
  const card = { id: 'c1', text: 'x', tagId: 'tg', subs: [] };
  assert.equal(E.activityForCard(card).id, 'thesis');
  card.activityId = 'gym';
  assert.equal(E.activityForCard(card).id, 'gym');
  card.activityId = 'gone';                                                       // a deleted activity falls back to the tag
  assert.equal(E.activityForCard(card).id, 'thesis');
  void st;
});

test('shopping: ticking moves an item to bought, and its expiry date brings it back', async () => {
  const Shop = await import('../app/js/shop.js');
  const st = fresh();
  const milk = Shop.addItem({ name: 'Milk', kind: 'groceries', qty: '2' }).item;
  assert.equal(milk.kind, 'Groceries'); assert.equal(milk.bought, false);
  assert.equal(Shop.addItem({ name: ' milk ', kind: 'Groceries' }).how, 'there');   // not listed twice
  assert.equal(st.shopping.length, 1);
  Shop.setBought(milk.id, true, '2026-11-10');
  assert.equal(milk.bought, true); assert.equal(milk.boughtAt, '2026-11-10'); assert.equal(milk.expires, null);
  Shop.setExpiry(milk.id, '2026-11-17');
  assert.equal(milk.life, 7);
  assert.equal(Shop.daysLeft(milk, '2026-11-15'), 2);
  assert.equal(Shop.expireItems('2026-11-17').length, 0);                         // the day it expires it is still good
  const moved = Shop.expireItems('2026-11-18');
  assert.equal(moved.length, 1); assert.equal(milk.bought, false); assert.equal(milk.expired, '2026-11-17'); assert.equal(milk.expires, null);
  Shop.setBought(milk.id, true, '2026-11-20');                                     // bought again: the same shelf life is filled in
  assert.equal(milk.expires, '2026-11-27'); assert.equal(milk.expired, null);
  assert.equal(Shop.addItem({ name: 'Milk', kind: 'Groceries' }).how, 'again');    // adding it while bought puts it back on the list
  assert.equal(milk.bought, false);
  Shop.removeItem(milk.id);
  assert.equal(st.shopping.length, 0); assert.ok(st.tomb[milk.id]);
});

test('level: Habitica\'s costs, earnings that grow with the level, and ranks as bands of levels', () => {
  const st = fresh();
  assert.deepEqual([1, 2, 3, 4, 5, 10, 50, 99].map(E.levelCost), [150, 160, 170, 180, 200, 260, 1260, 3580]);
  assert.equal(E.levelStart(1), 0); assert.equal(E.levelStart(3), 310); assert.equal(E.levelStart(100), 145410);
  assert.deepEqual(E.levelAt(0), { level: 1, into: 0, need: 150, pct: 0 });
  assert.equal(E.levelAt(309).level, 2); assert.equal(E.levelAt(310).level, 3);
  assert.equal(E.levelAt(1e9).level, 100);
  // what you earn grows as the square root of what a level costs
  assert.equal(E.levelGain(1), 1); assert.ok(Math.abs(E.levelGain(99) - Math.sqrt(3580 / 150)) < 1e-9);
  // a day halfway between the best (every source maxed) and the worst (a lost day) reaches level 100 in about two years
  const c = st.settings.level, best = c.mission + c.habits100 + c.deepHour * c.deepCap + c.win, mid = (best - c.loss) / 2;
  const daysTo100 = perDay => { let xp = 0, n = 0; while (E.levelAt(xp).level < 100 && n < 5000) { xp += Math.round(perDay * E.levelGain(E.levelAt(xp).level)); n++; } return n; };
  assert.ok(daysTo100(mid) > 650 && daysTo100(mid) < 810, 'two years at the middle: ' + daysTo100(mid));
  assert.ok(daysTo100(best) > 300 && daysTo100(best) < 400, 'about eleven months of perfect days: ' + daysTo100(best));
  st.settings.level.growth = 0; assert.equal(E.levelGain(99), 1);
  st.settings.level.growth = 50;
  assert.equal(E.rankForLevel(1).cur.name, 'Novice'); assert.equal(E.rankForLevel(5).cur.name, 'Novice');
  assert.equal(E.rankForLevel(6).cur.name, 'Apprentice'); assert.equal(E.rankForLevel(100).cur.name, 'Grand Master');
  assert.equal(E.rankForLevel(6).next.name, 'Expert');
});
test('level XP for a day comes from the mission, habits, linked habits, deep work, milestones and the result', () => {
  const st = fresh(s => {
    s.game.start = Y;
    s.activities.push(activity('work'), activity('admin', 'upkeep'));
    s.activities[0].sessions.push(session(Y, 9, 0, 11, 30));                 // 2.5 deep hours
    s.activities[1].sessions.push(session(Y, 12, 0, 14, 0));                 // upkeep earns nothing here
    s.habits.push(habit('a', Y, { [Y]: 'done' }), habit('b', Y, { [Y]: 'done' }), habit('gym', Y, { [Y]: 'done' }), habit('c', Y, {}), habit('d', Y, {}));
    s.habits[2].lvXp = 15;
    s.game.missions[Y] = { c: { t: 'Big thing', done: true }, p: [{ t: 'One', done: true }, { t: 'Two', done: false }], f: { t: 'Least', done: false } };
    s.goals.push({ id: 'g', name: 'G', milestones: [{ id: 'm1', name: 'M1', done: true, doneAt: Y, tasks: [] }, { id: 'm2', name: 'M2', done: false, tasks: [] }] });
    s.game.days[Y] = { v: 'W', x: 100, s: 80 };
  });
  const day = E.levelDay(Y);
  assert.equal(day.parts.mission, Math.round(40 * 0.675));                   // critical 50% + half of the primaries' 35%
  assert.equal(day.parts.habits, 6);                                         // 3 of 5 done is past half, short of 80%
  assert.equal(day.parts.linked, 15);
  assert.equal(day.parts.deep, 15);
  assert.equal(day.parts.milestones, 25);
  assert.equal(day.parts.result, 20);
  assert.equal(day.total, 27 + 6 + 15 + 15 + 25 + 20);
  assert.equal(E.levelState().xp, day.total + E.levelDay(T).total);
  st.game.days[Y].v = 'L'; E.invalidate();
  assert.equal(E.levelDay(Y).parts.result, -13);
  assert.equal(E.levelDay(Y, 2).parts.result, -26);                          // at a level that pays double, it costs double too
});
test('a lost day costs XP but, by default, never a level already reached', () => {
  const d2 = addDays(T, -2), d1 = addDays(T, -1);
  const st = fresh(s => {
    s.game.start = d2;
    s.activities.push(activity('work'));
    s.settings.level.deepHour = 20; s.settings.level.loss = 60;
    s.activities[0].sessions.push(session(d2, 8, 0, 16, 0));                 // eight deep hours: 160 XP
    s.game.days[d2] = { v: 'W', x: 1, s: 0 };                                // +20: 180 in all, which is level 2 (from 150)
    s.game.days[d1] = { v: 'L', x: 0, s: 1 };                                // level 2 pays x1.03: -62 would be 118, back in level 1
  });
  assert.equal(E.levelState().level, 2);
  assert.equal(E.levelState().xp, 150);                                      // held at the start of level 2
  st.settings.level.keepLevel = false; E.invalidate();
  assert.equal(E.levelState().xp, 118); assert.equal(E.levelState().level, 1);
});
test('clearing a milestone stamps the day, and unticking takes the stamp away', () => {
  const st = fresh(s => { s.goals.push({ id: 'g', name: 'G', milestones: [{ id: 'm', name: 'M', done: false, tasks: [{ id: 'k1', name: 'a', done: true }, { id: 'k2', name: 'b', done: false }] }] }); });
  const m = st.goals[0].milestones[0];
  E.completeGoalTask('k2');
  assert.equal(m.done, true); assert.equal(m.doneAt, T);
  assert.equal(E.levelDay(T).parts.milestones, 25 + 65);                     // the milestone, and the goal it completed
  m.tasks[1].done = false; E.stampMilestone(m);
  assert.equal(m.doneAt, undefined);
});
test('ticking off a milestone ticks off every task under it', () => {
  const st = fresh(s => { s.goals.push({ id: 'g', name: 'G', milestones: [{ id: 'm', name: 'M', done: false, tasks: [{ id: 'k1', name: 'a', done: true }, { id: 'k2', name: 'b', done: false }, { id: 'k3', name: 'c', done: false }] }] }); });
  const m = st.goals[0].milestones[0];
  assert.equal(E.completeGoalTask('m'), true);
  assert.deepEqual([m.done, m.tasks.map(t => t.done)], [true, [true, true, true]]);
  assert.equal(m.doneAt, T);
  assert.equal(E.completeGoalTask('m'), false);
});

/* ── 5.4 ── */
test('merge: copies of a day that agree on the result are kept, whatever else differs', () => {
  const [local, remote] = pair();
  local.game.days[Y] = { x: 207, h: 3.1, v: 'W', s: 152, ex: 50 };
  remote.game.days[Y] = { v: 'W', x: 207, s: 152, ex: 50, nd: 0, h: 3.1 };   // another field order, an extra field
  const m = mergeStates(local, remote, 'dev');
  assert.ok(m.game.days[Y]);
  assert.equal(m.game.days[Y].v, 'W');
});

test('merge: the last announced day only moves forward', () => {
  const [local, remote] = pair();
  local.game.notif.ann = addDays(T, -1);
  remote.game.notif.ann = addDays(T, -7);
  remote._rev = 99;                                                        // the older stamp is on the newer copy
  assert.equal(mergeStates(local, remote, 'dev').game.notif.ann, addDays(T, -1));
});

test('a deep block pays by its focus rating; an unrated one as a 3/5', () => {
  const a = activity('deep');
  const s = session(T, 9, 0, 10, 0, { eff: null });
  fresh(st => { st.activities.push(a); a.sessions.push(s); });
  const full = S().settings.xp.perHour;
  assert.equal(E.dayScore(T).focus, Math.round(full * E.UNRATED_RATE));
  s.eff = 1; E.invalidate();
  assert.equal(E.dayScore(T).focus, full);
  s.eff = 0.4; E.invalidate();
  assert.equal(E.dayScore(T).focus, Math.round(full * 0.4));
});

test('focus rating does not change blocks from before the rule began', () => {
  const a = activity('deep'), d = addDays(E.RATED_FROM, -1);
  fresh(st => { st.activities.push(a); a.sessions.push(session(d, 9, 0, 10, 0, { eff: 0.2 })); });
  assert.equal(E.blockRate(a, a.sessions[0]), 1);
});

test('a habit can be done on a day it is not due, and undone without a miss', () => {
  const h = { ...habit('h', addDays(T, -10)), schedule: { type: 'weekdays', days: [] } };
  fresh(st => st.habits.push(h));
  assert.ok(E.toggleHabit('h') > 0);
  assert.equal(h.history[T], 'done');
  E.toggleHabit('h', T);
  assert.equal(h.history[T], undefined);
});

/* ── 5.6 ── */
test('a break is challenged every time by default, and not in the while after holding the line', () => {
  const brk = activity('break', 'tracked', true);
  fresh(st => st.activities.push(brk));
  assert.equal(E.needsEscapeChallenge(brk), true);                         // no campaign, no minimum focus needed
  S().game.notif.holdUntil = Date.now() - 1000;                            // held the line, and the 15 minutes are up
  assert.equal(E.needsEscapeChallenge(brk), false);
  S().game.notif.holdUntil = Date.now() + 60000;                           // still inside the 15 minutes
  assert.equal(E.needsEscapeChallenge(brk), true);
  S().game.notif.holdUntil = 0;
  S().settings.breakCheck = 'campaign';
  assert.equal(E.needsEscapeChallenge(brk), false);
  S().settings.breakCheck = 'off';
  assert.equal(E.needsEscapeChallenge(brk), false);
  S().settings.breakCheck = 'always';
  assert.equal(E.needsEscapeChallenge(activity('work')), false);           // only breaks are challenged
});

test('before a replace, what each copy holds that the other does not is counted', async () => {
  const P = await import('../app/js/snapshots.js');
  const a = defaultState(), b = defaultState();
  a.goals = [{ id: 'g1' }, { id: 'g2' }]; b.goals = [{ id: 'g1' }];
  a.cards.today = [{ id: 'c1' }, { id: 'c2' }]; b.cards.today = [{ id: 'c1' }];
  const lose = P.missingFrom(a, b);
  assert.equal(lose.goals, 1); assert.equal(lose.tasks, 1);
  assert.equal(P.total(lose), 2);
  assert.equal(P.describe(lose), '1 task and 1 goal');
  assert.equal(P.total(P.missingFrom(b, a)), 0);
  assert.equal(P.total(P.missingFrom(a, null)), 4);                        // an empty account would lose everything
});

/* ── 5.7 ── */
test('a break is earned, and not challenged, soon after real work or once the focus target is met', () => {
  const brk = activity('break', 'tracked', true), work = activity('deep'), now = Date.now();
  fresh(st => { st.activities.push(brk, work); });
  assert.equal(E.needsEscapeChallenge(brk), true);
  work.sessions.push({ date: T, start: now - 40 * 60000, end: now - 10 * 60000, dur: 30 * 60000, eff: 1 }); E.invalidate();
  assert.equal(E.needsEscapeChallenge(brk), false);                        // a deep block ended 10 minutes ago
  work.sessions[0] = { date: T, start: now - 90 * 60000, end: now - 60 * 60000, dur: 30 * 60000, eff: 1 }; E.invalidate();
  assert.equal(E.needsEscapeChallenge(brk), true);                         // an hour ago is too long
  S().game.notif.lastTaskAt = now - 5 * 60000;
  assert.equal(E.needsEscapeChallenge(brk), false);                        // a task just finished
  S().game.notif.lastTaskAt = 0;
  S().settings.targets.hours = 0.5; E.invalidate();
  assert.equal(E.needsEscapeChallenge(brk), false);                        // the day's focus target is met
});

test('focus hours count Deep work only', () => {
  const deep = activity('deep'), upkeep = activity('admin', 'upkeep');
  fresh(st => { st.activities.push(deep, upkeep); deep.sessions.push(session(T, 9, 0, 10, 0)); upkeep.sessions.push(session(T, 10, 0, 11, 0)); });
  assert.equal(E.focusMsOn(T), 3600000);
});

test('the break record starts again each week', () => {
  fresh();
  const wk = E.breakWeek(); wk.holds = 3; wk.folds = 2;
  assert.equal(E.breakWeek().holds, 3);
  S().game.breakWeek.week = addDays(T, -14);                               // a fortnight ago
  assert.deepEqual([E.breakWeek().holds, E.breakWeek().folds], [0, 0]);
});

test('a habit frozen for the day with a reason is not due, keeps its streak, and can be unfrozen', () => {
  const a = habit('a', addDays(T, -2), { [addDays(T, -2)]: 'done', [Y]: 'done' }), b = habit('b', Y, { [Y]: 'done' });
  fresh(st => st.habits.push(a, b));
  assert.equal(E.freezeHabit('a', '  Down with a cold '), true);
  assert.equal(E.frozenReason(a), 'Down with a cold');
  assert.deepEqual(E.habitsDue(T).map(h => h.id), ['b']);                  // only b is asked of today
  assert.equal(E.habitStats(a).streak, 2);
  assert.equal(E.habitStats(a).frozen, true);
  b.history[T] = 'done'; E.invalidate();
  assert.equal(E.isSweep(T), true);                                        // a frozen habit does not spoil a sweep
  assert.equal(E.unfreezeHabit('a'), true);
  assert.equal(a.history[T], undefined);
  assert.equal(E.frozenReason(a), '');
  assert.equal(E.isSweep(T), false);
});

test('starting another task under the running activity starts a new block from zero, and each task keeps its time', () => {
  const a = activity('deep');
  fresh(st => st.activities.push(a));
  E.startActivity(a.id, { cardId: 'c1' });
  a.lastStart = Date.now() - 20 * 60000;                                   // c1 has run for 20 minutes
  E.startActivity(a.id, { cardId: 'c2' });
  assert.ok(Date.now() - a.lastStart < 1000);                              // the timer starts again from zero
  assert.equal(a.runCardId, 'c2');
  assert.ok(Math.abs(E.cardMs('c1') - 20 * 60000) < 1000);                 // c1 keeps its 20 minutes
  const was = a.lastStart;
  E.startActivity(a.id, { cardId: 'c2' });
  assert.equal(a.lastStart, was);                                          // the same task keeps running
});

test('a task done inside its estimate pays more, and one that runs over pays less', () => {
  const a = activity('deep');
  const card = (id, est, mins) => { a.sessions.push({ date: T, start: at(T, 8, 0) - mins * 60000 * (a.sessions.length + 1), end: at(T, 8, 0) - mins * 60000 * a.sessions.length, dur: mins * 60000, eff: 1, cardId: id }); return { id, text: id, est }; };
  fresh(st => { st.activities.push(a); });
  assert.equal(E.paceMult({ id: 'x', est: 60 }, 30 * 60000), 1.5);       // half the estimate: +50%
  assert.equal(E.paceMult({ id: 'x', est: 60 }, 48 * 60000), 1.2);
  assert.equal(E.paceMult({ id: 'x', est: 60 }, 90 * 60000), 0.8);       // raw 0.75, one decimal, half up
  assert.equal(E.paceMult({ id: 'x', est: 60 }, 300 * 60000), 0.3);      // raw floor of a quarter, shown and paid as 0.3
  assert.equal(E.paceMult({ id: 'x', est: 100 }, 172 * 60000), 0.6);     // raw 0.64 pays exactly the 0.6 it shows
  assert.equal(E.paceMult({ id: 'x', est: 100 }, 75 * 60000), 1.3);      // raw 1.25 rounds half up
  assert.equal(E.paceMult({ id: 'x', est: 100 }, 100 * 60000), 1);
  assert.equal(E.fmtMult(1), '1.0\u00d7');
  assert.equal(E.fmtMult(0.6), '0.6\u00d7');
  assert.equal(E.fmtMult(1.2000000000000002), '1.2\u00d7');
  assert.equal(E.paceMult({ id: 'x' }, 30 * 60000), 1);                  // no estimate, no change
  assert.equal(E.paceMult({ id: 'x', est: 60 }, 0), 1);                  // nothing timed, no change
  const quick = card('quick', 60, 30), slow = card('slow', 60, 120);
  S().cards.today = [quick, slow]; E.invalidate();
  E.moveCard('quick', 'done'); E.moveCard('slow', 'done');
  assert.deepEqual([quick.pace, slow.pace], [1.5, 0.5]);
  assert.equal(E.dayScore(T).tasks, Math.round(2 * S().settings.xp.task));
  E.clearDone();                                                           // cleared out of Done, the pace stays with the day
  assert.equal(E.dayScore(T).tasks, Math.round(2 * S().settings.xp.task));
  assert.equal(E.taskUnitsOn(T), 2);
});

test('a half-year review syncs whole: the copy written to last wins', () => {
  fresh();
  const a = deepClone(S()), b = deepClone(S());
  a.halfReviews = { '2026-H2': { wins: 'old', ratings: { Health: 2 }, at: 1 } };
  b.halfReviews = { '2026-H2': { ratings: { Health: 4 }, at: 2 }, '2026-H1': { wins: 'spring', at: 1 } };
  const m = mergeStates(a, b);
  assert.deepEqual(m.halfReviews['2026-H2'], { ratings: { Health: 4 }, at: 2 });   // a cleared answer stays cleared
  assert.equal(m.halfReviews['2026-H1'].wins, 'spring');
});

test('Master and Grand Master on the old default colours swap, so the top rank is gold; your own colours stay', () => {
  const old = defaultState();
  old.settings.ranks.find(r => r.name === 'Master').color = '#F5B544';
  old.settings.ranks.find(r => r.name === 'Grand Master').color = '#FF5D73';
  const n = normalize(deepClone(old)).settings.ranks;
  assert.equal(n.find(r => r.name === 'Master').color, '#FF5D73');
  assert.equal(n.find(r => r.name === 'Grand Master').color, '#F2C14C');
  old.settings.ranks.find(r => r.name === 'Master').color = '#123456';
  const mine = normalize(deepClone(old)).settings.ranks;
  assert.equal(mine.find(r => r.name === 'Master').color, '#123456');
  assert.equal(mine.find(r => r.name === 'Grand Master').color, '#FF5D73');
});

test('a task with a priority lands at the top of its band', () => {
  const col = s => s.split(',').map((p, i) => ({ id: 'c' + i, pri: p === '-' ? null : p }));
  assert.equal(E.priSlot(col('high,med,low'), 'high'), 0);
  assert.equal(E.priSlot(col('high,high,low,-'), 'med'), 2);
  assert.equal(E.priSlot(col('high,med,-,-'), 'low'), 2);
  assert.equal(E.priSlot(col('low,high,med'), 'high', 'c0'), 0);   // its own entry does not count
  assert.equal(E.priSlot([], 'med'), 0);
});

const measureSeed = st => {
  st.habits.push(habit('a', Y, { [T]: 'done' }), habit('b', Y, {}));
  st.cards.done.push({ id: 'c1', text: 'x', doneAt: T }, { id: 'c2', text: 'y', doneAt: T }, { id: 'c3', text: 'z', doneAt: Y });
  st.settings.targets = { hours: 6, tasks: 5 };
  st.days[T] = { efficacy: 80, sleep: { start: '23:30', end: '07:00', hrs: 7.5 } };
  st.days[Y] = { sleep: { start: '00:30', end: '07:00', hrs: 6.5 } };
};
const finiteAll = ms => ms.forEach(m => {
  assert.ok(m.share >= 0 && m.share <= 1, m.key);
  [m.today, m.yesterday, m.delta].forEach(v => assert.ok(v === null || Number.isFinite(v), m.key));
});

test('homeMeasures: six measures in order with everything on', () => {
  fresh(st => { measureSeed(st); st.settings.modules.mission = true; st.settings.modules.rank = true; });
  const ms = E.homeMeasures(T);
  assert.deepEqual(ms.map(m => m.key), ['habits', 'tasks', 'sleep', 'mission', 'level', 'efficacy']);
  assert.deepEqual(ms.map(m => m.tab), ['habits', 'board', null, null, null, null]);
  const by = k => ms.find(m => m.key === k);
  assert.equal(by('habits').shown, '1/2');
  assert.equal(by('tasks').shown, '2/5');
  assert.equal(by('tasks').delta, 1);
  assert.equal(by('efficacy').shown, '80%');
  assert.equal(by('efficacy').share, 0.8);
  assert.equal(by('sleep').shown, '7.5h');
  assert.equal(by('sleep').delta, 1);
  assert.equal(by('sleep').share, 7.5 / 8);
  finiteAll(ms);
});

test('homeMeasures: the sleep share follows the sleep need setting', () => {
  fresh(st => { measureSeed(st); st.settings.sleep.needH = 7.5; });
  assert.equal(E.homeMeasures(T).find(m => m.key === 'sleep').share, 1);
});

test('homeMeasures: mission and rank off drop their axes', () => {
  fresh(st => { measureSeed(st); st.settings.modules.mission = false; st.settings.modules.rank = false; });
  assert.deepEqual(E.homeMeasures(T).map(m => m.key), ['habits', 'tasks', 'sleep', 'efficacy']);
});

test('homeMeasures: empty dashboard gives zeros and dashes, never NaN', () => {
  fresh(st => { st.settings.modules.mission = true; st.settings.modules.rank = true; });
  const ms = E.homeMeasures(T), by = k => ms.find(m => m.key === k);
  assert.equal(by('habits').shown, '0/0');
  assert.equal(by('habits').share, 0);
  assert.equal(by('mission').shown, '-');
  assert.equal(by('efficacy').shown, '-');
  assert.equal(by('level').shown, '0');
  finiteAll(ms);
});

test("homeMeasures: delta is null when yesterday's efficacy is missing", () => {
  fresh(st => { measureSeed(st); });
  const e = E.homeMeasures(T).find(m => m.key === 'efficacy');
  assert.equal(e.today, 80);
  assert.equal(e.yesterday, null);
  assert.equal(e.delta, null);
});

test('dayLeft before, during and after the working day', () => {
  const w = { start: 540, end: 1260, total: 720 };
  assert.deepEqual(E.dayLeft(480, w), { figure: '1h 00m', label: 'until your day starts', title: 'Your day starts in 1h 00m' });
  assert.deepEqual(E.dayLeft(600, w), { figure: '11h 00m', label: 'left today', title: '11h 00m left of the 12h 00m you set' });
  assert.deepEqual(E.dayLeft(1300, w), { figure: '', label: 'Your day has ended', title: 'Your working day has ended' });
});

/* ── efficacy worked out from the day's tasks ── */
const card = (id, extra = {}) => ({ id, t: id, ...extra });
test('efficacy: 3 done of 5 is 60 percent', () => {
  const st = fresh(s => { s.cards.done = [card('a', { doneAt: T }), card('b', { doneAt: T }), card('c', { doneAt: T })]; s.cards.today = [card('d'), card('e')]; });
  assert.equal(E.autoEfficacy(st, T), 60);
  assert.deepEqual(E.efficacyCounts(st, T), { done: 3, open: 2 });
});
test('efficacy: a task added today and done counts once, and cleared tasks still count', () => {
  const st = fresh(s => { s.cards.done = [card('new', { doneAt: T })]; s.days[T] = { tasksArchived: 1 }; s.cards.today = [card('x')]; });
  assert.equal(E.autoEfficacy(st, T), 67);       // 2 done, 1 open
});
test('efficacy: nothing planned is null, and a past day cannot be worked out', () => {
  const st = fresh(s => { s.cards.done = [card('old', { doneAt: Y })]; });
  assert.equal(E.autoEfficacy(st, T), null);
  assert.equal(E.autoEfficacy(st, Y), null);
  assert.equal(E.efficacyCounts(st, Y).done, 1);
});
test('efficacy: a saved value wins everywhere, and only a saved value pays the logbook', () => {
  const st = fresh(s => { s.cards.done = [card('a', { doneAt: T })]; s.cards.today = [card('b')]; });
  assert.equal(E.efficacyOn(T), 50);
  assert.equal(E.logbook(T).efficacy, false);
  st.days[T] = { efficacy: 80 }; E.invalidate();
  assert.equal(E.efficacyOn(T), 80);
  assert.equal(E.logbook(T).efficacy, true);
  assert.equal(E.homeMeasures(T).find(m => m.key === 'efficacy').today, 80);
});

test('lock: Stop and Hide stay locked until the minimum has passed since the run started', () => {
  assert.equal(E.lockLeftMs(1000, 1000 + 38000, 90000), 52000);        // reopening later never resets it
  assert.equal(E.lockLeftMs(1000, 1000 + 89999, 90000), 1);
  assert.equal(E.lockLeftMs(1000, 1000 + 90000, 90000), 0);
  assert.equal(E.lockLeftMs(1000, 1000 + 500000, 90000), 0);
});

test('calendar marks: the saved list has no duplicates and holds at most 16', () => {
  assert.deepEqual(E.marksAdd(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(E.marksAdd(['a'], 'a'), ['a']);
  const full = Array.from({ length: E.MARKS_MAX }, (_, i) => `m${i}`);
  assert.equal(E.marksAdd(full, 'x'), full);
  assert.deepEqual(E.marksRemove(['a', 'b', 'a'], 'a'), ['b']);
});

/* ── track: activity order and drag between kinds ── */
const ids = list => list.map(x => x.id);
const kindOf = (layout, id) => layout.find(x => x.id === id).weight;
const orderedKind = (layout, kind) => layout.filter(x => x.weight === kind).sort((x, y) => x.order - y.order).map(x => x.id);
function trio() { return [activity('a1', 'deep'), activity('a2', 'deep'), activity('a3', 'tracked')]; }

test('moveActivity: a tile dropped in another kind takes that kind and lands at the index', () => {
  const list = trio();
  const out = E.moveActivity(list, 'a1', 'tracked', 0);
  assert.equal(kindOf(out, 'a1'), 'tracked');
  assert.deepEqual(orderedKind(out, 'tracked'), ['a1', 'a3']);
  assert.deepEqual(orderedKind(out, 'deep'), ['a2']);
});
test('moveActivity: reorders within a kind and the order is saved as 0..n-1', () => {
  const out = E.moveActivity(trio(), 'a2', 'deep', 0);
  assert.deepEqual(orderedKind(out, 'deep'), ['a2', 'a1']);
  assert.deepEqual(out.filter(x => x.weight === 'deep').map(x => x.order).sort(), [0, 1]);
});
test('moveActivity: a drop at the end of a kind appends', () => {
  const out = E.moveActivity(trio(), 'a1', 'deep', 5);
  assert.deepEqual(orderedKind(out, 'deep'), ['a2', 'a1']);
});
test('moveActivity: a drop into an empty kind starts it', () => {
  const out = E.moveActivity(trio(), 'a1', 'upkeep', 0);
  assert.deepEqual(orderedKind(out, 'upkeep'), ['a1']);
  assert.deepEqual(orderedKind(out, 'deep'), ['a2']);
});
test('moveActivity: dropping a tile where it already is changes nothing', () => {
  const list = trio();
  const out = E.moveActivity(list, 'a2', 'deep', 1);
  assert.deepEqual(out.map(x => [x.id, x.weight]), [['a1', 'deep'], ['a2', 'deep'], ['a3', 'tracked']]);
  assert.deepEqual(orderedKind(out, 'deep'), ['a1', 'a2']);
});
test('moveActivity: a break stays Tracked, as the Edit window keeps it', () => {
  const list = trio(); list[0].isEscape = true; list[0].weight = 'tracked';
  const out = E.moveActivity(list, 'a1', 'deep', 0);
  assert.equal(kindOf(out, 'a1'), 'tracked');
});
test('activitiesIn: activities without an order keep their list order, and come before ordered ones', () => {
  const list = [activity('a1', 'deep'), { ...activity('a2', 'deep'), order: 0 }, activity('a3', 'deep')];
  assert.deepEqual(ids(E.activitiesIn(list, 'deep')), ['a1', 'a3', 'a2']);
});
test('merge: a moved activity keeps its kind and order from the newer copy', () => {
  const [local, remote] = pair();
  local.activities.push({ ...activity('m', 'deep'), order: 0, _m: 100 });
  remote.activities.push({ ...activity('m', 'deep'), order: 0, _m: 100 });
  local.activities[0] = { ...local.activities[0], weight: 'upkeep', order: 3, _m: 200 };
  const m = mergeStates(local, remote, 'dev');
  const got = m.activities.find(a => a.id === 'm');
  assert.equal(got.weight, 'upkeep');
  assert.equal(got.order, 3);
});

test('three good things count for the logbook journal; mood alone does not', () => {
  fresh(st => { st.journal[T] = { g: 'Sun, a call, the gym' }; st.journal[Y] = { m: 4, e: 3 }; });
  assert.equal(E.logbook(T).journal, true);
  assert.equal(E.logbook(Y).journal, false);
  assert.equal(E.hasJournal({ w: '', l: ' x' }), true);
  assert.equal(E.hasJournal(undefined), false);
});
test('two devices answering different parts of the same week keep both', () => {
  const a = deepClone(defaultState()), b = deepClone(defaultState());
  a.weekRatings['2026-W51'] = { _w: 'Shipped it', Health: 4 }; a._rev = 5;
  b.weekRatings['2026-W51'] = { _one: 'Phone pass', Health: 2 }; b._rev = 4;
  const m = mergeStates(a, b);
  assert.deepEqual(m.weekRatings['2026-W51'], { _w: 'Shipped it', _one: 'Phone pass', Health: 4 });
});
test('review settings default in for an old backup', () => {
  const old = deepClone(defaultState()); delete old.settings.review;
  const st = normalize(old);
  assert.deepEqual(st.settings.review, { weekDay: 0, weekAt: '18:00', island: true });
});
test('goalUnits counts tasks, or the milestone itself when it has none', () => {
  assert.deepEqual(E.goalUnits({ milestones: [{ tasks: [{ done: true }, { done: false }] }, { done: true }] }), { tot: 3, done: 2, pct: 67 });
});

test('habit groups: missing means Unscheduled; the starter set and the bed routine', async () => {
  const { starterContent } = await import('../app/js/store.js');
  assert.equal(E.groupOf({}), 'none'); assert.equal(E.groupOf({ group: 'bed' }), 'bed'); assert.equal(E.groupOf({ group: 'x' }), 'none');
  const h = starterContent().habits;
  assert.deepEqual(h.map(x => [x.name, x.group]), [['Get morning sunlight', 'morning'], ['Move for 20 minutes', 'morning'], ['Plan tomorrow', 'evening'], ['Tidy up for 10 minutes', 'evening'], ['Screens off an hour before bed', 'bed'], ['Read a book', 'bed'], ['Drink 2 litres of water', 'none']]);
  assert.ok(h.every(x => x.id.startsWith('hab')));
  fresh(st => { st.habits = starterContent().habits; });
  assert.deepEqual(E.bedRoutine(T), ['Screens off an hour before bed', 'Read a book']);
  S().habits.find(x => x.name === 'Read a book').history[T] = 'done'; E.invalidate();
  assert.deepEqual(E.bedRoutine(T), ['Screens off an hour before bed']);
});

test('napActivity: found by id, created on request, fresh id after a tombstone', () => {
  fresh(() => {});
  assert.equal(E.napActivity(false), null);
  const a = E.napActivity(true);
  assert.equal(a.name, 'Nap'); assert.equal(a.id, slug('act', 'Nap')); assert.equal(a.isEscape, true);
  assert.equal(E.napActivity(true), a); assert.equal(S().activities.filter(x => x.name === 'Nap').length, 1);
  fresh(st => { st.tomb[slug('act', 'Nap')] = Date.now(); });
  assert.notEqual(E.napActivity(true).id, slug('act', 'Nap'));
});

test('a planned nap that ran long splits at the cap: the first part keeps plan nap, the rest does not', () => {
  fresh(() => {});
  const a = E.napActivity(true), start = Date.now() - 3 * 3600000, min = 60000;
  a.sessions.push({ date: T, start, end: start + 40 * min, dur: 40 * min, plan: 'nap' });
  assert.equal(E.splitSession(a.id, start, start + 30 * min), true);
  assert.equal(a.sessions.length, 2);
  assert.equal(a.sessions[0].plan, 'nap'); assert.equal(a.sessions[0].dur, 30 * min);
  assert.equal(a.sessions[1].plan, undefined); assert.equal(a.sessions[1].dur, 10 * min);
});
