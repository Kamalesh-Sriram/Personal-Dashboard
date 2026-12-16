/* The orb's sentences and the spring behind the timer window. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import { today, addDays } from '../app/js/util.js';
import { buildMessages, gather, quiet, msgLifeMs } from '../app/js/assistant.js';
import { springAt, springEase, paletteFrom, env } from '../app/js/orb.js';

const T = '2026-12-14';
const base = { today: T, task: null, late: [], habitsLeft: [], shadow: null, taskXp: 20 };
const texts = f => buildMessages(f).map(m => m.text);

test('no message when nothing applies', () => assert.deepEqual(buildMessages(base), []));

test('the next task names itself and its due date, and carries its id', () => {
  const m = buildMessages({ ...base, task: { id: 'c1', text: 'Literature table', deadline: addDays(T, 1) } });
  assert.equal(m.length, 1);
  assert.equal(m[0].text, 'Your next task is Literature table. It is due tomorrow. Want to start on it now?');
  assert.equal(m[0].card, 'c1');
  assert.match(texts({ ...base, task: { id: 'c1', text: 'Plan', deadline: '' } })[0], /^Your next task is Plan\. Want to start/);
  assert.match(texts({ ...base, task: { id: 'c1', text: 'Plan', deadline: '2026-12-21' } })[0], /It is due Mon 21 Dec\./);
});

test('a deadline today or overdue comes first', () => {
  const one = buildMessages({ ...base, task: { id: 'a', text: 'Thesis chapter 3', deadline: T }, late: [{ id: 'a', text: 'Thesis chapter 3', deadline: T }] });
  assert.equal(one.length, 1);                                              // not said twice
  assert.equal(one[0].text, 'Thesis chapter 3 is due today. Want to start on it now?');
  const over = texts({ ...base, late: [{ id: 'b', text: 'Tax form', deadline: addDays(T, -1) }] });
  assert.match(over[0], /^Tax form was due /);
  const many = buildMessages({ ...base, late: [{ id: 'b', text: 'Tax form', deadline: addDays(T, -2) }, { id: 'a', text: 'Thesis', deadline: T }] });
  assert.equal(many[0].text, 'Two tasks need you: one due today and one overdue. The earliest is Tax form.');
  assert.equal(many[0].card, 'b');
});

test('the Shadow: the gap either way, and what closes it', () => {
  const task = { id: 't', text: 'Report', deadline: '' };
  assert.equal(texts({ ...base, shadow: { name: 'The Shadow', gap: -33 }, task })[1], 'The Shadow is 33 XP ahead. Finishing Report earns 20 XP toward it.');
  assert.match(texts({ ...base, shadow: { name: 'The Shadow', gap: -13 }, taskXp: 20, task })[1], /Finishing Report closes it\.$/);
  assert.equal(texts({ ...base, shadow: { name: 'The Shadow', gap: -13 } })[0], 'The Shadow is 13 XP ahead.');    // no task: nothing to close it with
  assert.equal(texts({ ...base, shadow: { name: 'The Shadow', gap: 8 } })[0], 'You are 8 XP ahead of the Shadow. Keep the next block short and sharp.');
  assert.equal(texts({ ...base, shadow: { name: 'Rival', gap: 0 } })[0], 'You and Rival are level right now.');
});

test('habits left are named, with plurals', () => {
  assert.equal(texts({ ...base, habitsLeft: ['Read'] })[0], 'One habit is left today: Read.');
  assert.equal(texts({ ...base, habitsLeft: ['Read', 'Walk'] })[0], 'Two habits are left today: Read and Walk.');
  assert.equal(texts({ ...base, habitsLeft: ['A', 'B', 'C', 'D', 'E'] })[0], 'Five habits are left today: A, B, C and 2 more.');
});

test('gather reads the real state: only what is there, nothing invented', () => {
  const st = _setStateForTests(defaultState()); st.profile.onboarded = true; E.invalidate();
  const t = today();
  assert.equal(gather().task, null);
  assert.deepEqual(gather().habitsLeft, []);
  st.cards.today.push({ id: 'k1', text: 'Write the intro', deadline: t, est: 0, subs: [] });
  st.habits.push({ id: 'h1', name: 'Stretch', emoji: '', difficulty: 'easy', schedule: { type: 'daily' }, color: '#F0A44B', startDate: addDays(t, -3), history: {} });
  E.invalidate();
  const f = gather();
  assert.equal(f.task.text, 'Write the intro');
  assert.deepEqual(f.late.map(c => c.id), ['k1']);
  assert.deepEqual(f.habitsLeft, ['Stretch']);
  st.habits[0].history[t] = 'done'; E.invalidate();
  assert.deepEqual(gather().habitsLeft, []);
});

test('the spring never goes backwards, ends at 1, and is most of the way by 280ms', () => {
  const { pts, ms } = springEase();
  assert.equal(ms, 700);
  assert.equal(pts[0], 0); assert.equal(pts.at(-1), 1);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i] >= pts[i - 1], `step ${i}`);
  assert.ok(Math.abs(springAt(280) - 0.85) < 0.05, String(springAt(280)));
  assert.equal(springAt(5000), 1);
  assert.match(springEase().ease, /^linear\(0, /);
});

test('the orb palette follows the accent: five rings, all valid colours', () => {
  const p = paletteFrom([43, 212, 240]);
  assert.equal(p.ring.length, 5);
  [...p.ring, p.core, p.mid, p.deep, p.halo].forEach(c => c.forEach(v => assert.ok(Number.isInteger(v) && v >= 0 && v <= 255)));
  assert.notDeepEqual(paletteFrom([242, 109, 99]).ring[0], p.ring[0]);
});

test('the speaking envelope stays within 0 to 1 and is not constant', () => {
  const v = Array.from({ length: 400 }, (_, i) => env(i / 100));
  assert.ok(v.every(x => x >= 0 && x <= 1));
  assert.ok(Math.max(...v) - Math.min(...v) > .5);
});

test('the island hide spring (stiffness 700, damping 60) is overdamped, settles in 380ms and is faster than the default', () => {
  const { pts, ms } = springEase(0.38, 48, 700, 60);
  assert.equal(ms, 380);
  assert.equal(pts[0], 0); assert.equal(pts.at(-1), 1);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i] >= pts[i - 1] && pts[i] <= 1, `step ${i}`);   // never overshoots
  assert.ok(springAt(190, 0.38, 700, 60) > 0.9, String(springAt(190, 0.38, 700, 60)));
  assert.ok(springAt(190, 0.38, 700, 60) > springAt(190));
});

test('msgLifeMs: a message with no Start it button closes itself after 12 s, one with a task stays', async () => {
  const { msgLifeMs } = await import('../app/js/assistant.js');
  assert.equal(msgLifeMs({ text: 'You are all caught up.', card: null }), 12000);
  assert.equal(msgLifeMs({ text: 'Your next task is X.', card: 'c1' }), null);
  assert.equal(msgLifeMs(null), null);
});

test('while a timer runs, messages that offer a task are dropped; the rest stay', () => {
  const list = [{ text: 'Your next task is X. Want to start on it now?', card: 'c1' }, { text: 'Two habits are left today.', card: null }];
  assert.deepEqual(quiet(list, true), [list[1]]);
  assert.equal(quiet(list, false), list);
  assert.deepEqual(quiet([list[0]], true), []);
});

test('a due review is said first, stays until acted on, and waits while a timer runs', () => {
  const out = buildMessages({ today: '2026-12-20', review: { scale: 'week', key: '2026-W51', text: 'It is Sunday evening. Ready for your weekly review? It takes about ten minutes.' }, habitsLeft: ['Read'] });
  assert.deepEqual(out[0], { text: 'It is Sunday evening. Ready for your weekly review? It takes about ten minutes.', card: null, review: 'week', rkey: '2026-W51' });
  assert.equal(msgLifeMs(out[0]), null);
  assert.equal(quiet(out, true).some(m => m.review), true);
});

test('habits left follow the group order', () => {
  const st = _setStateForTests(defaultState()); st.profile.onboarded = true;
  const t = today(), h = (name, group) => ({ id: name, name, emoji: '', difficulty: 'easy', schedule: { type: 'daily' }, color: '#fff', startDate: addDays(t, -3), history: {}, ...(group ? { group } : {}) });
  st.habits.push(h('Read', 'bed'), h('Walk', 'morning'), h('Water')); E.invalidate();
  assert.deepEqual(gather().habitsLeft, ['Walk', 'Read', 'Water']);
});
test('campaign lines come first', () => {
  const out = buildMessages({ today: '2026-12-16', task: { id: 'c1', text: 'Write', deadline: '' }, late: [], habitsLeft: [], shadow: null, taskXp: 10, campaign: [{ text: 'Day 2 of 30.', card: 'c1' }] });
  assert.equal(out[0].text, 'Day 2 of 30.'); assert.equal(out[0].card, 'c1');
});
