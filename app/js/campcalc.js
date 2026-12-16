/* Campaign rules and judgement. Pure: no DOM, no store (only util.js), so it runs under node --test.
   A campaign is a signed set of rules. `rules` maps a rule id to its number (or true). Times are minutes of the working day;
   a deadline for a rule with number n is w0 + n, where w0 is the minute the window opens. */
import { addDays, daysBetween, fmtMinOfDay, pad } from './util.js';

/** vals = [Normal, Hard, War]; null = off in that preset. dir 1 = a higher number is harder, -1 = a lower one is. */
export const RULES = [
  { id: 'start',   pick: 'Start your first block within',     unit: 'min', vals: [60, 30, 20],       dir: -1, step: 5,  min: 5,  max: 180 },
  { id: 'food',    pick: 'No break before your first block',  unit: null,  vals: [null, true, true], dir: 1 },
  { id: 'mission', pick: 'Declare your mission within',       unit: 'min', vals: [60, 30, 15],       dir: -1, step: 5,  min: 5,  max: 180, needs: 'mission' },
  { id: 'floor',   pick: 'Focus at least',                    unit: 'hm',  vals: [0.75, 1, 1.25],    dir: 1,  step: 15, min: 60, max: 960, core: true },
  { id: 'long',    pick: 'One block of at least',             unit: 'min', vals: [null, 50, 60],     dir: 1,  step: 5,  min: 5,  max: 180 },
  { id: 'breaks',  pick: 'Breaks at most',                    unit: 'min', vals: [90, 60, 45],       dir: -1, step: 5,  min: 0,  max: 240 },
  { id: 'folds',   pick: 'Fold the break challenge at most',  unit: 'n',   vals: [2, 1, 0],          dir: -1, step: 1,  min: 0,  max: 5 },
  { id: 'debrief', pick: 'Save the evening debrief',          unit: null,  vals: [true, true, true], dir: 1 },
  { id: 'exec',    pick: 'Deliver your mission to at least',  unit: '%',   vals: [null, 70, 80],     dir: 1,  step: 5,  min: 5,  max: 100, core: true, needs: 'mission' },
  { id: 'habits',  pick: 'Habits done, at least',             unit: '%',   vals: [null, 90, 100],    dir: 1,  step: 5,  min: 5,  max: 100, needs: 'habits' },
  { id: 'social',  pick: 'Social media at most, by your own count', unit: 'min', vals: [null, 30, 15], dir: -1, step: 5,  min: 0,  max: 240 },
  { id: 'lock',    pick: 'Leaving a timer takes',             unit: 's',   vals: [180, 300, 600],    dir: 1,  step: 60, min: 60, max: 3600, daily: false },
  { id: 'bed',     pick: 'In bed by your sleep plan',         unit: null,  vals: [null, true, true], dir: 1, needs: 'sleep' }
];
export const rule = id => RULES.find(r => r.id === id);
export const PRESETS = {
  normal: { label: 'Normal', pct: 0.2,  fm: 2, len: 30, red: false, restCap: 2 },
  hard:   { label: 'Hard',   pct: 0.12, fm: 1, len: 30, red: true,  restCap: 1 },
  war:    { label: 'War',    pct: 0.07, fm: 1, len: 60, red: true,  restCap: 1 },
  custom: { label: 'Custom', pct: 0.15, fm: 1, len: 30, red: false, restCap: 1 }
};
const PI = { normal: 0, hard: 1, war: 2, custom: 1 };

export const floorMin = (hours, share) => Math.max(60, Math.round(hours * share * 60 / 15) * 15);
export const slipsFor = (len, preset) => Math.max(2, Math.round(len * (PRESETS[preset] || PRESETS.hard).pct));
export const offered = ctx => RULES.filter(r => !r.needs || ctx[r.needs]);

