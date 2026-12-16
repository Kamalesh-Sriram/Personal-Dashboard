/* ══════════════════════════════════════════════════════════════════════
   STATE STORE

   One JSON document, kept in localStorage on this device. Nothing leaves
   the browser unless the owner turns on sync (see sync.js).

   save()       a real user action: advances the revision clock.
   saveQuiet()  housekeeping (snapshots, settlement): persists without
                advancing it, so an idle device can never out-rank the
                one actually being used when two copies are merged.
   ══════════════════════════════════════════════════════════════════════ */
import { today, uid, slug, deepClone, setDayOffset, dayOffsetFor } from './util.js';
import { mergeStates, pruneNotes } from './merge.js';
import { DEFAULT_CATS } from './fincalc.js';

export const APP_VERSION = '6.0.0';
export const LS_KEY = 'hq.v5.state';
const DEVICE_KEY = 'hq.v5.device';

const hasLS = typeof localStorage !== 'undefined';
const lsGet = k => { try { return hasLS ? localStorage.getItem(k) : null; } catch { return null; } };
const lsSet = (k, v) => { try { if (hasLS) localStorage.setItem(k, v); return true; } catch { return false; } };

export const DEVICE_ID = (() => {
  let d = lsGet(DEVICE_KEY);
  if (!d) { d = 'dev-' + uid(); lsSet(DEVICE_KEY, d); }
  return d;
})();

export const DEFAULT_COLUMNS = [
  { id: 'today',   name: 'Today',      color: '#2BD4F0' },
  { id: 'soon',     name: '48 hours',    color: '#F26D63' },
  { id: 'week',     name: 'A week',      color: '#F0A44B' },
  { id: 'someday',  name: 'Someday',     color: '#8B7CF6' },
  { id: 'waiting',  name: 'Waiting for', color: '#56CFB2' },
  { id: 'reminder', name: 'Reminder',    color: '#FFD93D' },
  { id: 'done',     name: 'Done',        color: '#72726D' }
];

/* Ranks are bands of levels: `lv` is the level a rank begins at. (`at` is
   the reputation threshold of versions before 5.3, kept so an older copy of
   the app still reads the list.) */
export const DEFAULT_RANKS = [
  { lv: 1,  at: 0,   name: 'Novice',       color: '#9AA7B4' },
  { lv: 6,  at: 25,  name: 'Apprentice',   color: '#4ADE80' },
  { lv: 16, at: 60,  name: 'Expert',       color: '#38BDF8' },
  { lv: 31, at: 120, name: 'Elite',        color: '#A78BFA' },
  { lv: 51, at: 200, name: 'Master',       color: '#FF5D73' },
  { lv: 76, at: 320, name: 'Grand Master', color: '#F2C14C' }
];
export const RANK_COLORS = DEFAULT_RANKS.map(r => r.color);
/* What earns level XP. See the LEVEL section of engine.js. */
export const DEFAULT_LEVEL = {
  growth: 50,                               // how much earnings grow with the level, 0 to 100 (see levelGain in engine.js)
  keepLevel: true,                          // a lost day costs XP but never a level you have reached
  // What each thing pays at level 1. With these and 50% growth, a day halfway between
  // your best and your worst reaches level 100 in about two years.
  mission: 40,                              // a fully completed mission, shared out by objective weight
  habits50: 6, habits80: 13, habits100: 22,
  deepHour: 6, deepCap: 8,                  // per hour of deep work, counted up to this many hours a day
  milestone: 25, goal: 65,                  // a goal milestone cleared; a whole goal finished
  win: 20, loss: 13,                        // the day's result against the rival
  task: 0                                   // per task completed (off)
};

export const DEFAULT_XP = {
  habit: 12, perHour: 14, task: 9, efficiency: 10,
  sweep: 15, sweepStep: 3, sweepCap: 45, log: 3,
  goal: 2, goalCap: 5,
  socialPerMin: 0.4, socialFreeMins: 20
};

export const ALL_TABS = ['home', 'board', 'track', 'habits', 'goals', 'calendar', 'gym', 'finance', 'shop', 'subs', 'review'];

