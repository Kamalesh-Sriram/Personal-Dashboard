/* REVIEW CALC: period keys, question lists, answers, numbers, due logic and the day log. DOM-free. */
import { S } from './store.js';
import * as E from './engine.js';
import { today, addDays, parseYmd, fmtDate, avg, daysBetween, dateOf, minOfDay, clockToDayMin } from './util.js';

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

/* ══════════════════════ THE QUESTIONS ══════════════════════
   One list per scale drives both the orb's flow and the manual form.
   `ask`/`label` may be a function of the facts. `form: true` = manual form only; `flow: true` = orb flow only. */
const first = (s, n) => String(s || '').trim().slice(0, n);
const shadowName = () => S().settings.labels.shadow || 'The Shadow';
const lowerThe = s => s.replace(/^The /, 'the ');
const taskWord = n => `${num(n)} ${n === 1 ? 'task' : 'tasks'}`;
const wholeOrDigits = x => (Number.isInteger(x) ? num(x) : String(x));
const r1 = x => Math.round(x * 10) / 10;
const weekdayLong = d => fmtDate(d, { weekday: 'long' });
const weekdayShort = d => fmtDate(d, { weekday: 'short' });
/** The day a weekly review is due: the review weekday inside that ISO week. */
export const reviewDay = key => addDays(weekRange(key).from, ((Number(S().settings.review && S().settings.review.weekDay) || 0) + 6) % 7);

const yesterdayOf = key => S().journal[addDays(key, -1)] || {};
const missionOn = d => S().game.missions[d] || null;

export const REVIEWS = {
  day: [
    { k: 'fd', kind: 'choice2', when: f => !!f.yFix, beat: () => '',
      ask: f => `Yesterday you said: ${clause(f.yFix)}. Did you do it?`, label: f => `Did you do yesterday's fix: ${clause(f.yFix)}?` },
    { k: 'me', kind: 'pair', flow: true, ask: 'How did today go?', label: 'Mood and energy', beat: (c) => dayBeat(c.key),
      pairs: [{ k: 'm', label: 'How did today feel?' }, { k: 'e', label: 'How much energy did you have?' }] },
    { k: 'e', kind: 'rate', form: true, label: 'Energy, out of five', ask: 'How much energy did you have today, out of five?' },
    { k: 'm', kind: 'rate', form: true, label: 'Mood, out of five', ask: 'How did the day feel, out of five?' },
    { k: 'g', kind: 'text', label: 'Three good things, and why one mattered', ask: 'Name three good things from today. Then say why one of them mattered.', ph: 'Say it in a line or two' },
    { k: 'l', kind: 'text', label: 'What went wrong', ask: 'What went wrong?', ph: 'Say it in a line or two' },
    { k: 'f', kind: 'line', label: 'The fix for tomorrow', ask: 'What is the one fix for tomorrow?', ph: 'Say it in a line or two' },
    { k: 'tc', kind: 'line', when: f => f.mission && f.isToday, label: "Tomorrow's critical objective", ask: "What is tomorrow's one critical objective?", ph: 'Say it in a line or two' },
    { k: 'tf', kind: 'line', form: true, when: f => f.mission && f.isToday, label: "Tomorrow's fallback", ask: "What is tomorrow's fallback?", ph: 'Say it in a line or two' },
    { k: 'sm', kind: 'num', when: f => f.mission && f.social, label: 'Minutes lost to social media', ask: 'How many minutes did social media take today?', ph: 'Minutes' }
  ],
  week: [
    { k: '_done', kind: 'choice3', when: f => !!f.lastOne, beat: () => '',
      ask: 'Did it happen?', label: f => `Last week's one thing: ${clause(f.lastOne)}. Did it happen?`,
      beatFn: f => `Last week you said your one thing was ${clause(f.lastOne)}.` },
    { k: 'ratings', kind: 'rates', rows: f => f.cats, ask: 'Rate each part of your week out of five.', label: 'Rate each part of your week out of five', beat: c => weekBeat(c.key) },
    { k: '_wheel', kind: 'rates', when: f => f.firstOfMonth, rows: () => HALF_AREAS, ask: 'Rate each area of your life out of five.', label: 'Your wheel for the new month',
      beatFn: () => 'It is a new month. Here is your wheel again.' },
    { k: '_w', kind: 'text', label: 'The best part of the week', ask: 'What was the best part of your week?', ph: 'Say it in a line or two', beat: c => quoteBeat(c.key) },
    { k: '_l', kind: 'text', label: 'What got in the way', ask: 'What got in the way?', ph: 'Say it in a line or two' },
    { k: '_note', kind: 'text', label: 'What got pushed, and which day it goes to', ask: 'What got pushed, and which day does it go to next week?', ph: 'Say it in a line or two' },
    { k: '_gs', kind: 'text', perGoal: true, when: f => f.goals.length > 0, ask: 'What did you move on this goal, and what is its next small step?', ph: 'Say it in a line or two' },
    { k: '_one', kind: 'line', label: 'The one thing that matters most next week', ask: 'What is the one thing that matters most next week?', ph: 'Say it in a line or two' }
  ],
  half: [
    { k: 'ratings', kind: 'rates', rows: () => HALF_AREAS, ask: 'Rate each area of your life out of five.', label: 'Where each area stands', beat: c => halfBeat(c.key) },
    ...[['plan', 'What did you set out to do, what actually happened, and why do they differ?'], ['wins', 'What are the wins worth remembering?'],
        ['learn', 'What do you know now that you did not six months ago?'], ['more', 'What gave you energy? What should you do more of?'],
        ['less', 'What drained you? What should you do less of, or stop?'], ['next', 'What are the few things that matter most in the next six months? Three at most.'],
        ['dir', 'Is this still the direction you want? What changes?']]
      .map(([k, ask]) => { const h = HALF_QS.find(x => x[0] === k); return { k, kind: 'text', ask, label: h[1], ph: h[2] }; })
  ]
};

