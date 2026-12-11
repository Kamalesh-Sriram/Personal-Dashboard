/* Sync and editing: an edit must survive the state being replaced under it
   (a sync merge, another tab), and sync must not re-merge its own upload.
   Runs the real store, sync and engine against a fake Supabase.  npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ── a browser, just enough of one ── */
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const noop = () => {};
globalThis.window = { addEventListener: noop };
globalThis.document = { addEventListener: noop, visibilityState: 'visible' };
globalThis.location = { hash: '', pathname: '/' };
globalThis.history = { replaceState: noop };
if (!globalThis.navigator) globalThis.navigator = { onLine: true };

/* ── a fake Supabase: one dashboards row; updated_at comes back the way Postgres writes it ── */
const cloud = { row: null, fullFetches: 0 };
const pgStamp = iso => iso.replace('Z', '+00:00');
globalThis.fetch = async (url, opt = {}) => {
  const ok = body => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (url.includes('/config')) return ok({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' });
  if (url.includes('/rest/v1/dashboards')) {
    if (opt.method === 'POST') { const b = JSON.parse(opt.body); cloud.row = { state: b.state, updated_at: pgStamp(b.updated_at) }; return ok({}); }
    if (!cloud.row) return ok([]);
    if (url.includes('select=state')) { cloud.fullFetches++; return ok([JSON.parse(JSON.stringify(cloud.row))]); }
    return ok([{ updated_at: cloud.row.updated_at }]);
  }
  throw new Error('unexpected request ' + url);
};
mem.set('hq.v5.sync', JSON.stringify({ session: { access_token: 't', refresh_token: 'r', expires_at: 9e9, user: { id: 'u1', email: 'a@b.c' } }, linked: 'u1' }));

const Store = await import('../app/js/store.js');
const Sync = await import('../app/js/sync.js');
const E = await import('../app/js/engine.js');
const P = await import('../app/js/pomo.js');
const { mergeStates } = await import('../app/js/merge.js');
const { S, save, touch } = Store;

function fresh() {
  const st = Store._setStateForTests(Store.defaultState());
  st.profile.onboarded = true;
  st.cards.today = [touch({ id: 'c1', text: 'Gym', subs: [] })];
  st.activities = [touch({ id: 'a1', name: 'Gym', emoji: '', color: '#00AAFF', weight: 'deep', isEscape: false, isRunning: false, lastStart: 0, sessions: [] })];
  E.invalidate();
  save();
  return st;
}

test('after its own upload, the next sync does not download the whole document', async () => {
  fresh();
  await Sync.pushNow();
  cloud.fullFetches = 0;
  await Sync.pullNow();
  assert.equal(cloud.fullFetches, 0);
});

test('sameStamp treats Z and +00:00 as the same instant, and null as different', () => {
  assert.equal(Sync.sameStamp('2026-12-11T10:00:00.123Z', '2026-12-11T10:00:00.123+00:00'), true);
  assert.equal(Sync.sameStamp(null, '2026-12-11T10:00:00.123Z'), false);
  assert.equal(Sync.sameStamp('x', 'x'), false);
});

/* ── the state is replaced while a dialog is open ── */
const copy = () => JSON.parse(JSON.stringify(S()));
/** Another tab on this device writes a newer copy; this tab takes it in at its next save. */
function otherTabWrites(mutate) {
  const c = copy();
  mutate(c);
  c._rev += 1; c._at = Date.now(); c._dev = 'dev-B';
  mem.set(Store.LS_KEY, JSON.stringify(c));
  mem.set('hq.v5.mark', 'other-' + Math.random());
}
/** Another tab on this device writes a newer copy, and this tab takes it in. */
function otherTab(mutate) {
  otherTabWrites(mutate);
  assert.equal(Store.adoptFromStorage(), true);
}
/** Another device uploads a newer copy, and this device syncs it in. */
async function otherDevice(mutate) {
  const c = copy();
  mutate(c);
  c._rev += 5; c._at = Date.now(); c._dev = 'dev-C';
  cloud.row = { state: c, updated_at: pgStamp(new Date(Date.now() + 1000).toISOString()) };
  await Sync.pullNow();
}
const cardsWith = id => Object.entries(S().cards).flatMap(([col, l]) => l.filter(c => c.id === id).map(c => ({ col, c })));
const step = { id: 's1', t: 'Warm up', done: false };

test('a task edited while another tab replaced the state keeps the edit and the other tab\'s change', () => {
  fresh();
  otherTab(c => c.cards.today.push({ id: 'c2', text: 'Read', subs: [], _m: Date.now() }));
  E.saveCard('c1', 'today', { text: 'Gym 6pm', subs: [step] });
  const [{ c }] = cardsWith('c1');
  assert.equal(c.text, 'Gym 6pm');
  assert.equal(c.subs.length, 1);
  assert.equal(cardsWith('c2').length, 1);
});

test('a new task saved after another tab replaced the state is kept', () => {
  fresh();
  otherTab(c => { c.profile.name = 'B'; });
  const id = E.saveCard(null, 'today', { text: 'New', subs: [step] });
  assert.equal(cardsWith(id).length, 1);
});

test('an activity colour saved after another tab replaced the state is kept', () => {
  fresh();
  otherTab(c => { c.profile.name = 'B'; });
  E.saveActivity('a1', { name: 'Gym', emoji: '', color: '#FF0000', weight: 'deep', isEscape: false });
  assert.equal(S().activities.find(a => a.id === 'a1').color, '#FF0000');
});

test('a sync merge from another device mid-edit does not lose the edit', async () => {
  fresh();
  await Sync.pushNow();
  const before = S();
  await otherDevice(c => c.cards.today.push({ id: 'c3', text: 'Call', subs: [], _m: Date.now() }));
  assert.notEqual(S(), before, 'the sync should have replaced the state');
  E.saveCard('c1', 'today', { text: 'Gym 7pm', subs: [step] });
  assert.equal(cardsWith('c1')[0].c.text, 'Gym 7pm');
  assert.equal(cardsWith('c3').length, 1);
});

test('saving a task deleted on another device returns null and creates nothing', () => {
  fresh();
  otherTab(c => { c.cards.today = []; c.tomb.c1 = Date.now(); });
  assert.equal(E.saveCard('c1', 'today', { text: 'Gym', subs: [] }), null);
  assert.equal(cardsWith('c1').length, 0);
  assert.equal(E.saveActivity('gone', { name: 'X' }), null);
});

test('a task moved to another column elsewhere ends up once, where the dialog says', () => {
  fresh();
  otherTab(c => { const k = c.cards.today.shift(); k._m = Date.now(); c.cards.week.push(k); });
  E.saveCard('c1', 'today', { text: 'Gym', subs: [] });
  const found = cardsWith('c1');
  assert.equal(found.length, 1);
  assert.equal(found[0].col, 'today');
});

test('saveTags keeps a tag added on another device and drops removed ones', () => {
  const st = fresh();
  st.tags = [touch({ id: 't1', name: 'Work', color: '#111111', activityId: null }), touch({ id: 't2', name: 'Study', color: '#222222', activityId: null })];
  save();
  otherTab(c => c.tags.push({ id: 't3', name: 'Health', color: '#333333', activityId: null, _m: Date.now() }));
  E.saveTags([{ id: 't1', name: 'Deep work', color: '#111111', activityId: null }], ['t2']);
  assert.deepEqual(S().tags.map(t => t.id), ['t1', 't3']);
  assert.equal(S().tags[0].name, 'Deep work');
  assert.ok(S().tomb.t2);
});

test('saveTags does not bring back a tag deleted on another device, and reports it', () => {
  const st = fresh();
  st.tags = [touch({ id: 't1', name: 'Work', color: '#111111', activityId: null }), touch({ id: 't2', name: 'Study', color: '#222222', activityId: null })];
  save();
  otherTab(c => { c.tags = c.tags.filter(t => t.id !== 't2'); c.tomb.t2 = Date.now(); });
  const gone = E.saveTags([{ id: 't1', name: 'Work', color: '#111111', activityId: null }, { id: 't2', name: 'Study', color: '#222222', activityId: null }], []);
  assert.deepEqual(S().tags.map(t => t.id), ['t1']);
  assert.equal(gone, 1);
});

test('a session rating given after another tab replaced the state is kept', () => {
  const st = fresh();
  const start = Date.now() - 3600000;
  st.activities[0].sessions = [{ date: Store.S().lastActiveDay, start, end: start + 1800000, dur: 1800000, eff: null }];
  save();
  otherTab(c => { c.profile.name = 'B'; });
  assert.equal(E.rateSession('a1', start, 0.8), true);
  assert.equal(S().activities[0].sessions[0].eff, 0.8);
  assert.equal(E.rateSession('a1', 12345, 0.8), false);
});

test('sameStamp with no remembered stamp on either side is false', () => {
  assert.equal(Sync.sameStamp('2026-12-11T10:00:00.123+00:00', null), false);
});

/* ── a Pomodoro session moving between tabs and devices ── */
test('a newer session from another device wins the merge', async () => {
  fresh();
  P.startSession();
  await Sync.pushNow();
  // B's document is the older one overall, so only the session's own stamp can make it win
  await otherDevice(c => { c._rev -= 10; c.game.pomo = { ...c.game.pomo, id: 'pB', _m: Date.now() + 1000 }; });
  assert.equal(S().game.pomo.id, 'pB');
  await new Promise(r => setTimeout(r, 5));          // a new cloud stamp: otherDevice stamps to the millisecond
  // B stopped it: no open session there, and a newer log entry with its id
  await otherDevice(c => { c._rev -= 10; const { list, ...rest } = c.game.pomo; c.game.pomoLog.push({ ...rest, endedAt: Date.now(), _m: Date.now() + 2000 }); c.game.pomo = null; });
  assert.equal(S().game.pomo, null);
  assert.ok(S().game.pomoLog.some(l => l.id === 'pB'));
});

test('a session survives another tab replacing the state', () => {
  fresh();
  P.startSession();
  otherTab(c => { c.cards.today.push({ id: 'c2', text: 'Read', subs: [], _m: Date.now() }); c.game.pomo.list.push({ c: 'c2' }); c.game.pomo._m = Date.now(); });
  P.completeSelected();
  assert.equal(cardsWith('c1')[0].col, 'done');
  assert.equal(E.runningActivity().runCardId, 'c2');
  assert.deepEqual(S().game.pomo.list, [{ c: 'c1' }, { c: 'c2' }]);
});

test('a task typed into a session another tab changed meanwhile lands on that session', () => {
  fresh();
  P.startSession();
  otherTabWrites(c => { c.cards.today.push({ id: 'c2', text: 'Read', subs: [], _m: Date.now() }); c.game.pomo.list.push({ c: 'c2' }); c.game.pomo._m = Date.now() + 1000; });
  const e = P.addTask('Call');                       // saving the new card takes in the other tab's copy
  assert.deepEqual(S().game.pomo.list, [{ c: 'c1' }, { c: 'c2' }, { c: e.c }]);
  assert.equal(cardsWith(e.c).length, 1);
  // a session swapped in by the other tab is not this one: the card is still made, the other list is left alone
  otherTabWrites(c => { c.game.pomo = { ...c.game.pomo, id: 'pY', list: [], _m: Date.now() + 2000 }; });
  assert.equal(P.addTask('Email'), null);
  assert.deepEqual(S().game.pomo.list, []);
});

test('stopping a session another tab has meanwhile replaced leaves the new one open and unrated', () => {
  fresh();
  const x = P.startSession().id;
  otherTabWrites(c => {                              // that tab stopped X and started Y
    const { list, ...rest } = c.game.pomo;
    c.game.pomoLog.push({ ...rest, endedAt: Date.now(), _m: Date.now() + 1000 });
    c.game.pomo = { ...c.game.pomo, id: 'pY', _m: Date.now() + 1000 };
  });
  P.stopSession(3);                                  // stopping the timer saves, and that save takes in the other tab's copy
  assert.equal(S().game.pomo.id, 'pY');
  assert.equal(S().game.pomo.endedAt, null);
  assert.equal(S().game.pomo.phases[0].rate, null);
  assert.equal(S().game.pomoLog.filter(l => l.id === x).length, 1);
});

/* ── a device waking with an old copy must not undo what another device did meanwhile ── */
const MIN = 60000, wait = ms => new Promise(r => setTimeout(r, ms)), clone = x => JSON.parse(JSON.stringify(x));
const runningIds = st => st.activities.filter(a => a.isRunning).map(a => a.id);
/** What main.js wires: `seenAt` is when the page last came into view, and Infinity while it is hidden. */
let seenAt = 0;
const wire = () => P.setFresh((t = 0) => Sync.freshSince(Math.max(seenAt, t)));
/** This device pushed a break that began 20 minutes ago (5 planned, 2 of grace), then slept. The other device
 *  took the same copy and did `elsewhere`. This device wakes with its old copy and reconciles before its pull lands. */
async function wakeStale(elsewhere) {
  fresh();
  P.startSession();
  S().game.pomo.phases[0].start -= 26 * MIN; E.runningActivity().lastStart -= 26 * MIN;
  P.endBlock('break');
  S().game.pomo.phases[1].start -= 20 * MIN; E.breakActivity().lastStart -= 20 * MIN;
  save();
  await Sync.pushNow();
  const base = copy();
  await wait(5);
  Store._setStateForTests(clone(base)); elsewhere(); const A = copy();
  A._rev += 5; A._dev = 'dev-C';
  cloud.row = { state: clone(A), updated_at: pgStamp(new Date(Date.now() + 1000).toISOString()) };
  Store._setStateForTests(clone(base));
  await wait(5);
  seenAt = Date.now(); wire();                       // the page comes into view
  return { A, woke: P.reconcile(), B: copy() };
}

test('a device waking with an old copy leaves the session alone until its pull lands', async () => {
  try {
    const { A, woke, B } = await wakeStale(() => P.nextBlock());   // came back and started the next block there (late, so it counts the overrun itself)
    assert.equal(woke, false);
    assert.equal(S().game.pomo.phases[1].over, false);
    for (const [l, r] of [[B, A], [A, B]]) {           // the merge gives the other device's session, whichever way round
      const m = mergeStates(clone(l), clone(r), 'x');
      assert.equal(m.game.pomo.phases.at(-1).k, 'f');
      assert.deepEqual(runningIds(m), runningIds(A));
    }
    await Sync.pullNow();
    assert.equal(S().game.pomo.phases.at(-1).k, 'f');
    assert.equal(S().game.pomo.phases[1].over, A.game.pomo.phases[1].over);
    assert.deepEqual(runningIds(S()), runningIds(A));
    assert.equal(S().game.folds, A.game.folds);
    assert.equal(P.reconcile(), false);
  } finally { P.setFresh(() => true); }
});

test('a device waking with an old copy of a session stopped elsewhere keeps no Break running', async () => {
  try {
    const { woke } = await wakeStale(() => P.stopSession());
    assert.equal(woke, false);
    await Sync.pullNow();
    assert.equal(S().game.pomo, null);
    assert.deepEqual(runningIds(S()), []);
    assert.equal(P.reconcile(), false);
  } finally { P.setFresh(() => true); }
});

/* ── a laptop holding an old copy at the grace end: a hidden tab, or a visible one between its 40 s polls ── */
let clock = 0;
/** Runs `fn` on a virtual clock at a fixed noon, away from the day turnover. */
async function onClock(fn) {
  const real = Date.now;
  Date.now = () => clock;
  try { await fn(); } finally { Date.now = real; P.setFresh(() => true); }
}
/** The laptop, on screen, works a block, takes a break (5 planned, 2 of grace) and pushes it. */
async function laptopBreak() {
  clock = new Date(2026, 11, 9, 12).getTime();
  seenAt = clock; wire();
  fresh(); cloud.row = null;                          // nothing left over from a test that stopped half-way
  P.startSession();
  clock += 25 * MIN; P.endBlock('break');
  const ph = S().game.pomo.phases[1];
  clock += 1000; await Sync.pushNow();
  return ph.start + ph.planMs + S().settings.focus.grace * MIN;
}
/** The phone takes the laptop's copy, is back 20 s before the grace end and starts the next block there. */
function phoneStartsNext(at) {
  const base = copy();
  clock = at - 20000;
  P.nextBlock(); const A = copy();
  A._rev += 5; A._dev = 'dev-C';
  cloud.row = { state: clone(A), updated_at: pgStamp(new Date(clock + 2000).toISOString()) };
  Store._setStateForTests(clone(base));               // the laptop is still on its own copy
  return { A, base };
}
/** After its pull, the laptop has the phone's block, the phone's timer and the phone's folds, and nothing to repair. */
function hasPhoneBlock(A) {
  assert.equal(S().game.pomo.phases.at(-1).k, 'f');
  assert.equal(S().game.pomo.phases[1].over, false);
  assert.deepEqual(runningIds(S()), runningIds(A));
  assert.equal(S().game.folds, A.game.folds);
  assert.equal(P.reconcile(), false);
}

test('a hidden laptop tab counts no overrun from its old copy and keeps the phone\'s block', () => onClock(async () => {
  const at = await laptopBreak();
  seenAt = Infinity;                                  // the tab goes out of sight: sync stops polling
  const { A, base } = phoneStartsNext(at);
  clock = at + 30000;                                 // a background timer tick, on the copy it hid with
  assert.equal(P.reconcile(), false);
  assert.equal(S().game.pomo.phases[1].over, false);
  assert.equal(S().game.folds, base.game.folds);
  clock += 1500; seenAt = clock;                      // back in view, and the pull that starts
  await Sync.pullNow();
  hasPhoneBlock(A);
}));

test('a visible laptop whose last poll began 35 s before the grace end keeps the phone\'s block', () => onClock(async () => {
  const at = await laptopBreak();
  clock = at - 35000; await Sync.pullNow();           // its last 40 s poll
  const { A, base } = phoneStartsNext(at);
  clock = at + 1000;
  assert.equal(P.reconcile(), false);
  assert.equal(S().game.pomo.phases[1].over, false);
  assert.equal(S().game.folds, base.game.folds);
  clock += 1500; await Sync.pullNow();
  hasPhoneBlock(A);
}));

test('an overrun waits for a pull begun 10 s past the grace end, then counts once and splits at the grace end', () => onClock(async () => {
  const at = await laptopBreak(), folds = S().game.folds;
  clock = at - 35000; await Sync.pullNow();
  clock = at + 1000; assert.equal(P.reconcile(), false);
  clock = at + 5000; await Sync.pullNow();            // too soon: the phone's push may still be on its way
  clock = at + 6000; assert.equal(P.reconcile(), false);
  assert.equal(S().game.pomo.phases[1].over, false);
  clock = at + 10000; await Sync.pullNow();
  clock = at + 11000; assert.equal(P.reconcile(), true);
  assert.equal(S().game.pomo.phases[1].over, true);
  assert.equal(S().game.folds, folds + 1);
  const b = E.breakActivity();
  assert.equal(b.sessions.at(-1).end, at);
  assert.deepEqual([b.isRunning, b.lastStart, b.runPlan], [true, at, null]);
  assert.equal(P.reconcile(), false);
}));

/** One device, on screen: its last poll began 15 s before the grace end, so at `at + t` the tick is still waiting
 *  for a pull when the user does `act` there. Returns the Break's sessions as [start, end, plan]. */
async function laptopActs(t, act) {
  const at = await laptopBreak(), p = S().game.pomo, start = p.phases[1].start, folds = S().game.folds;
  clock = at - 15000; await Sync.pullNow();
  clock = at + t; assert.equal(P.reconcile(), false);
  act();
  const spans = E.breakActivity().sessions.map(s => [s.start, s.end, s.plan || null]);
  return { at, id: p.id, start, folds, spans };
}

test('next block tapped past the grace end, before a pull lets the tick count it, still counts the overrun', () => onClock(async () => {
  const r = await laptopActs(20000, () => P.nextBlock());
  assert.equal(S().game.pomo.phases.at(-1).k, 'f');
  assert.equal(S().game.pomo.phases[1].over, true);
  assert.equal(S().game.folds, r.folds + 1);
  assert.deepEqual(r.spans, [[r.start, r.at, r.id], [r.at, r.at + 20000, null]]);
  clock += 40000; await Sync.pullNow();
  assert.equal(P.reconcile(), false);
  assert.equal(S().game.pomo.phases[1].over, true);
  assert.equal(S().game.folds, r.folds + 1);
}));

test('a session stopped past the grace end, before a pull lets the tick count it, still counts the overrun', () => onClock(async () => {
  const r = await laptopActs(20000, () => P.stopSession());
  assert.equal(S().game.pomo, null);
  assert.equal(S().game.pomoLog.find(l => l.id === r.id).phases[1].over, true);
  assert.equal(S().game.folds, r.folds + 1);
  assert.deepEqual(r.spans, [[r.start, r.at, r.id], [r.at, r.at + 20000, null]]);
  assert.deepEqual(runningIds(S()), []);
}));

test('a break closed before its grace end counts nothing', () => onClock(async () => {
  for (const act of [() => P.nextBlock(), () => P.stopSession()]) {
    const r = await laptopActs(-5000, act);
    assert.equal((S().game.pomo || S().game.pomoLog.find(l => l.id === r.id)).phases[1].over, false);
    assert.equal(S().game.folds, r.folds);
    assert.deepEqual(r.spans, [[r.start, r.at - 5000, r.id]]);
  }
}));

/* Last in the file: initSync leaves a second sync module listening to the store. */
test('a device signed in to a site with no sync settings counts as fresh, so a stopped timer ends the session', async () => {
  const fetch0 = globalThis.fetch, interval0 = globalThis.setInterval;
  globalThis.fetch = async (url, opt) => (url.includes('/config') ? { ok: true, status: 200, json: async () => ({}) } : fetch0(url, opt));
  globalThis.setInterval = () => 0;                   // initSync's 40 s poll would keep the test process alive
  try {
    const NoCfg = await import('../app/js/sync.js?nocfg');   // a second copy: the one above has its settings cached
    NoCfg.initSync(); await NoCfg.ready;
    assert.equal(NoCfg.signedIn(), true);
    seenAt = Date.now();
    P.setFresh((t = 0) => NoCfg.freshSince(Math.max(seenAt, t)));
    fresh();
    P.startSession();
    S().activities[0].lastStart -= 20 * MIN;
    E.stopRunning();                                  // stopped under Track
    assert.equal(P.reconcile(), true);
    assert.equal(S().game.pomo, null);
  } finally { globalThis.fetch = fetch0; globalThis.setInterval = interval0; P.setFresh(() => true); }
});