export function defaultSettings() {
  return {
    theme: 'system',            // system | light | dark
    calMarks: ['🔥', '💪', '😴', '🎉', '✈️', '🤒', '📚', '❤️'],   // the calendar's saved quick marks (his list)
    accent: '#2BD4F0',          // the bluish look of the earlier versions; change it in Settings
    font: 'classic',           // classic | system | rounded | serif | mono
    corners: 'soft',            // soft | sharp
    density: 'comfortable',     // comfortable | compact
    reduceMotion: false,        // from before 5.2: true still means motion off
    level: { ...DEFAULT_LEVEL },
    dial: { day: null, rival: null },   // ring colours on Home; null = DIAL_DEFAULTS (theme.js), 'theme' = follow the theme
    motion: 'full',             // full | subtle | off
    sound: { on: true, volume: 40 },
    shopKinds: ['Groceries', 'Products'],   // the lists the Shopping tab is divided into
    haptics: true,              // a short vibration on a tick, where the device has one
    bg: { on: false, dim: 60, blur: 0, glass: 100 },
    sidebar: 'rail',            // rail | hidden
    sidebarOpen: false,
    tabs: { order: [...ALL_TABS], hidden: [] },
    window: { start: '07:00', end: '23:00' },
    sleep: { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8, napMax: 30, napFrom: '13:00', napBy: '15:00' },   // the sleep plan's settings: see sleepcalc.js
    clock24: true,
    currency: 'EUR',
    targets: { hours: 6, tasks: 4 },
    labels: {
      shadow: 'The Shadow', lockIn: 'Lock in', mission: "Today's mission",
      rank: 'Rank', rep: 'Reputation', campaign: 'Campaign'
    },
    ranks: deepClone(DEFAULT_RANKS),
    shadow: { edge: 8, voice: 'cold' },   // edge = % he stays ahead of your recent form
    lines: {},                  // situation -> the owner's own notification lines (overrides the built-in ones)
    autoClearDone: true,        // empty the board's Done column each morning
    modules: { shadow: true, mission: true, rank: true },
    restPerWeek: 1,
    nudgeMins: 60,
    lockSecs: 90,               // how long a Lock in holds before Stop unlocks
    finChart: 'together',       // Finance, day by day: together (shown as Mixed) | split
    colTint: true,              // Tasks: each column washed in its own colour
    priGlow: true,              // Tasks: High tasks breathe with a soft glow
    notify: { idle: 'campaign', overtake: true, ahead: true, records: true, habits: true, habitsAt: '20:00', brief: true, debrief: true, subs: true, timer: true, pomo: true },
    focus: { mode: 'open', preset: 'classic', focus: 25, brk: 5, longBrk: 15, every: 4, ladder: { on: false, steps: [50, 40, 30, 20, 10], brk: 10, longBrk: 20 }, grace: 2, keepScreenOn: false },   // Lock in (open) or Pomodoro; see pomocalc.js
    breakCheck: 'always',       // challenge a break before it starts: always | campaign | off
    xp: { ...DEFAULT_XP },
    review: { weekDay: 0, weekAt: '18:00', island: true },   // the weekly review: day (0 Sunday), time, and whether the orb offers reviews
    ratings: ['Morning routine', 'Deep work', 'Health', 'Sleep quality', 'Relationships']
  };
}

export function defaultState() {
  const t = today();
  const cards = {};
  DEFAULT_COLUMNS.forEach(c => { cards[c.id] = []; });
  return {
    v: 5,
    profile: { name: '', owner: '', username: '', avatar: '', onboarded: false, createdAt: t },   // name = the dashboard's; username + avatar = the signed-in person's
    settings: defaultSettings(),
    columns: deepClone(DEFAULT_COLUMNS),
    cards,
    tags: [],
    notes: [],                     // quick notes { id, t, at, ed?, del? }: merge.js mergeNotes
    activities: [],
    habits: [],
    goals: [],
    gym: { split: [], focus: [], track: [], targets: {}, weekGoal: 3 },  // your split, the lifts you followed, the ones on charts { key, m }, and targets: key -> measure -> { v, at, hit } (the history itself is on the device: see gym.js)
    shopping: [],                              // { id, name, kind, qty, bought, boughtAt, expires, life, expired }
    finance: { cats: deepClone(DEFAULT_CATS), rules: [] },   // the transactions themselves are not in this document (see fin.js)
    subs: [],
    days: {},          // date -> { sleep:{start,end,hrs}, efficacy, emojis:[], rest, goals:[{t,done}], tasksArchived }
    journal: {},       // date -> { w, l, f, e, sm, m (mood 1..5), g (three good things), fd (1 or 0: did yesterday's fix happen) }
    weekRatings: {},   // isoWeek -> { category: 1..5, _w, _l, _note, _one, _done ('yes'|'part'|'no', on the week that holds that _one), _wheel: { area: 1..5 }, _gs: { goalId: text } }
    sleep: { now: null, plan: null },   // now: { at, _m } the bed tap (at null = awake); plan: the bedtime ladder (sleepcalc.js)
    halfReviews: {},   // '2026-H2' -> { ratings: { area: 1..5 }, wins, learn, plan, more, less, next, dir, at }
    game: {
      start: t,                                          // scoreboard start
      campaign: { on: false, name: 'War Mode', start: t, len: 60, no: 1 },
      campaigns: [],                                     // archive
      days: {},                                          // date -> frozen verdict {x,s,v,ex,rd,h,tt,cb}
      missions: {},                                      // date -> {c,p[],f,src,at}
      friction: {},                                      // date -> hesitation count
      combo: {},                                         // date -> longest chain
      notif: {},                                         // rate-limit stamps
      holds: 0, folds: 0,
      foldDay: {},                                       // date -> folds that day (a campaign judges it)
      focusActId: null,
      pomo: null,                                        // the running Pomodoro session, if any (see pomocalc.js)
      pomoLog: [],                                       // finished sessions
      voiceLog: null                                     // today's lines from the rival: { date, lines: [{ at, kind, text }] }
    },
    lastActiveDay: t,
    tomb: {},
    _rev: 0, _at: 0, _dev: DEVICE_ID
  };
}