/* ── numbers for a period (day and half join in periodStats below) ── */
function weekStatsFor(key) {
  const st = S(), t = today(), { from, to: sun } = weekRange(key), to = sun < t ? sun : t;
  const n = Math.max(0, daysBetween(from, to) + 1), pFrom = addDays(from, -7);
  const days = [];
  let focus = 0, prevFocus = 0, tasks = 0, due = 0, done = 0, w = 0, l = 0, rest = 0;
  const sleep = [], mood = [], energy = [], pMood = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i), future = d > t, f = future ? 0 : E.focusMsOn(d);
    days.push({ d, focus: f, future, isToday: d === t });
    if (future) continue;
    focus += f; tasks += E.tasksDoneOn(d);
    const j = st.journal[d] || {}; if (j.m) mood.push(j.m); if (j.e) energy.push(j.e);
    if (E.isRest(d)) { rest++; continue; }
    const dd = E.habitsDue(d); due += dd.length; done += dd.filter(h => h.history[d] === 'done').length;
    const v = st.game.days[d]; if (v) { if (v.v === 'W') w++; else if (v.v === 'L') l++; }
    const lg = st.days[d] || {}; if (lg.sleep && lg.sleep.hrs) sleep.push(lg.sleep.hrs);
  }
  for (let i = 0; i < 7; i++) { const d = addDays(pFrom, i), j = st.journal[d] || {}; if (i < n) prevFocus += E.focusMsOn(d); if (j.m) pMood.push(j.m); }
  const m = a => (a.length ? r1(avg(a)) : null);
  const r = st.weekRatings[key] || {};
  return { from, to, days, focus, prevFocus, tasks, habitPct: due ? Math.round(done / due * 100) : null, w, l, rest,
    sleep: sleep.length ? r1(avg(sleep)) : null, mood: m(mood), moodN: mood.length, prevMood: m(pMood), prevMoodN: pMood.length,
    energy: m(energy), energyN: energy.length, w_: r._w };
}
export function periodStats(scale, key) {
  if (scale === 'week') return weekStatsFor(key);
  const st = S();
  if (scale === 'day') {
    const due = E.habitsDue(key), v = st.game.days[key], j = st.journal[key] || {};
    return { focus: E.focusMsOn(key), prevFocus: E.focusMsOn(addDays(key, -1)), tasks: E.tasksDoneOn(key),
      habitsDone: due.filter(h => h.history[key] === 'done').length, habitsDue: due.length, rest: E.isRest(key), v: v ? v.v : null,
      you: v ? v.x : E.dayScore(key).total, shadow: v ? v.s : (key <= today() ? E.shadowXP(key) : 0),
      efficacy: (st.days[key] || {}).efficacy ?? (key === today() ? E.autoEfficacy(st, key) : null), mood: j.m || null, energy: j.e || null };
  }
  const x = halfStats(key), { from, to } = halfRange(key), end = to < today() ? to : today();
  const n = Math.max(0, daysBetween(from, end) + 1), pFrom = halfRange(halfShift(key, -1)).from;
  let prevFocus = 0; for (let i = 0; i < n; i++) prevFocus += E.focusMsOn(addDays(pFrom, i));
  const months = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(+from.slice(0, 4), +from.slice(5, 7) - 1 + i, 1), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    let f = 0; if (ym + '-01' <= end) for (let c = ym + '-01'; c.slice(0, 7) === ym && c <= end; c = addDays(c, 1)) f += E.focusMsOn(c);
    months.push({ ym, label: d.toLocaleDateString('en-GB', { month: 'short' }), focus: f, future: ym + '-01' > end });
  }
  return { ...x, prevFocus, months };
}

