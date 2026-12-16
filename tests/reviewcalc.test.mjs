import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests, S } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { today, addDays, parseYmd } from '../app/js/util.js';
import { weekKey, weekRange, weekShift, fmtRange, halfOf, halfShift, halfRange, halfDue, halfDefault, spokenDur, num, ordinal, clause, stepsFor, setAnswer, firstOpenStep, weekRatingAvg, lastWheel, recallFor, dueReviews, reviewOffer, markOffered, weekRatingTrend, dayLog, periodStats } from '../app/js/reviewcalc.js';

const T = today(), Y = addDays(T, -1);
const at = (date, h, m = 0) => parseYmd(date).getTime() + (h * 60 + m) * 60000;
const activity = (id) => ({ id, name: id, emoji: '', color: '#2BD4F0', weight: 'deep', isEscape: false, isRunning: false, lastStart: 0, sessions: [] });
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

test('day steps: fix check only when yesterday has an open fix; mood and energy are one screen', () => {
  fresh(st => { st.journal[Y] = { f: 'Lights out by 23:15.' }; st.settings.modules.mission = false; });
  assert.deepEqual(stepsFor('day', T).map(s => s.k), ['fd', 'me', 'g', 'l', 'f']);
  assert.equal(stepsFor('day', T)[0].ask, 'Yesterday you said: Lights out by 23:15. Did you do it?');
  setAnswer('day', T, 'fd', 1);
  assert.equal(S().journal[Y].fd, 1);
  assert.deepEqual(stepsFor('day', T).map(s => s.k), ['me', 'g', 'l', 'f']);
});
test('setAnswer writes one field and keeps the rest; empty deletes only that key', () => {
  fresh(st => { st.journal[T] = { w: 'Good start', sm: 30, x: 'unknown field' }; });
  setAnswer('day', T, 'm', 4); setAnswer('day', T, 'g', '  Sun  ');
  setAnswer('day', T, 'w', '');
  assert.deepEqual(S().journal[T], { sm: 30, x: 'unknown field', m: 4, g: 'Sun' });
  assert.equal(setAnswer('day', T, 'm', 4), false);
});
test('a fresh state: no numbers, so no number beats', () => {
  fresh();
  assert.equal(stepsFor('day', T).find(s => s.k === 'me').beat, '');
  assert.equal(stepsFor('week', weekKey(T)).find(s => s.k === 'ratings').beat, 'This is your first week, so there are no numbers yet.');
  assert.equal(firstOpenStep('day', T), 0);
});
test('day beat says focus, tasks and the Shadow in words', () => {
  fresh(st => {
    st.activities.push(activity('work'));
    st.activities[0].sessions.push({ date: T, start: at(T, 8), end: at(T, 10, 10), dur: 130 * 60000, eff: 1 });
    for (let i = 0; i < 5; i++) st.cards.done.push({ id: 'c' + i, title: 't' + i, doneAt: T });
    for (let i = 0; i < 5; i++) st.cards.done.push({ id: 'y' + i, title: 'y' + i, doneAt: Y });
    st.game.days[Y] = { x: 40, s: 52, v: 'L' };
  });
  assert.equal(stepsFor('day', Y).find(s => s.k === 'me').beat, 'You finished five tasks yesterday. The Shadow was 12 XP ahead.');
  const old = addDays(T, -3);
  S().cards.done.push({ id: 'o', title: 'o', doneAt: old }); S().game.days[old] = { x: 50, s: 40, v: 'W' }; E.invalidate();
  const wd = parseYmd(old).toLocaleDateString('en-GB', { weekday: 'long' });
  assert.equal(stepsFor('day', old).find(s => s.k === 'me').beat, 'You finished one task on ' + wd + '. You beat the Shadow by 10 XP.');
  assert.match(stepsFor('day', T).find(s => s.k === 'me').beat, /^You locked in 2 hours and 10 minutes today and finished five tasks\./);
});
test('week steps: one thing check, monthly wheel, goal steps', () => {
  fresh(st => {
    st.weekRatings['2026-W49'] = { _one: 'Finish the phone pass' };
    st.goals = [{ id: 'g1', name: 'Thesis', milestones: [{ tasks: [{ done: true }, { done: false }] }] }, { id: 'g2', name: 'Gym', milestones: [{ done: false }] }];
  });
  assert.deepEqual(stepsFor('week', '2026-W50').map(s => s.k), ['_done', 'ratings', '_w', '_l', '_note', '_gs:g1', '_gs:g2', '_one']);
  assert.ok(stepsFor('week', '2026-W49').some(s => s.k === '_wheel'));
  assert.equal(stepsFor('week', '2026-W50').find(s => s.k === '_gs:g1').beat, 'Thesis is at 50 percent.');
  setAnswer('week', '2026-W50', '_done', 'part');
  assert.equal(S().weekRatings['2026-W49']._done, 'part');
});
test('underscore keys never count as ratings', () => {
  assert.equal(weekRatingAvg({ Health: 4, Sleep: 2, _w: 'x', _wheel: { Money: 5 }, _gs: {}, Gone: 0 }), 3);
  assert.equal(weekRatingAvg({ _w: 'x' }), null);
});
test('lastWheel takes the newest of monthly wheels and half-years', () => {
  fresh(st => { st.halfReviews['2026-H1'] = { ratings: { Health: 2 } }; st.weekRatings['2026-W45'] = { _wheel: { Health: 4 } }; });
  assert.deepEqual(lastWheel('2026-12-20'), { marks: { Health: 4 }, from: 'week' });
  assert.deepEqual(lastWheel('2026-07-10'), { marks: { Health: 2 }, from: 'half' });
});
test('recall is the same question last time', () => {
  fresh(st => { st.journal[Y] = { l: 'Started late after the gym.' }; });
  assert.deepEqual(recallFor('day', T, 'l'), { label: 'Yesterday', text: 'Started late after the gym.' });
  assert.equal(recallFor('day', T, 'g'), null);
});