/** Starter content offered during onboarding. Ids are derived from names so
 *  two devices that both seed independently converge on the same rows. */
export function starterContent() {
  const t = today();
  const act = (name, emoji, color, weight, isEscape = false) =>
    ({ id: slug('act', name), name, emoji, color, weight, isEscape, isRunning: false, lastStart: 0, sessions: [] });
  const activities = [
    act('Deep Work', '', '#2BD4F0', 'deep'),
    act('Study', '', '#6FB1F0', 'deep'),
    act('Project', '', '#8B7CF6', 'deep'),
    act('Exercise', '', '#5FCB8B', 'deep'),
    act('Reading', '', '#56CFB2', 'deep'),
    act('Admin', '', '#A9A8A2', 'upkeep'),
    act('Cooking', '', '#F0A44B', 'upkeep'),
    act('Errands', '', '#F08CB4', 'upkeep'),
    act('Meal', '', '#C9A27A', 'tracked', true),
    act('Break', '', '#9AA0A8', 'tracked', true),
    act('Nap', '', '#7C86C8', 'tracked', true),
    act('Social Media', '', '#F26D63', 'tracked', true)
  ];
  const tag = (name, color, actName) => ({ id: slug('tag', name), name, color, activityId: slug('act', actName) });
  const tags = [
    tag('Work', '#2BD4F0', 'Deep Work'),
    tag('Study', '#6FB1F0', 'Study'),
    tag('Project', '#8B7CF6', 'Project'),
    tag('Health', '#5FCB8B', 'Exercise'),
    tag('Admin', '#A9A8A2', 'Admin')
  ];
  const hab = (name, difficulty, color, group, notes) =>
    ({ id: slug('hab', name), name, emoji: '', difficulty, color, schedule: { type: 'daily' }, startDate: t, history: {}, group, ...(notes ? { notes } : {}) });
  const habits = [
    hab('Get morning sunlight', 'easy', '#F0A44B', 'morning', '10 minutes outside within an hour of waking.'),
    hab('Move for 20 minutes', 'medium', '#F26D63', 'morning'),
    hab('Plan tomorrow', 'easy', '#8B7CF6', 'evening'),
    hab('Tidy up for 10 minutes', 'easy', '#56CFB2', 'evening'),
    hab('Screens off an hour before bed', 'medium', '#6FB1F0', 'bed'),
    hab('Read a book', 'easy', '#2BC4E0', 'bed'),
    hab('Drink 2 litres of water', 'easy', '#5FCB8B', 'none')
  ];
  return { activities, tags, habits };
}

