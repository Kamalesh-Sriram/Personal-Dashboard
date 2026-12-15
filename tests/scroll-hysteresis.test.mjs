import test from 'node:test';
import assert from 'node:assert/strict';
import { scrolledPast } from '../app/js/util.js';
import { defaultSettings } from '../app/js/store.js';

test('scrolledPast: tucks above 64px, comes back only below 16px', () => {
  assert.equal(scrolledPast(false, 64), false);
  assert.equal(scrolledPast(false, 65), true);
  assert.equal(scrolledPast(true, 16), true);
  assert.equal(scrolledPast(true, 15), false);
});
test('scrolledPast: crawling across 0..100 and back flips once each way', () => {
  let on = false, flips = 0;
  const walk = y => { const n = scrolledPast(on, y); if (n !== on) flips++; on = n; };
  for (let y = 0; y <= 100; y += 2) walk(y);
  for (let y = 100; y >= 0; y -= 2) walk(y);
  for (let y = 0; y <= 100; y += 3) { walk(y); walk(y - 1); }   // jitter by a pixel: still no flapping inside the band
  assert.equal(flips, 3);
});
test('panel opacity starts at 100%', () => { assert.equal(defaultSettings().bg.glass, 100); });