/* ── spoken beats ── */
function dayBeat(key) {
  const st = S(), t = today();
  if (key > t) return '';
  const when = key === t ? 'today' : key === addDays(t, -1) ? 'yesterday' : `on ${weekdayLong(key)}`;
  const focus = E.focusMsOn(key), tasks = E.tasksDoneOn(key), out = [];
  if (focus > 0 && tasks > 0) out.push(`You locked in ${spokenDur(focus)} ${when} and finished ${taskWord(tasks)}.`);
  else if (focus > 0) out.push(`You locked in ${spokenDur(focus)} ${when}.`);
  else if (tasks > 0) out.push(`You finished ${taskWord(tasks)} ${when}.`);
  if (st.settings.modules.shadow && !E.isRest(key)) {
    const v = st.game.days[key], you = v ? v.x : E.dayScore(key).total, sh = v ? v.s : E.shadowXP(key);
    if (you > 0 || focus > 0 || tasks > 0) {
      const gap = you - sh, name = shadowName();
      out.push(gap > 0 ? `You beat ${lowerThe(name)} by ${gap} XP.` : gap < 0 ? `${name} was ${-gap} XP ahead.` : `You and ${lowerThe(name)} finished level.`);
    }
  }
  return out.join(' ');
}
function weekBeat(key) {
  const x = weekStatsFor(key), out = [];
  if (!x.focus && !x.tasks && x.habitPct === null)
    return (S().profile.createdAt || '') >= x.from ? 'This is your first week, so there are no numbers yet.' : 'There are no numbers for this week yet.';
  if (x.focus > 0) {
    const d = x.focus - x.prevFocus;
    out.push(`You locked in ${spokenDur(x.focus)}` + (!x.prevFocus ? '.' : d > 0 ? `, ${spokenDur(d)} more than last week.` : d < 0 ? `, ${spokenDur(-d)} less than last week.` : ', the same as last week.'));
  }
  if (x.habitPct !== null && x.tasks > 0) out.push(`You kept ${x.habitPct} percent of your habits and finished ${taskWord(x.tasks)}.`);
  else if (x.habitPct !== null) out.push(`You kept ${x.habitPct} percent of your habits.`);
  else if (x.tasks > 0) out.push(`You finished ${taskWord(x.tasks)}.`);
  if (x.moodN >= 3) {
    const d = x.prevMoodN >= 3 ? r1(x.mood - x.prevMood) : null;
    out.push(`Your mood averaged ${wholeOrDigits(x.mood)} this week` + (d === null ? '.' : d > 0 ? `, ${wholeOrDigits(d)} up on last week.` : d < 0 ? `, ${wholeOrDigits(-d)} down on last week.` : ', the same as last week.'));
  }
  return out.join(' ');
}
function quoteBeat(key) {
  const { from } = weekRange(key), cand = [];
  for (let i = 0; i < 7; i++) { const d = addDays(from, i), j = S().journal[d] || {}; [j.w, j.g].forEach(t => { if (t && t.trim()) cand.push({ d, t: t.trim() }); }); }
  if (!cand.length) return '';
  const best = cand.sort((a, b) => b.t.length - a.t.length)[0];
  return `On ${weekdayLong(best.d)} you wrote: "${first(best.t, 80)}"`;
}
function halfBeat(key) {
  const x = halfStats(key), { from, to } = halfRange(key);
  if (!x.focus && !x.tasks && x.habitPct === null && !x.w && !x.l) return '';
  const st = S(), dm = d => fmtDate(d, { day: 'numeric', month: 'long' });
  let s = (to < today() ? `From ${dm(from)} to ${dm(to)}` : `Since ${dm(from)}`) + ` you locked in ${spokenDur(x.focus)}`;
  if (st.settings.modules.shadow && (x.w || x.l)) s += `, won ${x.w} days to ${lowerThe(shadowName())}'s ${x.l}`;
  if (x.habitPct !== null) s += ` and kept ${x.habitPct} percent of your habits`;
  s += '.';
  if (x.best) s += ` Your best month was ${new Date(+x.best[0].slice(0, 4), +x.best[0].slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long' })}.`;
  return s;
}
/** The first step's beat: the Day log window's spoken line. */
export function beatFor(scale, key) { const s = stepsFor(scale, key); return s.length ? (s.find(x => x.beat) || { beat: '' }).beat : ''; }

