/* Sub tasks on goal tasks: add, tick and remove. Ticking one never completes its task. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests } from '../app/js/store.js';
import * as E from '../app/js/engine.js';

test('goal sub tasks add, tick and remove, and never complete the task', () => {
  const st = _setStateForTests(defaultState());
  const t = { id: 'task1', name: 'Write brief', done: false };
  st.goals.push({ id: 'g1', name: 'Goal', milestones: [{ id: 'm1', name: 'Milestone', done: false, tasks: [t] }] });

  assert.equal(E.addGoalSub(t, '   '), null, 'blank text adds nothing');
  assert.equal(t.subs, undefined);

  const a = E.addGoalSub(t, '  Draft intro ');
  const b = E.addGoalSub(t, 'Send');
  assert.equal(a.t, 'Draft intro');
  assert.equal(a.done, false);
  assert.equal(t.subs.length, 2);

  assert.equal(E.toggleGoalSub(t, a.id), true);
  assert.equal(t.subs[0].done, true);
  assert.equal(E.toggleGoalSub(t, 'missing'), false);
  assert.equal(t.done, false, 'ticking every sub task leaves the task open');
  assert.equal(E.findGoalTask('task1').t, t, 'the task is still found by id');

  E.removeGoalSub(t, a.id);
  assert.deepEqual(t.subs.map(s => s.id), [b.id]);
});
