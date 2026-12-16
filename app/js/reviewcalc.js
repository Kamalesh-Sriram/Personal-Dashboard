/* REVIEW CALC: period keys, question lists, answers, numbers, due logic and the day log. DOM-free. */
import { S } from './store.js';
import * as E from './engine.js';
import { today, addDays, parseYmd, fmtDate, avg, daysBetween } from './util.js';

/** ISO week key, e.g. 2026-W46: ratings are kept per week. */
export function weekKey(date = today()) {
  const d = parseYmd(date), day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day + 3);
  const first = new Date(d.getFullYear(), 0, 4);
  const wk = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-W${String(wk).padStart(2, '0')}`;
}
export function weekRange(key) {
  const y = +key.slice(0, 4), wk = +key.slice(-2);
  const jan4 = new Date(y, 0, 4), mon = new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7));
  const from = addDays(`${y}-01-01`, Math.round((mon - new Date(y, 0, 1)) / 86400000) + (wk - 1) * 7);
  return { from, to: addDays(from, 6) };
}
export const weekShift = (key, n) => weekKey(addDays(weekRange(key).from, n * 7));
export function fmtRange(key) {
  const { from, to } = weekRange(key), a = parseYmd(from), b = parseYmd(to);
  const dm = d => fmtDate(d, { day: 'numeric', month: 'long' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${dm(to)}` : `${dm(from)} to ${dm(to)}`;
}

/* ── HALF-YEAR REVIEW ──
   Twice a year, January to June and July to December. The numbers come from the
   dashboard; the writing follows four well-tried methods: a Wheel of Life rating of
   each area (compared with the half before), an After Action Review (what was meant
   to happen against what did, and why), Tim Ferriss's Past Year Review (what gave
   energy and what drained it), and a check that the direction still holds. */
export const HALF_AREAS = ['Work and study', 'Health', 'Relationships', 'Money', 'Growth', 'Fun and rest'];
export const HALF_QS = [
  ['wins', 'Wins worth remembering', 'What went well, big or small'],
  ['learn', 'What I know now that I did not six months ago', 'Lessons, about the work and about myself'],
  ['plan', 'What I set out to do, what actually happened, and why they differ', 'The plan at the start of the half against how it went'],
  ['more', 'What gave me energy: do more of it', 'The people, work and habits behind the best weeks'],
  ['less', 'What drained me: do less of it, or stop', 'The people, work and habits behind the worst weeks'],
  ['next', 'The few things that matter most in the next six months', 'Three at most'],
  ['dir', 'Is this still the direction I want? What changes?', 'The life this is meant to build, and whether the work still leads there']
];
export const halfOf = date => `${date.slice(0, 4)}-H${+date.slice(5, 7) <= 6 ? 1 : 2}`;
export const halfRange = key => { const y = key.slice(0, 4), h = key.slice(-1) === '1'; return { from: `${y}-${h ? '01-01' : '07-01'}`, to: `${y}-${h ? '06-30' : '12-31'}` }; };
export const halfShift = (key, n) => { let y = +key.slice(0, 4), h = +key.slice(-1) - 1 + n; y += Math.floor(h / 2); h = ((h % 2) + 2) % 2; return `${y}-H${h + 1}`; };
export const halfName = key => { const y = key.slice(0, 4); return key.slice(-1) === '1' ? `January to June ${y}` : `July to December ${y}`; };
export const halfWritten = r => !!r && (HALF_QS.some(([k]) => (r[k] || '').trim()) || Object.keys(r.ratings || {}).length > 0);
/** The half to show: the current one, unless the last one ended under a month ago and is not written yet. */
export function halfDefault(date = today()) {
  const cur = halfOf(date), prev = halfShift(cur, -1);
  return date <= addDays(halfRange(prev).to, 31) && !halfWritten(S().halfReviews[prev]) ? prev : cur;
}
/** Is a half's review due: its last two weeks, or the month after it, with nothing written. */
export function halfDue(key, date = today()) {
  const { to } = halfRange(key);
  return date >= addDays(to, -13) && date <= addDays(to, 31) && !halfWritten(S().halfReviews[key]);
}
export function halfStats(key) {
  const st = S(), g = st.game, { from, to } = halfRange(key), end = to < today() ? to : today();
  let focus = 0, tasks = 0, due = 0, done = 0, w = 0, l = 0, days = 0, ms = 0;
  const sleep = [], months = {};
  for (let d = from; d <= end; d = addDays(d, 1)) {
    days++;
    const f = E.focusMsOn(d); focus += f; months[d.slice(0, 7)] = (months[d.slice(0, 7)] || 0) + f;
    tasks += E.tasksDoneOn(d);
    const v = g.days[d]; if (v) { if (v.v === 'W') w++; else if (v.v === 'L') l++; }
    if (!E.isRest(d)) { const dd = E.habitsDue(d); due += dd.length; done += dd.filter(h => h.history[d] === 'done').length; }
    const log = st.days[d] || {}; if (log.sleep && log.sleep.hrs) sleep.push(log.sleep.hrs);
  }
  st.goals.forEach(gl => (gl.milestones || []).forEach(m => { if (m.doneAt && m.doneAt >= from && m.doneAt <= end) ms++; }));
  const best = Object.entries(months).sort((a, b) => b[1] - a[1])[0];
  return { days: Math.max(0, days), focus, tasks, w, l, ms, habitPct: due ? Math.round(done / due * 100) : null,
    sleep: sleep.length ? Math.round(avg(sleep) * 10) / 10 : null, best: best && best[1] > 0 ? best : null, started: from <= today() };
}
export function halfText(key) {
  const st = S(), r = st.halfReviews[key] || {}, x = halfStats(key), rt = r.ratings || {};
  const lines = [`${st.profile.name || 'Dashboard'}: half-year review, ${halfName(key)}`, '',
    `Deep focus: ${Math.round(x.focus / 3600000)}h`, `Days won - lost: ${x.w}-${x.l}`, `Habits kept: ${x.habitPct === null ? 'n/a' : x.habitPct + '%'}`,
    `Tasks done: ${x.tasks}`, `Milestones cleared: ${x.ms}`, `Average sleep: ${x.sleep === null ? 'not logged' : x.sleep + 'h'}`, '',
    'Where each area stands (1-5): ' + HALF_AREAS.map(a => `${a} ${rt[a] || '-'}`).join(', ')];
  HALF_QS.forEach(([k, label]) => { if ((r[k] || '').trim()) lines.push('', label, r[k].trim()); });
  return lines.join('\n');
}

/* ── spoken numbers ── */
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
export const num = n => (Number.isInteger(n) && n >= 0 && n <= 10 ? WORDS[n] : String(n));
export const ordinal = n => (n >= 1 && n <= 10 ? ORD[n] : `number ${n}`);
/** The user's own text, ready to sit inside a sentence. */
export const clause = s => String(s || '').trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
export function spokenDur(ms) {
  const m = Math.round(ms / 60000);
  if (ms < 60000) return 'under a minute';
  if (m >= 600) return `${Math.round(ms / 3600000)} hours`;
  const h = Math.floor(m / 60), r = m % 60, p = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return h && r ? `${p(h, 'hour')} and ${p(r, 'minute')}` : h ? p(h, 'hour') : p(r, 'minute');
}