/* ── facts, steps ── */
export function factsFor(scale, key) {
  const st = S();
  if (scale === 'day') {
    const y = yesterdayOf(key);
    return { yFix: y.f && y.fd == null ? y.f : '', mission: !!st.settings.modules.mission, social: (st.settings.xp.socialPerMin || 0) > 0, isToday: key === today() };
  }
  if (scale === 'week') {
    const prev = st.weekRatings[weekShift(key, -1)] || {}, rd = reviewDay(key);
    const open = st.goals.filter(g => E.goalUnits(g).pct < 100);
    return { lastOne: prev._one || '', firstOfMonth: +rd.slice(8) <= 7, goals: open.length <= 2 ? open : open.slice(0, 1), cats: st.settings.ratings };
  }
  return {};
}
export function stepsFor(scale, key) {
  const f = factsFor(scale, key), ctx = { key }, res = v => (typeof v === 'function' ? v(f) : v), out = [];
  (REVIEWS[scale] || []).forEach(q => {
    if (q.form || (q.when && !q.when(f))) return;
    const base = { q, kind: q.kind, ph: q.ph, label: res(q.label), rows: q.rows ? q.rows(f) : null, pairs: q.pairs || null };
    if (q.perGoal) { f.goals.forEach(g => out.push({ ...base, k: `_gs:${g.id}`, beat: `${g.name} is at ${E.goalUnits(g).pct} percent.`, ask: q.ask, label: `${g.name}: what moved, and the next small step` })); return; }
    out.push({ ...base, k: q.k, ask: res(q.ask), beat: q.beatFn ? q.beatFn(f) : q.beat ? q.beat(ctx) : '' });
  });
  return out;
}
/** The fields of the manual form: every question that holds, goal fields expanded. */
export function fieldsFor(scale, key) {
  const f = factsFor(scale, key), res = v => (typeof v === 'function' ? v(f) : v), out = [];
  (REVIEWS[scale] || []).forEach(q => {
    if (q.flow || (q.when && !q.when(f))) return;
    if (q.perGoal) { f.goals.forEach(g => out.push({ k: `_gs:${g.id}`, kind: 'text', label: `${g.name}: what moved, and the next small step`, ph: q.ph })); return; }
    out.push({ k: q.k, kind: q.kind, label: res(q.label), ph: q.ph, rows: q.rows ? q.rows(f) : null });
  });
  return out;
}