function valueIn(r, col, ctx) {
  const v = r.vals[col];
  return v == null ? null : r.id === 'floor' ? floorMin(ctx.hours, v) : v;
}
/** The softest number the rule may take: Normal's, or Hard's when Normal has the rule off. */
export const softest = (id, ctx) => { const r = rule(id); return valueIn(r, 0, ctx) ?? valueIn(r, 1, ctx); };
export function presetRules(preset, ctx) {
  const col = PI[preset] ?? 1, out = {};
  offered(ctx).forEach(r => {
    if (preset === 'hard' && r.id === 'social') return;
    if (preset === 'custom' && r.id === 'social') return;
    const v = valueIn(r, col, ctx);
    if (v != null) out[r.id] = v;
  });
  return out;
}
export const BAD_SET = 'Keep at least three rules, and one of them must be Focus at least or Deliver your mission.';
const daily = rules => Object.keys(rules).filter(id => rule(id) && rule(id).daily !== false);
export function validate(rules, ctx) {
  const ids = daily(rules);
  if (ids.length < 3 || !(ids.includes('floor') || ids.includes('exec'))) return BAD_SET;
  for (const id of Object.keys(rules)) {
    const r = rule(id); if (!r) return `${id} is not a rule.`;
    const v = rules[id], soft = softest(id, ctx);
    if (r.unit == null) continue;
    if (typeof v !== 'number' || !isFinite(v) || v < r.min || v > r.max) return `${r.pick} must sit between ${fmtVal(id, r.min)} and ${fmtVal(id, r.max)}.`;
    if (soft != null && r.dir * (v - soft) < 0) return `${r.pick} cannot go softer than ${fmtVal(id, soft)}.`;
  }
  return '';
}

