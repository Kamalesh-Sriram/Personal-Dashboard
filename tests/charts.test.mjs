/* Home chart builders: pure strings, no DOM.  npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundTop, duelDial, radarChart, monthDots, weekColumns } from '../app/js/charts.js';

const dial = (o = {}) => duelDial({ you: 80, shadow: 100, pace: 60, dayFrac: 0.5, ...o });
const lit = s => (s.match(/class="gt"[^>]*>(.*?)<\/g>/)[1].match(/<line/g) || []).length;

test('duelDial is a pure function of its inputs', () => {
  assert.equal(dial(), dial());
});
test('duelDial lights 60 * dayFrac bars and none when dayFrac is negative or NaN', () => {
  assert.equal(lit(dial({ dayFrac: 0.5 })), 31);       // bars 0..30
  assert.equal(lit(dial({ dayFrac: 0 })), 1);          // i <= 0: the first bar, per the formula
  assert.equal(lit(dial({ dayFrac: -1 })), 0);
  assert.equal(lit(dial({ dayFrac: NaN })), 0);
  assert.ok(!dial({ dayFrac: NaN }).includes('NaN'));
});
test('duelDial without the Shadow has no rival arc', () => {
  assert.ok(dial().includes('--dial-rival'));
  assert.ok(!dial({ showShadow: false }).includes('--dial-rival'));
});
test('duelDial keeps the theme gradient on the XP arc, behind or not; blue only on a rest day', () => {
  assert.match(dial({ rest: true }), /class="xparc"[^>]*stroke="var\(--info\)"/);
  assert.match(dial({ you: 40, pace: 60, id: 'b' }), /class="xparc"[^>]*stroke="url\(#ab\)"/);
  assert.match(dial({ you: 80, pace: 60, id: 'q' }), /class="xparc"[^>]*stroke="url\(#aq\)"/);
});

test('duelDial draws each arc as the full sweep with its value in --v, so a change can transition', () => {
  const s = dial({ you: 59, shadow: 100, pace: 30 });   // scale = 118
  const v = c => +s.match(new RegExp(`class="${c}[^"]*"[^>]*style="--v:([\\d.]+)"`))[1];
  assert.equal(v('xparc'), 0.5);
  assert.equal(v('rvarc'), 0.2542);
  assert.equal(+s.match(/class="notch"[^>]*style="--v:([\d.]+)"/)[1], 0.8475);
  assert.match(s, /class="xparc"[^>]*pathLength="1" d="M[^"]*A108 108 0 1 1/);   // the whole 270 degrees every time
  assert.match(dial({ you: 0 }), /class="xparc z"/);   // nothing earned: kept in the DOM, hidden
});

const nums = d => d.match(/-?\d+(\.\d+)?/g).map(Number);
const curve = s => { const d = s.match(/class="rad-you" d="([^"]+)"/)[1]; return nums(d); };
test('radarChart keeps the curve off the hub', () => {
  const m = v => Array.from({ length: 6 }, (_, i) => ({ key: 'k' + i, label: 'L' + i, share: v }));
  for (const [v, test] of [[0, r => r >= 32 - 0.01], [1, r => r <= 96 + 0.01]]) {
    const n = curve(radarChart(m(v)));
    // on-curve points: the start, then every third pair after each C's two controls
    const pts = [[n[0], n[1]]];
    for (let i = 2; i + 5 < n.length; i += 6) pts.push([n[i + 4], n[i + 5]]);
    assert.equal(pts.length, 7);
    pts.forEach(([x, y]) => assert.ok(test(Math.hypot(x - 150, y - 136)), `${v}: ${x},${y}`));
  }
});
test('radarChart returns nothing for fewer than three measures', () => {
  assert.equal(radarChart([{ label: 'a', share: 1 }, { label: 'b', share: 1 }]), '');
});

const board = (month, firstWd, n, over = {}) => ({ month, days: Array.from({ length: n }, (_, i) => ({ date: `${month}-${String(i + 1).padStart(2, '0')}`, v: over[i + 1] ?? '' })) });
test('monthDots starts on the right weekday', () => {
  const html = monthDots(board('2026-12', 2, 31), { xpOf: () => 0, today: '2026-12-13' });
  const cells = html.match(/<span class="cc[^>]*>[^<]*(<i>.*?<\/i>)?<\/span>/g);
  assert.match(cells[0], /cc out[^>]*>29</);
  assert.match(cells[1], /cc out[^>]*>30</);
  assert.equal(cells.length % 7, 0);
  // 2026-02 starts on a Sunday and has 28 days: no filler at all
  assert.ok(!monthDots(board('2026-02', 0, 28), { xpOf: () => 0, today: '2026-02-10' }).includes('cc out'));
});
test('monthDots sizes', () => {
  const xp = { '2026-12-01': 135, '2026-12-02': 67.5 };
  const html = monthDots(board('2026-12', 2, 31, { 1: 'W', 2: 'L', 3: 'R', 4: '-' }), { xpOf: d => xp[d] ?? NaN, today: '2026-12-13' });
  assert.match(html, /cc W" style="--s:20px;--t:0ms"[^>]*title="1 Dec: won, 135 XP"/);   // the best day of the month
  assert.match(html, /cc L" style="--s:14px;--t:22ms"/);                                   // half of the best (13.5 rounds up)
  assert.match(html, /cc F" style="--s:4px;--t:66ms"/);     // unscored past day counts as future
  assert.match(html, /cc R" style="--s:10px;--t:44ms"[^>]*title="3 Dec: rest day"/);
  assert.ok(!html.includes('NaN') && !html.includes('--s:-'));
  const zero = monthDots(board('2026-12', 2, 31, { 1: 'W' }), { xpOf: () => 0, today: '2026-12-13' });
  assert.match(zero, /cc W" style="--s:7px/);
  assert.ok(!zero.includes('NaN'));
  // the scale is the month's own: a month whose best day is 40 XP draws that day at 20px
  assert.match(monthDots(board('2026-12', 2, 31, { 1: 'W' }), { xpOf: () => 40, today: '2026-12-13' }), /cc W" style="--s:20px/);
});

test('monthDots: the days up to today light in date order, the ring round today last, later days only fade', () => {
  const at = (html, d) => html.match(new RegExp(`style="([^"]*)" title="${d} Dec`))[1];
  const html = monthDots(board('2026-12', 2, 31, { 12: 'W', 13: 'T' }), { xpOf: () => 0, today: '2026-12-13' });
  assert.equal(at(html, 1), '--s:4px;--t:0ms');
  assert.equal(at(html, 12), '--s:7px;--t:242ms');                               // 11 steps of 22ms
  assert.equal(at(html, 13), '--s:7px;--t:442ms');                               // today: 200ms after the day before it
  assert.equal(at(html, 14), '--s:4px');                                         // a later day has no light-up time
  assert.ok(html.includes('<circle') && !html.includes('--w'));
  // a full month never runs long: the last day starts by 420ms and today's ring by 620ms
  const late = monthDots(board('2026-12', 2, 31, { 31: 'T' }), { xpOf: () => 0, today: '2026-12-31' });
  assert.equal(at(late, 30), '--s:4px;--t:420ms');
  assert.equal(at(late, 31), '--s:7px;--t:620ms');
  assert.ok(!monthDots(board('2026-12', 2, 31), { xpOf: () => 0, today: '2025-01-01' }).includes('<circle'));
});

test('weekColumns never divides by zero', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ d: `2026-12-0${i + 1}`, x: 0, s: 0, v: '' }));
  const html = weekColumns(rows, { showShadow: true });
  assert.ok(!/NaN|Infinity/.test(html));
  assert.match(html, /height:2%/);
});

test('duelDial draws no particles before any bar is lit, and spreads them once some are', () => {
  const parts = s => (s.match(/class="parts"[^>]*>(.*?)<\/g>/)[1].match(/<circle/g) || []).length;
  for (const f of [-1, 0, NaN]) assert.equal(parts(dial({ dayFrac: f })), 0);
  const xs = new Set((dial({ dayFrac: 0.5 }).match(/class="parts"[^>]*>(.*?)<\/g>/)[1].match(/cx="[^"]+"/g)));
  assert.ok(parts(dial({ dayFrac: 0.5 })) === 70 && xs.size > 20);
});

test('roundTop rounds the free end only: top corners for a bar standing up, bottom for one hanging down', () => {
  assert.equal(roundTop(0, 10, 28, 40, 4), 'M0 50V14Q0 10 4 10H24Q28 10 28 14V50Z');
  assert.equal(roundTop(0, 10, 28, 40, 4, true), 'M0 10H28V46Q28 50 24 50H4Q0 50 0 46Z');
  assert.match(roundTop(0, 0, 28, 2, 4), /V2Z$/);   // a stub shorter than the radius: the radius shrinks to fit
});

test('duelDial: the XP gradient is cyan-blue, the accent, then hot pink, by hue from the theme, edge to edge', () => {
  const m = dial({ id: 'h' }).match(/<linearGradient id="ah" x1="0" y1="0" x2="1" y2="0">(.*?)<\/linearGradient>/);
  assert.ok(m);
  assert.equal((m[1].match(/<stop/g) || []).length, 3);
  assert.match(m[1], /offset="0" style="stop-color:oklch\(from var\(--accent\) \.82 \.14 calc\(h - 80\)\)"/);
  assert.match(m[1], /offset="\.5" style="stop-color:var\(--accent\)"/);
  assert.match(m[1], /offset="1" style="stop-color:oklch\(from var\(--accent\) \.70 \.25 calc\(h \+ 60\)\)"/);
});