/* ── answers ── */
const jr = d => S().journal[d] || (S().journal[d] = {});
const wr = k => S().weekRatings[k] || (S().weekRatings[k] = {});
const hr = k => S().halfReviews[k] || (S().halfReviews[k] = {});
export function answerOf(scale, key, k) {
  const st = S();
  if (scale === 'day') {
    if (k === 'fd') return (st.journal[addDays(key, -1)] || {}).fd;
    if (k === 'tc' || k === 'tf') { const m = missionOn(addDays(key, 1)); return m && m[k === 'tc' ? 'c' : 'f'] ? m[k === 'tc' ? 'c' : 'f'].t || undefined : undefined; }
    return (st.journal[key] || {})[k];
  }
  if (scale === 'week') {
    const r = st.weekRatings[key] || {};
    if (k === '_done') return (st.weekRatings[weekShift(key, -1)] || {})._done;
    if (k === 'ratings') { const o = {}; Object.keys(r).forEach(n => { if (!n.startsWith('_') && +r[n] > 0) o[n] = r[n]; }); return o; }
    if (k === '_wheel') return r._wheel || {};
    if (k.startsWith('_gs:')) return (r._gs || {})[k.slice(4)];
    return r[k];
  }
  const r = st.halfReviews[key] || {};
  return k === 'ratings' ? r.ratings || {} : r[k];
}
const isSet = v => v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length);
export function setAnswer(scale, key, k, value, sub) {
  const text = typeof value === 'string' ? value.trim() : value;
  const same = (a, b) => (a === undefined || a === '' ? b === undefined || b === '' : a === b);
  if (scale === 'day') {
    if (k === 'fd') { if (same((S().journal[addDays(key, -1)] || {}).fd, text)) return false; jr(addDays(key, -1)).fd = text; return true; }
    if (k === 'tc' || k === 'tf') {
      const day = addDays(key, 1), ex = missionOn(day), slot = k === 'tc' ? 'c' : 'f';
      if (same(ex && ex[slot] && ex[slot].t, text)) return false;
      if (!ex) S().game.missions[day] = { c: { t: '', done: false }, p: [], f: { t: '', done: false }, src: 'night', at: Date.now() };
      const m = S().game.missions[day];
      m[slot] = { ...(m[slot] || { done: false }), t: text || '' }; m.at = Date.now();
      return true;
    }
    const e = S().journal[key] || {};
    let v = text;
    if (k === 'e' || k === 'm') v = clampN(+text || 0, 0, 5);
    else if (k === 'sm') v = clampN(+text || 0, 0, 1440);
    if (same(e[k], v || undefined)) return false;
    if (!v) { delete jr(key)[k]; } else jr(key)[k] = v;
    return true;
  }
  if (scale === 'week') {
    if (k === '_done') { const p = weekShift(key, -1); if (same((S().weekRatings[p] || {})._done, text)) return false; wr(p)._done = text; return true; }
    if (k === 'ratings') {
      const r = S().weekRatings[key] || {}, v = +text || 0; if ((r[sub] || 0) === v && (r[sub] !== undefined || !v)) return false;
      if (v === 0 && r[sub] === undefined) return false; wr(key)[sub] = v; return true;
    }
    if (k === '_wheel') {
      const cur = (S().weekRatings[key] || {})._wheel || {}, v = +text || 0; if ((cur[sub] || 0) === v) return false;
      const w = wr(key); w._wheel = { ...(w._wheel || {}) }; if (v) w._wheel[sub] = v; else delete w._wheel[sub]; if (!Object.keys(w._wheel).length) delete w._wheel; return true;
    }
    if (k.startsWith('_gs:')) {
      const id = k.slice(4), cur = ((S().weekRatings[key] || {})._gs || {})[id];
      if (same(cur, text)) return false;
      const w = wr(key); w._gs = { ...(w._gs || {}) }; if (text) w._gs[id] = text; else delete w._gs[id]; if (!Object.keys(w._gs).length) delete w._gs; return true;
    }
    if (same((S().weekRatings[key] || {})[k], text)) return false;
    if (text) wr(key)[k] = text; else delete wr(key)[k];
    return true;
  }
  if (k === 'ratings') {
    const cur = (S().halfReviews[key] || {}).ratings || {}, v = +text || 0; if ((cur[sub] || 0) === v) return false;
    const r = hr(key); r.ratings = { ...(r.ratings || {}) }; if (v) r.ratings[sub] = v; else delete r.ratings[sub]; r.at = Date.now(); return true;
  }
  if (same((S().halfReviews[key] || {})[k], text)) return false;
  const r = hr(key); if (text) r[k] = text; else delete r[k]; r.at = Date.now(); return true;
}
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function isAnswered(scale, key, step) {
  const k = step.k, a = k === 'me' ? { m: answerOf(scale, key, 'm'), e: answerOf(scale, key, 'e') } : answerOf(scale, key, k);
  if (k === 'me') return !!(a.m || a.e);
  if (step.kind === 'rates') return Object.keys(a || {}).length > 0;
  return isSet(a);
}
export function firstOpenStep(scale, key, steps = stepsFor(scale, key)) {
  return steps.findIndex(s => !isAnswered(scale, key, s));
}
export function isDone(scale, key) {
  const st = S();
  if (scale === 'day') { const j = st.journal[key] || {}; return ['e', 'm', 'w', 'g', 'l', 'f'].some(k => j[k]); }
  if (scale === 'week') { const r = st.weekRatings[key] || {}; return Object.keys(r).some(n => !n.startsWith('_') && +r[n] > 0) || ['_w', '_l', '_note', '_one'].some(k => r[k]); }
  return halfWritten(st.halfReviews[key]);
}
export function recallFor(scale, key, k) {
  const st = S();
  let label, text;
  if (scale === 'day' && ['w', 'g', 'l', 'f', 'tc'].includes(k) && k !== 'tc') { label = 'Yesterday'; text = (st.journal[addDays(key, -1)] || {})[k]; }
  else if (scale === 'week') {
    const p = st.weekRatings[weekShift(key, -1)] || {};
    if (['_w', '_l', '_note', '_one'].includes(k)) text = p[k]; else if (k.startsWith('_gs:')) text = (p._gs || {})[k.slice(4)];
    label = 'Last week';
  } else if (scale === 'half' && k !== 'ratings') { label = 'Last half'; text = (st.halfReviews[halfShift(key, -1)] || {})[k]; }
  return text && String(text).trim() ? { label, text: String(text).trim() } : null;
}
export function daysList(key) {
  const { from } = weekRange(key), out = [];
  for (let i = 0; i < 7; i++) { const d = addDays(from, i), j = S().journal[d] || {}; ['w', 'g', 'l'].forEach(k => { if (j[k] && j[k].trim()) out.push({ d, day: weekdayShort(d), k, text: j[k].trim() }); }); }
  return out;
}
export function lastWheel(before) {
  const st = S(); let best = null;
  Object.keys(st.weekRatings).forEach(k => { const w = st.weekRatings[k]._wheel; if (!w || !Object.keys(w).length) return; const d = reviewDay(k); if (d < before && (!best || d > best.d)) best = { d, marks: w, from: 'week' }; });
  Object.keys(st.halfReviews).forEach(k => { const w = st.halfReviews[k].ratings; if (!w || !Object.keys(w).length) return; const d = halfRange(k).to; if (d < before && (!best || d > best.d)) best = { d, marks: w, from: 'half' }; });
  return best && { marks: best.marks, from: best.from };
}
export function weekRatingAvg(r) {
  const v = Object.keys(r || {}).filter(n => !n.startsWith('_') && +r[n] > 0).map(n => +r[n]);
  return v.length ? avg(v) : null;
}
/** The mark to ring on a rating row: the last time's answer. */
export function ringFor(scale, key, k, sub) {
  if (scale === 'day') { const v = yesterdayOf(key)[k]; return v || null; }
  if (scale === 'week' && k === 'ratings') { const v = (S().weekRatings[weekShift(key, -1)] || {})[sub]; return v > 0 ? v : null; }
  const start = scale === 'week' ? reviewDay(key) : halfRange(key).from, w = lastWheel(start);
  return w && w.marks[sub] ? w.marks[sub] : null;
}

