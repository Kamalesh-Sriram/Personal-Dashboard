import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldHtml } from '../app/js/focusfield.js';

test('fieldHtml is unchanged without options, and ambient has no label or role', () => {
  assert.equal(fieldHtml(.5, 6, false, 'Focus today'), '<div class="ff" data-pct="0.5000" data-goal="6" data-live="0" role="img" aria-label="Focus today"><canvas class="ff-cv" aria-hidden="true"></canvas></div>');
  const a = fieldHtml(1, 4, false, '', { ambient: true });
  assert.match(a, /data-ambient="1"/); assert.doesNotMatch(a, /role=|aria-label=/);
});

test('the night tone is opt-in and only adds a data-tone attribute', () => {
  assert.match(fieldHtml(.5, 8, false, '', { tone: 'night' }), /data-tone="night"/);
  assert.doesNotMatch(fieldHtml(.5, 8, false, 'x'), /data-tone/);
});