/* ── normalise: fill anything a stored document is missing ── */
function fill(target, defaults) {
  Object.keys(defaults).forEach(k => {
    const dv = defaults[k];
    if (target[k] === undefined || target[k] === null) { target[k] = deepClone(dv); return; }
    if (dv && typeof dv === 'object' && !Array.isArray(dv) && typeof target[k] === 'object' && !Array.isArray(target[k])) fill(target[k], dv);
  });
  return target;
}
export function normalize(st) {
  const d = defaultState();
  const fresh = fill(st || {}, d);
  // Maps whose keys are data, not schema, must not be "filled": but they must exist.
  if (Array.isArray(fresh.notes)) fresh.notes = pruneNotes(fresh.notes);
  fresh.columns.forEach(c => { if (!fresh.cards[c.id]) fresh.cards[c.id] = []; });
  const order = fresh.settings.tabs.order.filter(t => ALL_TABS.includes(t));
  ALL_TABS.forEach(t => { if (!order.includes(t)) order.push(t); });
  fresh.settings.tabs.order = order;
  if (!Array.isArray(fresh.settings.ranks) || !fresh.settings.ranks.length) fresh.settings.ranks = deepClone(DEFAULT_RANKS);
  // Ranks from before levels existed: spread them over levels 1 to 100, in their old order.
  const rk = fresh.settings.ranks;
  if (rk.some(r => !(r.lv >= 1))) {
    rk.sort((a, b) => (a.at || 0) - (b.at || 0));
    const even = rk.length === DEFAULT_RANKS.length;       // the usual six: the usual bands
    rk.forEach((r, i) => { r.lv = i === 0 ? 1 : even ? DEFAULT_RANKS[i].lv : Math.min(99, 1 + Math.round(99 * Math.pow(i / rk.length, 1.7))); });
  }
  rk.forEach((r, i) => { if (!/^#[0-9a-f]{6}$/i.test(r.color || '')) r.color = RANK_COLORS[Math.min(RANK_COLORS.length - 1, Math.round(i / Math.max(1, rk.length - 1) * (RANK_COLORS.length - 1)))]; });
  // Master and Grand Master swapped colours, so the top rank is gold. Only ranks still on the old defaults move.
  const ms = rk.find(r => r.name === 'Master' && /^#f5b544$/i.test(r.color)), gm = rk.find(r => r.name === 'Grand Master' && /^#ff5d73$/i.test(r.color));
  if (ms && gm) { ms.color = '#FF5D73'; gm.color = '#F2C14C'; }
  // Level values from the trial of this version, which had its own cost per level: start from the defaults.
  if (fresh.settings.level.base !== undefined || fresh.settings.level.step !== undefined) fresh.settings.level = { ...DEFAULT_LEVEL };
  return fresh;
}

/* ── the live document ── */
let state = normalize(JSON.parse(lsGet(LS_KEY) || 'null'));
/** The day's turnover follows the working hours (see util.js). */
const syncClock = () => setDayOffset(dayOffsetFor(state.settings.window));
syncClock();
const listeners = new Set();

export const S = () => state;
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = kind => listeners.forEach(fn => { try { fn(kind); } catch (e) { console.error(e); } });

/* Two contexts on one device (a tab and the installed app) share
   localStorage but hold separate in-memory copies. A small marker records
   who wrote last; if it is not us, merge their copy in before writing so
   neither side silently overwrites the other. */
const MARK_KEY = 'hq.v5.mark';
let lastMark = lsGet(MARK_KEY);
function persist() {
  syncClock();
  const mark = lsGet(MARK_KEY);
  if (mark && mark !== lastMark) {
    try { const other = JSON.parse(lsGet(LS_KEY) || 'null'); if (other) state = normalize(mergeStates(state, other, DEVICE_ID)); } catch { /* unreadable: ours stands */ }
  }
  if (!lsSet(LS_KEY, JSON.stringify(state))) { emit('quota'); return; }
  lastMark = uid();
  lsSet(MARK_KEY, lastMark);
}
/** Another tab wrote: take its copy into memory without writing back. */
export function adoptFromStorage() {
  const mark = lsGet(MARK_KEY);
  if (!mark || mark === lastMark) return false;
  try {
    const other = JSON.parse(lsGet(LS_KEY) || 'null');
    if (!other) return false;
    state = normalize(other);
    syncClock();
    lastMark = mark;
    emit('replace');
    return true;
  } catch { return false; }
}
export function save() {
  state._rev = (state._rev || 0) + 1;
  state._at = Date.now();
  state._dev = DEVICE_ID;
  persist();
  emit('save');
}
export function saveQuiet() {
  persist();
  emit('quiet');
}
/** Swap the whole document (sync merge, import, reset). */
export function replaceState(next, kind = 'replace') {
  state = normalize(next);
  persist();
  emit(kind);
}
/** Test hook: point the store at an in-memory document. */
export function _setStateForTests(next) { state = normalize(next); syncClock(); return state; }
/** For code that changes the working hours and needs the new day at once. */
export const resyncClock = syncClock;

/** Stamp an item so a merge can tell which copy was edited last. */
export const touch = o => { if (o) o._m = Date.now(); return o; };
/** Record a deletion so a merge with an older copy cannot resurrect it. */
export const tombstone = id => { if (id != null) state.tomb[String(id)] = Date.now(); };