/* ══════════════════════ TRENDS ══════════════════════ */
const weekKeysEnding = (endKey, n) => Array.from({ length: n }, (_, i) => weekShift(endKey, i - n + 1));
export function weekRatingTrend(endKey, n = 8) {
  const keys = weekKeysEnding(endKey, n), names = [...S().settings.ratings];
  keys.forEach(k => Object.keys(S().weekRatings[k] || {}).forEach(c => { if (!c.startsWith('_') && +S().weekRatings[k][c] > 0 && !names.includes(c)) names.push(c); }));
  return { keys, series: names.map(name => ({ name, values: keys.map(k => { const v = +(S().weekRatings[k] || {})[name]; return v > 0 ? v : null; }) })) };
}
export function moodTrend(endKey, n = 8) {
  const keys = weekKeysEnding(endKey, n), one = (k, f) => {
    const { from } = weekRange(k), v = [];
    for (let i = 0; i < 7; i++) { const j = S().journal[addDays(from, i)]; if (j && j[f]) v.push(j[f]); }
    return v.length >= 3 ? r1(avg(v)) : null;
  };
  return { keys, series: [{ name: 'Mood', values: keys.map(k => one(k, 'm')) }, { name: 'Energy', values: keys.map(k => one(k, 'e')) }] };
}

