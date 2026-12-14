import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlinePath } from '../app/js/stripline.js';

test('outlinePath: no strip height gives the bar line; a strip turns down, round and back up', () => {
  assert.equal(outlinePath(1000, 60, 300, 700, 60), 'M0 60H1000');
  assert.equal(outlinePath(1000, 60, 300, 700, 90), 'M0 60H300V80A10 10 0 0 0 310 90H690A10 10 0 0 0 700 80V60H1000');
  assert.match(outlinePath(1000, 60, 300, 700, 64), /A4 4 0 0 0/);   // the corner shrinks as the strip tucks, so the line flattens smoothly
});