test('week due from Sunday 18:00, last week due until Monday noon, late day end respected', () => {
  fresh(st => { st.settings.review = { weekDay: 0, weekAt: '18:00', island: true }; });
  assert.equal(dueReviews({ date: '2026-12-20', min: 17 * 60 }).week, null);
  assert.equal(dueReviews({ date: '2026-12-20', min: 18 * 60 }).week, '2026-W51');
  assert.equal(dueReviews({ date: '2026-12-21', min: 11 * 60 }).week, '2026-W51');
  assert.equal(dueReviews({ date: '2026-12-21', min: 12 * 60 }).week, null);
  assert.equal(dueReviews({ date: '2026-12-20', min: 1440 + 90 }).week, '2026-W51');
  setAnswer('week', '2026-W51', '_w', 'Shipped it');
  assert.equal(dueReviews({ date: '2026-12-20', min: 19 * 60 }).week, null);
});
test('a Friday review day stays due over the weekend', () => {
  fresh(st => { st.settings.review.weekDay = 5; });
  assert.equal(dueReviews({ date: '2026-12-19', min: 600 }).week, '2026-W51');
});
test('the island offers each review once, and not when switched off', () => {
  fresh(st => { st.settings.notify.debriefAt = '21:30'; });
  const now = { date: '2026-12-16', min: 21 * 60 + 40 };
  assert.deepEqual(reviewOffer(now, '21:40'), { scale: 'day', key: '2026-12-16', text: 'It is 21:40. Want to close the day? It takes two minutes.' });
  markOffered('day', '2026-12-16');
  assert.equal(reviewOffer(now, '21:40'), null);
  S().settings.review.island = false; S().game.notif.reviewDay = null;
  assert.equal(reviewOffer(now, '21:40'), null);
});
test('week numbers cover the week and compare it with the week before; days after today are future', () => {
  const k = weekShift(weekKey(T), -1), mon = weekRange(k).from, pm = addDays(mon, -7);
  fresh(st => {
    st.activities.push(activity('work'));
    const s = st.activities[0].sessions, add = (d, mins) => s.push({ date: d, start: at(d, 9), end: at(d, 9) + mins * 60000, dur: mins * 60000, eff: 1 });
    add(mon, 60); add(addDays(mon, 1), 30); add(pm, 30); add(addDays(pm, 1), 30);
  });
  const x = periodStats('week', k);
  assert.equal(x.days.length, 7);
  assert.equal(x.focus, 90 * 60000); assert.equal(x.prevFocus, 60 * 60000);
  assert.equal(x.days.some(d => d.future), false);
  assert.equal(periodStats('week', weekKey(T)).days.filter(d => d.future).length, 6 - ((new Date().getDay() + 6) % 7));
});
test('rating trend skips underscore keys and keeps names answered in old weeks', () => {
  fresh(st => { st.settings.ratings = ['Health']; st.weekRatings['2026-W50'] = { Health: 3, Old: 2, _w: 'x', _wheel: { Money: 5 } }; });
  const t = weekRatingTrend('2026-W51', 2);
  assert.deepEqual(t.keys, ['2026-W50', '2026-W51']);
  assert.deepEqual(t.series, [{ name: 'Health', values: [3, null] }, { name: 'Old', values: [2, null] }]);
});
test('day log: only sections with data, in order', () => {
  fresh(st => { st.journal[Y] = { w: 'Early start', m: 4, f: 'Gym first', fd: 1 }; st.days[Y] = { sleep: { start: '23:40', end: '07:05', hrs: 7.4 }, tasksArchived: 3 }; st.notes = [{ id: 'n1', t: 'Idea', at: parseYmd(Y).getTime() + 3600e3 * 10 }, { id: 'n2', t: 'Gone', at: parseYmd(Y).getTime() + 3600e3 * 11, del: 1 }]; });
  const log = dayLog(Y, { txs: [{ d: Y, n: 'Albert Heijn', a: -12.5 }] });
  assert.deepEqual(log.sections.map(s => s.k), ['numbers', 'tasks', 'sleep', 'journal', 'notes', 'money']);
  assert.deepEqual(log.sections.find(s => s.k === 'journal').items.map(i => i.label), ['Mood', 'What went right', 'The fix for tomorrow', 'The next day']);
  assert.deepEqual(log.sections.find(s => s.k === 'notes').items.map(i => i.t), ['Idea']);
  assert.deepEqual(dayLog(addDays(T, -400)).sections, []);
});