/* ══════════════════════ WHAT IS DUE ══════════════════════ */
/** now = { date, min }: min past 1440 on a late day. */
export const nowObj = () => { const date = today(); return { date, min: minOfDay(Date.now(), date) }; };
export function dueReviews(now) {
  const { date, min } = now, rv = S().settings.review || {}, K = weekKey(date), rd = reviewDay(K);
  let week = null;
  if ((date > rd || (date === rd && min >= clockToDayMin(rv.weekAt || '18:00'))) && !isDone('week', K)) week = K;
  else { const prev = weekShift(K, -1); if (date === weekRange(K).from && min < 720 && !isDone('week', prev)) week = prev; }
  const hk = halfDefault(date);
  return { day: min >= E.debriefMin() && !isDone('day', date) ? date : null, week, half: halfDue(hk, date) ? hk : null };
}
export function firstDue(now) {
  const d = dueReviews(now);
  return d.day ? { scale: 'day', key: d.day } : d.week ? { scale: 'week', key: d.week } : d.half ? { scale: 'half', key: d.half } : null;
}
const STAMP = { day: 'reviewDay', week: 'reviewWeek', half: 'reviewHalf' };
export function reviewOffer(now, clock) {
  const rv = S().settings.review || {};
  if (rv.island === false) return null;
  const d = dueReviews(now), n = S().game.notif;
  for (const scale of ['day', 'week', 'half']) {
    const key = d[scale]; if (!key || n[STAMP[scale]] === key) continue;
    let text;
    if (scale === 'day') text = `It is ${clock}. Want to close the day? It takes two minutes.`;
    else if (scale === 'week') text = key === weekKey(now.date)
      ? `It is ${weekdayLong(now.date)}${now.min >= 1020 ? ' evening' : ''}. Ready for your weekly review? It takes about ten minutes.`
      : 'Last week is still open until noon. Want to close it now? It takes about ten minutes.';
    else text = 'Your half-year review is open. Do you want to start it now?';
    return { scale, key, text };
  }
  return null;
}
export function markOffered(scale, key) { S().game.notif[STAMP[scale]] = key; }

