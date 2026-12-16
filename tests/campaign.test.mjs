/* Campaign v2 engine and merge tests. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, _setStateForTests, S } from '../app/js/store.js';
import * as E from '../app/js/engine.js';
import * as CC from '../app/js/campcalc.js';
import { mergeStates, mergeCampaign } from '../app/js/merge.js';
import { today, addDays, parseYmd, deepClone } from '../app/js/util.js';

const T = today(), Y = addDays(T, -1);
function fresh(mutate) {
  const st = _setStateForTests(defaultState());
  st.profile.onboarded = true;
  if (mutate) mutate(st);
  E.invalidate();
  return st;
}
const activity = (id, weight = 'deep', isEscape = false) => ({ id, name: id, emoji: '', color: '#2BD4F0', weight, isEscape, isRunning: false, lastStart: 0, sessions: [] });
const at = (date, h, m = 0) => parseYmd(date).getTime() + (h * 60 + m) * 60000;
const session = (date, h0, m0, h1, m1, extra = {}) => ({ date, start: at(date, h0, m0), end: at(date, h1, m1), dur: at(date, h1, m1) - at(date, h0, m0), eff: 1, ...extra });

test('two devices: the later signing wins, eased and force majeure are unions, folds by max', () => {
  const a = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'floor', to: 420, at: 11, eff: 'x' }], fmUsed: { '2026-12-01': 'ill' } };
  const b = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'breaks', to: 90, at: 12, eff: 'y' }], fmUsed: { '2026-12-02': 'train' } };
  const m = mergeCampaign(a, b);
  assert.equal(m.eased.length, 2); assert.deepEqual(Object.keys(m.fmUsed).sort(), ['2026-12-01', '2026-12-02']);
  assert.equal(mergeCampaign({ on: false, no: 4 }, a).no, 4);                       // concluded on one device
  const l = fresh(st => { st.game.foldDay = { [T]: 1 }; }), r = deepClone(l); r.game.foldDay[T] = 2; r._rev = l._rev + 1;
  assert.equal(mergeStates(l, r).game.foldDay[T], 2);
  assert.equal(mergeStates(r, l).game.foldDay[T], 2);
});
test('a settled campaign day keeps its cost through a merge', () => {
  const l = fresh(st => { st.game.days[Y] = { v: 'L', x: 10, s: 20, cr: { b: ['floor'], c: 1 } }; }), r = deepClone(l); r._rev = 5;
  assert.deepEqual(mergeStates(l, r).game.days[Y].cr, { b: ['floor'], c: 1 });
});

/* ── judging a day ── window 09:00 to 23:00, target 6 h, missions off so the base reputation is 0 ── */
const setup = st => { st.settings.window = { start: '09:00', end: '23:00' }; st.settings.modules.mission = false; st.activities.push(activity('work'), activity('brk', 'upkeep', true)); };
const work = (...a) => S().activities.find(x => x.id === 'work').sessions.push(session(...a));
const brk = (...a) => S().activities.find(x => x.id === 'brk').sessions.push(session(...a));
const sign = (from = Y, over = {}) => {
  const err = E.startCampaign({ preset: 'hard', len: 30, start: addDays(T, 1), name: 'Hard campaign', rules: { start: 30, food: true, floor: 360, breaks: 60, folds: 1, debrief: true, lock: 300 }, pledge: { text: 'I will.', ifThen: 'begin.' }, ...over });
  const g = S().game; if (g.campaign.rules) { g.campaign.start = from; g.campaign.pledge.at = at(addDays(from, -1), 20); g.start = from; }
  E.invalidate(); return err;
};
const settle = () => { E.invalidate(); E.settlePending(); return S().game.days; };

