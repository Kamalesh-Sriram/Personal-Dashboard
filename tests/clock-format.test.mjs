/* Clock times: 24-hour by default, 12-hour as "h:mm AM" (the top-bar style). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtClock, fmtMinOfDay } from '../app/js/util.js';

test('fmtMinOfDay: 24-hour and 12-hour', () => {
  assert.equal(fmtMinOfDay(5, true), '00:05');
  assert.equal(fmtMinOfDay(5, false), '12:05 AM');
  assert.equal(fmtMinOfDay(13 * 60 + 30, false), '1:30 PM');
  assert.equal(fmtMinOfDay(12 * 60, false), '12:00 PM');
  assert.equal(fmtMinOfDay(23 * 60 + 59, false), '11:59 PM');
});

test('fmtClock: local time, 24-hour and 12-hour', () => {
  const at = (h, m) => new Date(2026, 0, 1, h, m).getTime();
  assert.equal(fmtClock(at(0, 5), true), '00:05');
  assert.equal(fmtClock(at(0, 5), false), '12:05 AM');
  assert.equal(fmtClock(at(13, 30), false), '1:30 PM');
  assert.equal(fmtClock(at(9, 7)), '09:07');
});