/* ══════════════════════ THE DAY LOG ══════════════════════ */
export function firstDay() {
  const st = S(), all = [st.profile.createdAt, st.game.start, ...Object.keys(st.journal), ...Object.keys(st.days)].filter(d => /^\d{4}-\d\d-\d\d$/.test(d || ''));
  return all.sort()[0] || today();
}
export function dayLog(date, { workouts = [], txs = [] } = {}) {
  const st = S(), sec = [], t = today(), j = st.journal[date] || {}, day = st.days[date] || {}, p = periodStats('day', date);
  if (date > t) return { date, sections: [] };
  if (p.focus || p.you || p.efficacy) sec.push({ k: 'numbers', focus: p.focus, xp: p.you, v: p.v, shadow: p.shadow, efficacy: p.efficacy });
  const m = E.missionFor(date);
  if (st.settings.modules.mission && m) {
    const items = [];
    if (m.c && m.c.t) items.push({ tier: 'Critical', t: m.c.t, done: !!m.c.done });
    (m.p || []).forEach(x => { if (x.t) items.push({ tier: 'Primary', t: x.t, done: !!x.done }); });
    if (m.f && m.f.t) items.push({ tier: 'Fallback', t: m.f.t, done: !!m.f.done });
    if (items.length) sec.push({ k: 'mission', items });
  }
  const ss = E.sessionsOn(date);
  if (ss.length) sec.push({ k: 'timers', items: ss.map(({ a, s }) => ({ name: a.name, color: a.color, start: s.start, end: s.end, dur: s.dur, live: !!s.live, eff5: s.eff == null ? null : Math.round(s.eff * 5) })) });
  const done = (st.cards.done || []).filter(c => c.doneAt === date).map(c => c.title || c.t || c.name || 'Task');
  if (done.length || day.tasksArchived) sec.push({ k: 'tasks', items: done, archived: day.tasksArchived || 0 });
  const due = E.habitsDue(date), dn = due.filter(h => h.history[date] === 'done').map(h => h.name);
  if (due.length) sec.push({ k: 'habits', done: dn, missed: date < t ? due.filter(h => h.history[date] !== 'done').map(h => h.name) : [] });
  if (day.sleep && day.sleep.hrs) sec.push({ k: 'sleep', start: day.sleep.start, end: day.sleep.end, hrs: day.sleep.hrs });
  const items = [];
  if (j.e) items.push({ label: 'Energy', text: `${j.e} out of 5` });
  if (j.m) items.push({ label: 'Mood', text: `${j.m} out of 5` });
  [['w', 'What went right'], ['g', 'Three good things'], ['l', 'What went wrong'], ['f', 'The fix for tomorrow']].forEach(([k, label]) => { if (j[k] && String(j[k]).trim()) items.push({ label, text: j[k] }); });
  if (j.fd != null) items.push({ label: 'The next day', text: j.fd ? 'You did it.' : 'It did not happen.' });
  if (items.length) sec.push({ k: 'journal', items });
  const notes = (st.notes || []).filter(n => !n.del && dateOf(n.at) === date).sort((a, b) => a.at - b.at).map(n => ({ t: n.t, at: n.at }));
  if (notes.length) sec.push({ k: 'notes', items: notes });
  const gy = workouts.filter(w => dateOf(w.start) === date).map(w => ({ title: w.title, n: (w.ex || []).length, dur: Math.max(0, (w.end || w.start) - w.start) }));
  if (gy.length) sec.push({ k: 'gym', items: gy });
  const mx = txs.filter(x => x.d === date).map(x => ({ n: x.n, a: x.a }));
  if (mx.length) sec.push({ k: 'money', items: mx, total: Math.round(mx.reduce((n, x) => n + x.a, 0) * 100) / 100 });
  return { date, sections: sec };
}