test('a held day costs nothing and earns reputation; a broken floor forces a loss', () => {
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; });
  assert.equal(sign(), ''); work(Y, 9, 10, 15, 30);
  let d = settle()[Y];
  assert.deepEqual(d.cr, { b: [], c: 0 }); assert.equal(d.rd, 1);
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; });
  sign(); work(Y, 9, 10, 10, 0);
  d = settle()[Y];
  assert.deepEqual(d.cr.b, ['floor']); assert.equal(d.cr.c, 1); assert.equal(d.v, 'L'); assert.equal(d.rd, -2);
});
test('a forced loss keeps its natural verdict for level XP', () => {
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; });
  sign(); work(Y, 9, 10, 10, 0);
  const d = settle()[Y];
  assert.equal(d.v, 'L');
  const natural = d.xv || d.v;
  assert.equal(E.levelDay(Y).parts.result, natural === 'W' ? S().settings.level.win : -S().settings.level.loss);
});
test('manual time counts for the floor but never for the start', () => {
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; });
  sign(); work(Y, 9, 5, 15, 30, { manual: true }); work(Y, 11, 0, 11, 20);
  const b = settle()[Y].cr.b;
  assert.ok(b.includes('start')); assert.ok(!b.includes('floor'));
});
test('breaks ignores planned breaks', () => {
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; });
  sign(); work(Y, 9, 10, 15, 30);
  for (let i = 0; i < 8; i++) brk(Y, 17, i * 20, 17, i * 20 + 10, { plan: 'p1' });
  const b = settle()[Y].cr.b;
  assert.ok(!b.includes('breaks') && !b.includes('food'));
  brk(Y, 18, 0, 19, 30);                               // an unplanned hour and a half does break it
  S().game.days = {}; assert.ok(settle()[Y].cr.b.includes('breaks'));
});
test('force majeure and rest days cost nothing', () => {
  fresh(setup); sign(); S().game.campaign.fmUsed[Y] = 'ill';
  let d = settle()[Y]; assert.equal(d.v, 'R'); assert.equal(d.cr.fm, 1); assert.equal(d.rd, 0);
  fresh(setup); sign(); S().days[Y] = { rest: true };
  d = settle()[Y]; assert.equal(d.v, 'R'); assert.equal(d.cr.fm, undefined); assert.equal(d.cr.c, 0);
});
test('settling twice changes nothing', () => {
  fresh(setup); sign(addDays(T, -3));
  const a = deepClone(settle()), rep = E.scoreboard().rep;
  E.settlePending(); E.invalidate();
  assert.deepEqual(S().game.days, a); assert.equal(E.scoreboard().rep, rep); assert.equal(Object.keys(a).length, 3);
});
test('past-midnight window deadlines sit on the working day', () => {
  fresh(st => { setup(st); st.settings.window = { start: '10:00', end: '02:00' }; });
  sign(addDays(T, -2), { rules: { start: 30, floor: 360, debrief: true } });
  work(addDays(T, -2), 10, 20, 10, 40); work(Y, 24, 30, 25, 0);
  const d = settle();
  assert.ok(!d[addDays(T, -2)].cr.b.includes('start')); assert.ok(d[Y].cr.b.includes('start'));
});
test('signing for tomorrow keeps today scored', () => {
  fresh(setup);
  assert.equal(E.startCampaign({ preset: 'hard', len: 30, start: addDays(T, 1), name: 'x', rules: { start: 30, floor: 360, debrief: true }, pledge: { text: 'a', ifThen: 'b' } }), '');
  assert.equal(S().game.start, T);
  assert.equal(E.startCampaign({ preset: 'hard', len: 30, start: addDays(T, 1), rules: {}, pledge: {} }), 'A campaign is already running.');
});
test('signing today after the first third is refused; day one skips deadlines that had passed', () => {
  fresh(setup);
  const rules = { start: 30, floor: 360, debrief: true };
  assert.match(E.startCampaign({ preset: 'hard', len: 30, start: T, name: 'x', rules, pledge: { text: 'a', ifThen: 'b' } }, at(T, 15)), /first third/);
  sign(T); S().game.campaign.pledge.at = at(T, 9, 50); E.invalidate();
  const r = E.ruleStatus('start', T, at(T, 10));
  assert.equal(r.state, 'held'); assert.equal(r.skip, true); assert.equal(r.goal, 570);
});
test('the start flow refuses bad input', () => {
  fresh(setup);
  const ok = { preset: 'hard', len: 30, start: T, name: 'x', rules: { start: 30, floor: 360, debrief: true }, pledge: { text: 'a', ifThen: 'b' } };
  assert.match(E.startCampaign({ ...ok, len: 3 }), /7 to 120/);
  assert.match(E.startCampaign({ ...ok, start: addDays(T, 5) }), /today or tomorrow/);
  assert.match(E.startCampaign({ ...ok, pledge: { text: '', ifThen: 'b' } }), /pledge/);
  assert.match(E.startCampaign({ ...ok, rules: { start: 30 } }), /at least three rules/);
  assert.equal(E.isV2(), false);
});
test('legacy campaign settles as before', () => {
  fresh(st => { setup(st); st.game.campaign = { on: true, name: 'War Mode', start: Y, len: 60, no: 1 }; st.game.start = Y; });
  const d = settle()[Y];
  assert.ok(d); assert.equal(d.cr, undefined); assert.equal(E.isV2(), false);
});

