/* Quick notes: they merge by id across devices, and a deletion beats an older edit. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeStates, mergeNotes, pruneNotes } from '../app/js/merge.js';

const DAY = 86400000;
const st = (notes, rev = 1) => ({ _rev: rev, _at: rev, profile: {}, columns: [], cards: {}, notes });

test('two devices add different notes: both are kept', () => {
  const m = mergeStates(st([{ id: 'a', t: 'one', at: 1 }]), st([{ id: 'b', t: 'two', at: 2 }]));
  assert.deepEqual(m.notes.map(n => n.id).sort(), ['a', 'b']);
});
test('the later edit of the same note wins', () => {
  const m = mergeNotes([{ id: 'a', t: 'old', at: 1 }], [{ id: 'a', t: 'new', at: 1, ed: 5 }]);
  assert.equal(m.length, 1); assert.equal(m[0].t, 'new');
});
test('a deletion beats an older edit', () => {
  const m = mergeNotes([{ id: 'a', t: 'x', at: 1, del: 9 }], [{ id: 'a', t: 'edited', at: 1, ed: 5 }]);
  assert.equal(m[0].del, 9);
});
test('a newer edit beats an older deletion', () => {
  const m = mergeNotes([{ id: 'a', t: 'x', at: 1, del: 3 }], [{ id: 'a', t: 'back', at: 1, ed: 8 }]);
  assert.equal(m[0].del, undefined); assert.equal(m[0].t, 'back');
});
test('an old state without notes merges and loads', () => {
  assert.deepEqual(mergeStates(st(undefined), st([{ id: 'a', t: 'x', at: 1 }])).notes.map(n => n.id), ['a']);
  assert.deepEqual(mergeStates(st(undefined), st(undefined, 2)).notes, []);
});
test('tombstones older than 30 days are pruned, live notes stay', () => {
  const now = Date.now();
  const out = pruneNotes([{ id: 'a', t: '', at: 1, del: now - 31 * DAY }, { id: 'b', t: '', at: 1, del: now - DAY }, { id: 'c', t: 'x', at: 1 }]);
  assert.deepEqual(out.map(n => n.id), ['b', 'c']);
});
