/* Ops channel: say() and today's voice log. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests, S } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { mergeStates } from '../app/js/merge.js';
import { today, addDays } from '../app/js/util.js';

const T = today(), Y = addDays(T, -1);
function fresh() {
  const st = _setStateForTests(defaultState());
  st.profile.onboarded = true;
  E.invalidate();
  return st;
}

test('say returns the same line all day for a situation', () => {
  fresh();
  const a = E.say('morning'), b = E.say('morning');
  assert.ok(a);
  assert.equal(a, b);
  assert.equal(S().game.voiceLog.lines.length, 1);
});

test('say appends a new situation, oldest first', () => {
  fresh();
  E.say('morning'); E.say('night');
  const l = E.todayLines();
  assert.deepEqual(l.map(x => x.kind), ['morning', 'night']);
  assert.ok(l[0].at <= l[1].at);
});

test('a new day starts an empty log', () => {
  fresh().game.voiceLog = { date: Y, lines: [{ at: 1, kind: 'morning', text: 'old' }] };
  assert.deepEqual(E.todayLines(), []);
  E.say('morning');
  assert.equal(S().game.voiceLog.date, T);
  assert.equal(S().game.voiceLog.lines.length, 1);
  assert.notEqual(S().game.voiceLog.lines[0].text, 'old');
});

test('say returns nothing when the voice is off', () => {
  fresh().settings.shadow.voice = 'off';
  assert.equal(E.say('morning'), '');
  assert.equal(S().game.voiceLog, null);
});

test('merge keeps one line per situation, the earliest', () => {
  const mk = lines => { const s = defaultState(); s.game.voiceLog = { date: T, lines }; return s; };
  const a = mk([{ at: 200, kind: 'morning', text: 'late' }, { at: 300, kind: 'night', text: 'n' }]);
  const b = mk([{ at: 100, kind: 'morning', text: 'early' }]);
  const m = mergeStates(a, b);
  assert.deepEqual(m.game.voiceLog.lines.map(x => x.text), ['early', 'n']);
});

test('merge: a later-dated log beats an earlier one, either way round', () => {
  const mk = date => { const s = defaultState(); s.game.voiceLog = { date, lines: [{ at: 1, kind: 'morning', text: date }] }; return s; };
  assert.equal(mergeStates(mk(Y), mk(T)).game.voiceLog.date, T);
  assert.equal(mergeStates(mk(T), mk(Y)).game.voiceLog.date, T);
  const none = defaultState();
  assert.equal(mergeStates(none, mk(Y)).game.voiceLog.date, Y);
  assert.equal(mergeStates(mk(Y), none).game.voiceLog.date, Y);
});