/* ── the law ── */
test('the lock rule raises the exit gate and locked paths refuse while signed', () => {
  fresh(setup); sign(addDays(T, -3));
  assert.equal(E.lockMs(), 300000);
  assert.equal(E.lockedPath('settings.targets.hours'), true); assert.equal(E.lockedPath('settings.currency'), false);
  fresh(setup); assert.equal(E.lockMs(), 90000); assert.equal(E.lockedPath('settings.targets.hours'), false);
  fresh(st => { setup(st); st.game.campaign = { on: true, name: 'War Mode', start: Y, len: 60, no: 1 }; });
  assert.equal(E.lockMs(), 90000); assert.equal(E.lockedPath('settings.window.start'), false);
});
test('the campaign forces the break challenge on, and food challenges even an earned break', () => {
  fresh(st => { setup(st); st.settings.breakCheck = 'off'; });
  const brkAct = () => S().activities.find(x => x.id === 'brk');
  assert.equal(E.needsEscapeChallenge(brkAct()), false);
  sign(addDays(T, -3));
  assert.equal(E.needsEscapeChallenge(brkAct()), true);
  S().game.notif.lastTaskAt = Date.now(); E.invalidate();                              // a task just done: normally an earned break
  assert.equal(E.foodOpen(), true); assert.equal(E.needsEscapeChallenge(brkAct()), true);
  work(T, 0, 0, 0, 20); E.invalidate();                                                 // a real 15 minute block ends the food rule, and the earned break stands
  assert.equal(E.foodOpen(), false); assert.equal(E.needsEscapeChallenge(brkAct()), false);
  assert.equal(E.breakCheckOn(), true);                                               // folds is a rule
});
test('a fold counts for the day and the week', () => {
  fresh(setup); E.addFold(); E.addFold();
  assert.equal(S().game.foldDay[T], 2); assert.equal(S().game.folds, 2); assert.equal(E.breakWeek().folds, 2);
});
test('rest in a campaign: not for past days, not late, capped', () => {
  fresh(setup); sign(addDays(T, -3));
  assert.match(E.restBlock(Y, true), /cannot change/);
  assert.match(E.restBlock(T, true, at(T, 15)), /declared before 13:40/);
  assert.equal(E.restBlock(T, true, at(T, 10)), '');
  S().days[addDays(T, -2)] = { rest: true }; E.invalidate();                          // one rest in the last 7 days is the Hard cap
  assert.match(E.restBlock(T, true, at(T, 10)), /no rest days left/);
  fresh(setup); assert.equal(E.restBlock(Y, true), '');                                // outside a campaign nothing changes
});
test('force majeure excuses yesterday until the start deadline, once on Hard', () => {
  fresh(setup); sign(addDays(T, -3));
  assert.equal(E.declareForceMajeure(Y, 'Fever', at(T, 9, 20)), '');
  const d = S().game.days[Y]; assert.equal(d.cr.fm, 1); assert.equal(d.v, 'R');
  assert.notEqual(E.declareForceMajeure(T, 'Again', at(T, 9, 20)), '');               // a second is refused: Hard allows one
  fresh(setup); sign(addDays(T, -3));
  assert.notEqual(E.declareForceMajeure(Y, 'Fever', at(T, 9, 40)), '');               // past today's 09:30 start deadline
  assert.notEqual(E.declareForceMajeure(Y, 'no', at(T, 9, 20)), '');                  // a reason is needed
});
test('easing waits seven days, hardening is instant, ending early is allowed', () => {
  fresh(setup); sign(addDays(T, -3));
  assert.equal(E.requestChange({ breaks: 90 }).eff, addDays(T, 7));
  const h = E.requestChange({ floor: 420 });
  assert.equal(h.harder, true); assert.equal(E.campaignRules().floor, 420); assert.equal(E.campaignRules().breaks, 60);
  assert.match(E.requestChange({ floor: 100 }).err, /softer/);
  E.requestChange({}, true); assert.equal(E.canConclude(), false);
});
test('concluding judges by what was signed', () => {
  const build = (fullSlips, early) => {
    fresh(st => { setup(st); st.game.days = {}; });
    sign(addDays(T, -30));
    const c = S().game.campaign; let d = c.start, i = 0;
    for (; d < T; d = addDays(d, 1), i++) S().game.days[d] = i < fullSlips ? { v: 'L', x: 0, s: 1, h: 1, cr: { b: ['floor'], c: 1 } } : { v: 'W', x: 9, s: 1, h: 5, cr: { b: [], c: 0 } };
    E.invalidate();
  };
  build(4); assert.equal(E.canConclude(), true);
  let o = E.concludeCampaign(); assert.equal(o, 'Victory');
  let e = S().game.campaigns[0]; assert.equal(e.slips.used, 4); assert.equal(e.outcome, 'Victory'); assert.equal(e.verdict, 'Victory'); assert.equal(e.w, 26); assert.equal(e.l, 4); assert.equal(e.byRule.floor.n, 30);
  assert.equal(S().game.campaign.on, false); assert.equal(S().game.campaign.no, 2);
  build(5); assert.equal(E.concludeCampaign(), 'Defeat'); assert.equal(S().game.campaigns[0].verdict, 'Defeat');
  fresh(setup); sign(addDays(T, -3)); S().game.campaign.eased.push({ id: 'end', to: true, at: 1, eff: T }); E.invalidate();
  assert.equal(E.canConclude(), true); assert.equal(E.concludeCampaign(), 'Stood down');
});