/* ── words ── */
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const numWord = n => (Number.isInteger(n) && n >= 0 && n <= 20 ? WORDS[n] : String(n));
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
export function spokenMins(min) {
  min = Math.round(min);
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} minute${m === 1 ? '' : 's'}`;
  if (!m) return `${h} hour${h === 1 ? '' : 's'}`;
  return h === 1 ? `1 hour ${m} minutes` : `${h} hours ${m}`;
}
/** "six hours", "four and a half hours", else minutes spoken out. */
export function spokenHours(min) {
  const h = min / 60;
  return Number.isInteger(h) ? `${numWord(h)} hour${h === 1 ? '' : 's'}` : Number.isInteger(h - 0.5) ? `${numWord(Math.floor(h))} and a half hours` : spokenMins(min);
}
export function spokenNum(x) {
  if (!x) return 'none';
  const w = Math.floor(x), half = x % 1 >= 0.5;
  return w ? numWord(w) + (half ? ' and a half' : '') : 'a half';
}
export function spokenSlips(x) {
  const w = Math.floor(x), half = x % 1 >= 0.5;
  if (!w) return half ? 'half a slip' : 'no slips';
  return `${numWord(w)} slip${w === 1 ? '' : 's'}${half ? ' and a half' : ''}`;
}
const hm = (min, pad0) => { const h = Math.floor(min / 60), m = min % 60; return m ? `${h}h ${pad0 ? pad(m) : m}` : `${h}h${pad0 ? ' 00' : ''}`; };
export function fmtVal(id, n) {
  const r = rule(id);
  if (!r || r.unit == null) return '';
  if (r.unit === 'hm') return hm(n, true);
  if (id === 'folds') return `${n} a day`;
  if (r.unit === '%') return `${n}%`;
  if (r.unit === 's') return `${Math.round(n / 60)} min`;
  return `${n} min`;
}
/** The rule as a sentence for the day view. */
export function dailyLabel(id, n, o = {}) {
  const clock = m => fmtMinOfDay(m, o.h24 !== false);
  switch (id) {
    case 'start': return `Start your first block by ${clock((o.w0 || 0) + n)}`;
    case 'food': return 'No break before your first block';
    case 'mission': return `Declare your mission by ${clock((o.w0 || 0) + n)}`;
    case 'floor': return `Focus at least ${hm(n, false)}`;
    case 'long': return `One block of at least ${n} min`;
    case 'breaks': return `Breaks at most ${n} min`;
    case 'folds': return n === 0 ? 'Never fold the break challenge' : n === 1 ? 'Fold at most once' : n === 2 ? 'Fold at most twice' : `Fold at most ${n} times`;
    case 'debrief': return 'Save the evening debrief';
    case 'exec': return `Deliver at least ${n}% of your mission${o.crit ? ', the critical objective included' : ''}`;
    case 'habits': return `Do at least ${n}% of your habits`;
    case 'social': return `Social media at most ${n} min, by your own count`;
    case 'lock': return `Leaving a timer takes ${n / 60} min`;
    case 'bed': return `In bed by ${fmtMinOfDay(((o.goal || 0) + 30 + 720) % 1440, o.h24 !== false)} last night`;   // goal is in night minutes (after noon)
    default: return id;
  }
}

/* ── judgement ── */
const CORE = ['floor', 'exec'];
/** f: the day's facts (see the engine's campaignFacts). */
export function ruleState(id, n, f) {
  const out = (state, now = null, goal = null) => ({ state, now, goal });
  if (id === 'start' || id === 'mission') {
    const goal = f.w0 + n, fact = id === 'start' ? f.firstDeep : f.missionAt;
    if (f.signedMin != null && f.signedMin > goal) return { state: 'held', now: null, goal, skip: true };
    if (fact != null) return out(fact <= goal ? 'held' : 'broken', fact, goal);
    if (f.now > goal) return out('broken', null, goal);
    return out(f.now >= goal - Math.max(10, 0.15 * n) ? 'risk' : 'open', null, goal);
  }
  if (id === 'food') {
    if (f.firstEscape != null && (f.firstDeep15 == null || f.firstEscape < f.firstDeep15)) return out('broken', f.firstEscape);
    return out(f.firstDeep15 != null || f.final ? 'held' : 'open', f.firstEscape);
  }
  if (id === 'breaks' || id === 'folds' || id === 'social') {
    const v = id === 'breaks' ? f.escapeMin : id === 'folds' ? f.folds : f.social;
    if (v > n) return out('broken', v, n);
    return out(id === 'folds' ? (n > 0 && v === n ? 'risk' : 'held') : v >= 0.85 * n && n > 0 ? 'risk' : 'held', v, n);
  }
  if (id === 'bed') {
    if (f.bedMin != null) return out(f.bedMin <= (f.bedGoal ?? 0) + 30 ? 'held' : 'broken', f.bedMin, (f.bedGoal ?? 0) + 30);
    return out(f.final ? 'broken' : 'open', null, (f.bedGoal ?? 0) + 30);
  }
  if (id === 'lock') return out('held');
  const v = { floor: f.focusMin, long: f.longestMin, exec: f.exec, habits: f.habitsPct, debrief: f.debrief }[id];
  let met = id === 'debrief' ? !!v : id === 'habits' ? v == null || v >= n : v != null && v >= n;
  if (id === 'exec' && f.crit && !f.critDone) met = false;
  if (met) return out('held', typeof v === 'number' ? v : null, n);
  if (f.final) return out('broken', typeof v === 'number' ? v : null, n);
  return out(f.now >= f.w0 + 0.85 * (f.wEnd - f.w0) ? 'risk' : 'open', typeof v === 'number' ? v : null, n);
}
export function judgeDay(rules, f) {
  const b = [];
  Object.keys(rules).forEach(id => { if (id !== 'lock' && rule(id) && ruleState(id, rules[id], f).state === 'broken') b.push(id); });
  return { b };
}
export const slipCost = b => (!b.length ? 0 : b.length === 1 && !CORE.includes(b[0]) ? 0.5 : 1);

/** The rules in force on a date: the signed set with every ease whose date has come. */
export function rulesOn(c, date) {
  const out = { ...(c.rules || {}) };
  (c.eased || []).slice().sort((a, b) => a.at - b.at).forEach(e => {
    if (e.id === 'end' || e.eff > date) return;
    if (e.to === false) delete out[e.id]; else out[e.id] = e.to;
  });
  return out;
}
export const endEff = c => { const e = (c.eased || []).filter(x => x.id === 'end').map(x => x.eff).sort()[0]; return e || null; };
export function easeEffective({ today, now, signedAt, end, past }) {
  if (past || now - signedAt < 864e5 || daysBetween(today, end) < 7) return today;
  return addDays(today, 7);
}
export function standing(rows, allowed) {
  const s = { held: 0, half: 0, broken: 0, rest: 0, fm: 0, used: 0, left: 0, past: false, run: 0, best: 0 };
  rows.forEach(r => {
    const cr = r.cr;
    if (!cr) return;
    if (r.v === 'R') { s.rest++; if (cr.fm) { s.fm++; s.rest--; } return; }   // neither breaks nor extends a run
    s.used += cr.c;
    if (cr.c === 0) { s.held++; s.run++; s.best = Math.max(s.best, s.run); } else { s.run = 0; if (cr.c === 0.5) s.half++; else s.broken++; }
  });
  s.left = Math.max(0, allowed - s.used); s.past = s.used > allowed;
  return s;
}
export function dayKinds(c, days, today) {
  const out = [], end = addDays(c.start, c.len - 1);
  for (let d = c.start; d <= end; d = addDays(d, 1)) {
    const row = days[d];
    let k = d === today ? 't' : d > today ? 'f' : 'f';
    if (d < today && row && row.cr) k = row.v === 'R' ? 'r' : row.cr.c >= 1 ? 's' : row.cr.c > 0 ? 'hs' : 'h';
    out.push({ date: d, k });
  }
  return out;
}
