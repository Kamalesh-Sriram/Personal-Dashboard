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

/* ── the channel markup (Task 2) ── */
import { channelHtml } from '../app/js/channel.js';
const LINES = [
  { at: 1000, kind: 'morning', text: 'First <b>bold</b> line' },
  { at: 2000, kind: 'behind', text: 'Second line' }
];
test('channelHtml escapes markup in a line and in the name', () => {
  const h = channelHtml({ lines: LINES, latestKind: 'morning', expanded: false, name: '<i>Rival</i>' });
  assert.ok(!h.includes('<b>bold'));
  assert.ok(h.includes('&lt;b&gt;bold&lt;/b&gt;'));
  assert.ok(!h.includes('<i>Rival'));
});
test('channelHtml collapsed shows only the line for the current situation', () => {
  const h = channelHtml({ lines: LINES, latestKind: 'morning', expanded: false, name: 'Shadow' });
  assert.ok(h.includes('First'));
  assert.ok(!h.includes('Second line'));
  assert.ok(h.includes('aria-expanded="false"'));
});
test('channelHtml expanded shows all of today, oldest first, current one not dimmed', () => {
  const h = channelHtml({ lines: LINES, latestKind: 'behind', expanded: true, name: 'Shadow' });
  assert.ok(h.indexOf('First') < h.indexOf('Second line'));
  assert.equal((h.match(/class="ops-l old"/g) || []).length, 1);
  assert.ok(h.includes('aria-expanded="true"'));
});
test('channelHtml draws nothing when there is no line to show', () => {
  assert.equal(channelHtml({ lines: [], latestKind: 'idle', expanded: false, name: 'Shadow' }), '');
});

test('merge: a day whose saved efficacy was cleared (null) stays cleared, a deleted key would bring the old value back', () => {
  const mk = (rev, day) => { const s = defaultState(); s._rev = rev; s.days[T] = day; return s; };
  const remote = mk(1, { efficacy: 80 });
  assert.equal(mergeStates(mk(2, { efficacy: null }), remote).days[T].efficacy, null);
  assert.equal(mergeStates(mk(2, {}), remote).days[T].efficacy, 80);     // why the key must be set to null, not deleted
});