/* ── the voice ── */
test('every campaign kind has a line in both registers', () => {
  for (const [k] of E.VOICE_KINDS.filter(([k]) => k.startsWith('campaign-'))) for (const r of ['cold', 'harsh']) assert.ok(E.voicePreset(r, k).length, `${r} ${k}`);
});
test('a silent rival keeps the commentary quiet, but a deadline cue still speaks', () => {
  fresh(st => { setup(st); st.settings.shadow.voice = 'off'; });
  sign(addDays(T, -3));
  assert.equal(E.voice('campaign-fm'), ''); assert.equal(E.voice('idle'), '');
  assert.deepEqual(E.campaignLines(), []);
  assert.equal(E.campaignCue(at(T, 9, 22)).text, 'Ten minutes left to start your first block. Food can wait until after it.');
});
test('the morning line reads yesterday back', () => {
  fresh(st => { setup(st); st.settings.shadow.voice = 'cold'; });
  sign(addDays(T, -3));
  const D = S().game.days, held = { v: 'W', x: 9, s: 1, h: 5, cr: { b: [], c: 0 } };
  D[addDays(T, -3)] = held; D[addDays(T, -2)] = held; D[Y] = { v: 'L', x: 0, s: 1, h: 1, cr: { b: ['floor'], c: 1 } }; E.invalidate();
  assert.equal(E.campaignLines()[0].text, 'Yesterday broke the focus floor. That is a slip, and you have three of four left. Same rules today. You wrote: I will.');
  assert.match(E.campaignLines()[1].text, /^Day 4 of 30\. Six rules today, and the first one is a block started by 09:30\./);
});
test('a held yesterday names the run', () => {
  fresh(st => { setup(st); st.settings.shadow.voice = 'cold'; });
  sign(addDays(T, -3));
  const D = S().game.days, held = { v: 'W', x: 9, s: 1, h: 5, cr: { b: [], c: 0 } };
  D[addDays(T, -3)] = held; D[addDays(T, -2)] = held; D[Y] = held; E.invalidate();
  assert.equal(E.campaignLines()[0].text, 'Yesterday held. All six rules, three days in a row.');
});
test('a cue is said once a day', () => {
  fresh(st => { setup(st); st.settings.shadow.voice = 'cold'; });
  sign(addDays(T, -3));
  assert.equal(E.campaignCue(at(T, 9, 22)).kind, 'campaign-risk');
  const next = E.campaignCue(at(T, 9, 22)); assert.ok(!next || next.kind !== 'campaign-risk');
});

