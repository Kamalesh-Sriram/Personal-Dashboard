import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaugeModel, partRows, roadModel, weekModel, mixHex, rankGrad, level100Line } from '../app/js/levelcalc.js';

const ranks = [{ name: 'A', lv: 1, color: '#9aa7b4' }, { name: 'B', lv: 6, color: '#4ade80' }, { name: 'C', lv: 16, color: '#38bdf8' }];

test('level 100 forecast: months under a year, years from 365 days, hidden with no rate', () => {
  assert.equal(level100Line(1000, 0), ''); assert.equal(level100Line(1000, -5), ''); assert.equal(level100Line(0, 10), '');
  assert.match(level100Line(100, 10), /<b>1<\/b> month\./);
  assert.match(level100Line(3000, 10), /<b>10<\/b> months\./);   // 300 days
  assert.match(level100Line(10 * 365 * 2.3, 10), /<b>2\.3<\/b> years\./);
  assert.match(level100Line(365 * 10, 10), /<b>1<\/b> year\./);
  assert.match(level100Line(100, 10), /^<p class="lw-eta">At this rate you'll reach level 100 in /);
});

test('gauge: lit count follows pct, tip is the last lit bar, colours run current to next', () => {
  const g = gaugeModel({ pct: 50, from: 6, to: 15, level: 9 }, '#000000', '#ffffff');
  assert.equal(g.bars.length, 60); assert.equal(g.lit, 30);
  assert.equal(g.bars.filter(b => b.on).length, 30); assert.ok(g.bars[29].tip && !g.bars[30].on);
  assert.equal(g.bars[0].color, 'rgb(0,0,0)'); assert.notEqual(g.bars[29].color, g.bars[0].color);
  assert.equal(g.bars[29].color, 'rgb(255,255,255)');   // the colours run along the lit sweep, so the tip reaches the next rank's colour
  assert.deepEqual(g.dots.map(d => d.state), ['kept', 'kept', 'kept', 'now', 'next', 'next', 'next', 'next', 'next', 'next']);
});
test('gauge: the top rank keeps its own colour throughout', () => {
  const g = gaugeModel({ pct: 100, from: 76, to: 100, level: 100 }, '#f2c14c', null);
  assert.equal(g.lit, 60); assert.ok(g.bars.every(b => b.color === mixHex('#f2c14c', '#f2c14c', 0)));
  assert.equal(g.dots.length, 25); assert.equal(g.dots.at(-1).state, 'now');
});
test('parts: zeros dropped, largest first by absolute value, negatives flagged', () => {
  const rows = partRows({ mission: 10, habits: 0, deep: -30, tasks: 20 }, [['mission', 'Mission'], ['habits', 'Habits'], ['deep', 'Deep'], ['tasks', 'Tasks']]);
  assert.deepEqual(rows.map(r => r.key), ['deep', 'tasks', 'mission']);
  assert.ok(rows[0].neg && rows[0].share === 1 && rows[2].share === 1 / 3);
  assert.deepEqual(partRows({}, [['mission', 'M']]), []);
});
test('road: states, levels and the lit line position, with default and custom ranks', () => {
  let r = roadModel(ranks, 10, 100);
  assert.deepEqual(r.items.map(x => x.state), ['past', 'on', 'next']);
  assert.deepEqual(r.items.map(x => [x.lo, x.hi]), [[1, 5], [6, 15], [16, 100]]);
  assert.equal(r.n, 3); assert.ok(Math.abs(r.b - (1 + .5 + .4) / 3 * 100) < 1e-9); assert.ok(Math.abs(r.a - 100 / 6) < 1e-9);
  r = roadModel([{ lv: 20 }, { lv: 1 }], 1, 100);   // unsorted custom ranks are sorted; level 1 is the start of the first
  assert.deepEqual(r.items.map(x => x.lo), [1, 20]); assert.equal(r.items[0].state, 'on');
  assert.equal(roadModel(ranks, 100, 100).items[2].state, 'on');
});
test('week: seven days, trailing average over days that have a figure', () => {
  const add = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const days = [{ d: '2026-01-05', total: 10 }, { d: '2026-01-06', total: 30 }, { d: '2026-01-07', total: -5 }];
  const w = weekModel(days, '2026-01-07', add);
  assert.equal(w.week.length, 7); assert.ok(w.week[6].today);
  assert.equal(w.week[0].v, null); assert.equal(w.week[5].avg, 20); assert.equal(w.week[6].avg, 35 / 3);
  assert.equal(w.lo, -5); assert.ok(w.hi > 30);
});

test('rankGrad: every default rank has its pair, case does not matter', () => {
  const want = { '#9AA7B4': ['#B7C4D8', '#5A67A8', '#F2B24C'], '#4ADE80': ['#4ADE80', '#0E9F8E', '#F2B24C'], '#38BDF8': ['#38BDF8', '#5B4BF5', '#F2B24C'],
    '#A78BFA': ['#A78BFA', '#C935B4', '#F2C14C'], '#FF5D73': ['#FF6A5C', '#C41E3A', '#F2C14C'], '#F2C14C': ['#F7D774', '#C08A1E', '#38BDF8'] };   // as on main
  for (const [k, [c1, c2, ln]] of Object.entries(want)) { assert.deepEqual(rankGrad(k), { c1, c2, ln }); assert.deepEqual(rankGrad(k.toLowerCase()), { c1, c2, ln }); }
});
test('rankGrad: a colour of your own keeps its first stop and gets a derived second; a bad value falls back', () => {
  const g = rankGrad('#E11D48');
  assert.equal(g.c1, '#e11d48'); assert.match(g.c2, /^#[0-9A-F]{6}$/);
  assert.match(rankGrad('#808080').c2, /^#[0-9A-F]{6}$/);
  for (const bad of ['red', '#12', '', null, undefined, 5]) assert.deepEqual(rankGrad(bad), { c1: '#38BDF8', c2: '#5B4BF5', ln: '#F2B24C' });
});