test('settings writes to locked paths are refused while signed', () => {
  fresh(setup); sign(addDays(T, -3));
  for (const p of E.LOCKED_PATHS) assert.equal(E.lockedPath(p), true, p);
  assert.equal(E.LOCKED_PATHS.length, 9); assert.equal(E.lockedPath('settings.currency'), false);
  fresh(setup); sign(addDays(T, -3)); S().game.campaign.red = false;
  assert.equal(E.campaignRed(), false);
  fresh(setup); sign(addDays(T, -3)); assert.equal(E.campaignRed(), true);
  fresh(st => { setup(st); st.game.campaign = { on: true, name: 'War Mode', start: Y, len: 60, no: 1 }; });
  assert.equal(E.campaignRed(), true); assert.equal(E.lockedPath('settings.window.start'), false);
});

test('the escape line reads the if-then back', () => {
  fresh(st => { setup(st); st.settings.shadow.voice = 'cold'; });
  sign(addDays(T, -3), { pledge: { text: 'I will.', ifThen: 'stand up, drink water, and begin with five minutes' } });
  assert.equal(E.say('campaign-escape', E.campaignVars()), 'You asked for a break before your first block. You wrote that when you feel hungry or tired you would stand up, drink water, and begin with five minutes. Begin now.');
});

test('the bed rule joins Hard and War with a sleep plan, and judges against the step in force that night', () => {
  fresh(st => { setup(st); st.sleep.plan = { on: true, step: 705, extra: 0 }; });
  const c = E.campCtx(); assert.equal(c.sleep, true);
  const off = { ...c, sleep: false };
  assert.equal(Object.keys(CC.presetRules('hard', c)).length, Object.keys(CC.presetRules('hard', off)).length + 1);
  assert.equal(Object.keys(CC.presetRules('war', c)).length, Object.keys(CC.presetRules('war', off)).length + 1);
  fresh(st => { setup(st); st.journal[Y] = { w: 'ok' }; st.sleep.plan = { on: true, step: 705, extra: 0 }; });
  sign(addDays(T, -1), { rules: { start: 30, floor: 360, debrief: true, bed: true } });
  work(Y, 9, 10, 15, 30); S().days[Y] = { sleep: { start: '00:40', end: '07:00', hrs: 6.3, goal: 705 } };
  S().sleep.plan.step = 780; E.invalidate();                                   // the plan moved on since: the night keeps its own goal
  assert.ok(settle()[Y].cr.b.includes('bed'));
});
