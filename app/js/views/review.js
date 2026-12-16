/* REVIEW: what is due, one figure and one chart, your words read back, past periods, and Journal, Notes and Records folded below. */
import { S, save } from '../store.js';
import * as E from '../engine.js';
import { registerActions, toast, openModal, closeModal, segHtml } from '../ui.js';
import { swHtml } from '../segslide.js';
import { icon } from '../icons.js';
import { esc, today, addDays, fmtDate, fmtMins, fmtDur, fmtClock, fmtMinOfDay, minOfDay, safeColor } from '../util.js';
import { dayOffsetMin } from '../util.js';
import { ui, refresh } from '../bus.js';
import { L } from '../flows.js';
import { renderNotes } from './notes.js';
import { dotsHtml, openForm, startReview, reviewText } from './reviewflow.js';
import { rollHtml, rollIn } from '../roll.js';
import { periodBars, dayRing, trendLines } from '../charts.js';
import * as Gym from '../gym.js';
import * as Fin from '../fin.js';
import * as Orb from '../orb.js';
import * as fx from '../fx.js';
import {
  weekKey, weekShift, weekRange, fmtRange, HALF_AREAS, HALF_QS, halfOf, halfShift, halfRange, halfName, halfDefault, halfDue, halfWritten, halfText,
  isDone, firstDue, dueReviews, nowObj, firstDay, periodStats, weekRatingAvg, answerOf, dayLog, beatFor, stepsFor, daysList, weekRatingTrend, moodTrend
} from '../reviewcalc.js';

const h24 = () => S().settings.clock24 !== false;
const NAMES = { day: 'Day', week: 'Week', half: 'Half-year' };
const shadowOn = () => S().settings.modules.shadow;
const shadowName = () => esc(L().shadow);
const WORD = { yes: ['Done', 'y'], part: ['Partly', 'p'], no: ['Missed', 'n'] };

function scaleNow() { return ui.reviewScale || (firstDue(nowObj()) || {}).scale || 'week'; }
const keyOf = scale => (scale === 'day' ? today() : scale === 'week' ? weekKey() : (ui.halfKey || halfDefault()));
const verdict = v => (v === 'W' ? ['Won', 'good'] : v === 'L' ? ['Lost', 'bad'] : v === 'R' ? ['Rest', 'dim'] : null);

/* ── the due window ── */
function dueHtml(scale) {
  const now = nowObj(), fd = firstDue(now), sc = fd ? fd.scale : scale, key = fd ? fd.key : keyOf(sc), clock = fmtClock(Date.now(), h24());
  let say, sub, btns;
  if (fd) {
    if (sc === 'day') { say = `It is ${clock}. Time to close the day.`; sub = 'It takes about two minutes.'; }
    else if (sc === 'week') {
      const last = key !== weekKey(now.date);
      say = last ? 'Last week is still open until noon.' : `It is ${fmtDate(now.date, { weekday: 'long' })}. Your week is ready to close.`; sub = 'It takes about ten minutes.';
    } else { say = 'Your half-year review is open.'; sub = 'Take twenty minutes for it, in as many sittings as you like.'; }
    btns = `<button class="btn ghost" data-act="review.form" data-scale="${sc}" data-key="${key}">Fill it in myself</button><button class="btn primary" data-act="review.start" data-scale="${sc}" data-key="${key}">Start with the orb</button>`;
  } else if (isDone(sc, key)) {
    say = sc === 'day' ? 'Your day is closed.' : sc === 'week' ? 'Your week is done.' : 'Your half-year review is written.'; sub = '';
    btns = `<button class="btn" data-act="review.open" data-scale="${sc}" data-key="${key}">Open it</button>`;
  } else {
    const rv = S().settings.review || {};
    say = sc === 'day' ? `I will ask you about today at ${fmtMinOfDay(E.debriefMin(), h24())}.`
      : sc === 'week' ? `I will ask you about this week on ${fmtDate(addDays(weekRange(key).from, ((Number(rv.weekDay) || 0) + 6) % 7), { weekday: 'long' })} at ${rv.weekAt || '18:00'}.`
      : `Your next half-year review opens on ${fmtDate(addDays(halfRange(halfOf(today())).to, -13), { day: 'numeric', month: 'long' })}.`;
    sub = '';
    btns = `<button class="btn ghost" data-act="review.start" data-scale="${sc}" data-key="${key}">Start now</button>`;
  }
  return `<section class="card rvw-duew"><span class="m-orb rvw-orb" aria-hidden="true"><canvas class="orb-cv"></canvas></span>
    <p class="rvw-say">${esc(say)}${sub ? `<span>${esc(sub)}</span>` : ''}</p><div class="rvw-acts">${btns}</div></section>`;
}

/* ── the numbers window and the chart ── */
const delta = (cur, prev, vs) => (prev > 0 ? `<div class="rvw-md ${cur >= prev ? 'up' : 'dn'}">${cur >= prev ? '+' : '-'}${fmtDur(Math.abs(cur - prev))}<span>${vs}</span></div>` : '');
function numbersHtml(scale) {
  const key = keyOf(scale), c = (l, v, tone = '') => `<div><span>${l}</span><b class="${tone}">${v}</b></div>`, dash = v => (v === null || v === undefined ? '-' : v);
  if (scale === 'day') {
    const p = periodStats('day', key), v = verdict(p.v), eff = p.efficacy;
    return `<section class="card rvw-num"><div class="card-h"><span class="wt">Today</span></div><div class="rvw-fig">${rollHtml('rvw-focus', fmtDur(p.focus))}</div>${delta(p.focus, p.prevFocus, 'vs yesterday')}
      <div class="rvw-tele">${c('Tasks done', p.tasks)}${c('Habits kept', p.habitsDue ? `${p.habitsDone}/${p.habitsDue}` : '-')}${shadowOn() ? c(`vs ${shadowName()}`, v ? v[0] : (p.rest ? 'Rest' : '-'), v ? v[1] : '') : ''}${c('Efficacy', eff == null ? '-' : eff + '%')}</div></section>`;
  }
  if (scale === 'week') {
    const p = periodStats('week', key);
    return `<section class="card rvw-num"><div class="card-h"><span class="wt">This week</span></div><div class="rvw-fig">${rollHtml('rvw-focus', fmtDur(p.focus))}</div>${delta(p.focus, p.prevFocus, 'vs last week')}
      <div class="rvw-tele">${c('Tasks done', p.tasks)}${c('Habits kept', p.habitPct === null ? '-' : p.habitPct + '%')}${shadowOn() ? c('Days won', `${p.w} - ${p.l}`) : ''}${c('Sleep', p.sleep === null ? '-' : p.sleep + 'h')}</div></section>`;
  }
  const p = periodStats('half', key);
  return `<section class="card rvw-num"><div class="card-h"><span class="wt">This half</span></div><div class="rvw-fig">${rollHtml('rvw-focus', fmtDur(p.focus))}</div>${delta(p.focus, p.prevFocus, 'vs the half before')}
    <div class="rvw-tele">${c('Tasks done', p.tasks)}${c('Habits kept', p.habitPct === null ? '-' : p.habitPct + '%')}${shadowOn() ? c('Days won', `${p.w} - ${p.l}`) : ''}${c('Milestones', p.ms)}</div></section>`;
}
function dayRingHtml() {
  const date = today(), w = E.winMinutes(), len = 1440 + dayOffsetMin();
  const sessions = E.sessionsOn(date).map(({ a, s }) => {
    const m0 = minOfDay(s.start, date), m1 = Math.min(len, m0 + s.dur / 60000), tier = E.tierOf(a);
    return { startMin: m0, endMin: m1, color: safeColor(a.color), opacity: tier === 'deep' ? 1 : tier === 'upkeep' ? 0.8 : 0.5, live: !!s.live, name: E.label(a), range: '', dur: fmtDur(s.dur), title: a.name, id: a.id, start: s.start };
  });
  return `<div class="rvw-ring">${dayRing({ sessions, win: w, nowMin: E.nowMinutes(), h24: h24(), sel: null })}</div>`;
}
function chartHtml(scale) {
  if (scale === 'day') return `<section class="card rvw-chart"><div class="card-h"><span class="wt">Your day</span></div>${dayRingHtml()}</section>`;
  if (scale === 'week') {
    const p = periodStats('week', keyOf('week'));
    return `<section class="card rvw-chart"><div class="card-h"><span class="wt">Day by day</span></div>${periodBars(p.days.map(d => ({ label: fmtDate(d.d, { weekday: 'short' }), value: d.focus, text: fmtDur(d.focus), now: d.isToday, future: d.future })))}</section>`;
  }
  const p = periodStats('half', keyOf('half'));
  return `<section class="card rvw-chart"><div class="card-h"><span class="wt">Month by month</span></div>${periodBars(p.months.map(m => ({ label: m.label, value: m.focus, text: fmtDur(m.focus), now: false, future: m.future })))}</section>`;
}

/* ── in your words ── */
const part = (h, t, extra = '') => (t && String(t).trim() ? `<div><h3>${h}</h3><p>${esc(t)}${extra}</p></div>` : '');
function d5col(rows) { return `<div class="rvw-d5s">${rows.map(([n, v, was]) => `<div><span>${esc(n)}</span>${dotsHtml(v, was)}</div>`).join('')}</div>`; }
function wordsHtml(scale) {
  const st = S(), t = today();
  let key, title, cols = '', rat = '', nav = '';
  if (scale === 'day') {
    key = isDone('day', t) || E.hasJournal(st.journal[t]) ? t : addDays(t, -1);
    const j = st.journal[key] || {}, y = st.journal[addDays(key, -1)] || {};
    title = key === t ? 'Today, in your words' : 'Yesterday, in your words';
    cols = part('What went right', j.w) + part('Three good things', j.g) + part('What went wrong', j.l) + part('The fix for tomorrow', j.f);
    rat = d5col([['Energy', j.e, y.e], ['Mood', j.m, y.m]].filter(r => r[1]));
  } else if (scale === 'week') {
    const cur = weekKey();
    key = isDone('week', cur) ? cur : weekShift(cur, -1);
    const r = st.weekRatings[key] || {}, p = st.weekRatings[weekShift(key, -1)] || {}, tag = WORD[(st.weekRatings[weekShift(key, 1)] || {})._done];
    title = key === cur ? 'This week, in your words' : 'Last week, in your words';
    const gs = Object.keys(r._gs || {}).map(id => { const g = st.goals.find(x => x.id === id); return g && r._gs[id] ? `<p>${esc(g.name)}: ${esc(r._gs[id])}</p>` : ''; }).join('');
    cols = part('Best part', r._w) + part('Got in the way', r._l) + part('Your one thing', r._one, tag ? ` <span class="rvw-tag ${tag[1]}">${tag[0]}</span>` : '') + part('Pushed', r._note) + (gs ? `<div><h3>Goals</h3>${gs}</div>` : '');
    const names = [...st.settings.ratings, ...Object.keys(r).filter(n => !n.startsWith('_') && !st.settings.ratings.includes(n))].filter(n => +r[n] > 0);
    rat = d5col(names.map(n => [n, r[n], p[n]]));
    if (r._wheel) rat += `<h3 class="rvw-wh">Your wheel</h3>` + d5col(Object.keys(r._wheel).map(n => [n, r._wheel[n], 0]));
  } else {
    key = keyOf('half');
    const r = st.halfReviews[key] || {}, prev = (st.halfReviews[halfShift(key, -1)] || {}).ratings || {};
    title = `${halfName(key)}, in your words`;
    cols = HALF_QS.map(([k, label]) => part(label, r[k])).join('');
    rat = d5col(Object.keys(r.ratings || {}).map(n => [n, r.ratings[n], prev[n]]));
    const cur = halfOf(today());
    nav = `<span class="half-nav"><button class="icon-btn sm" data-act="half.go" data-key="${halfShift(key, -1)}" aria-label="The half before">${icon('left')}</button><button class="icon-btn sm" data-act="half.go" data-key="${halfShift(key, 1)}" ${key >= cur ? 'disabled' : ''} aria-label="The half after">${icon('right')}</button></span>`;
  }
  if (!cols && !rat) return '';
  return `<section class="card rvw-words" id="rvw-words"><div class="card-h"><span class="wt">${esc(title)}</span>${nav}<div class="end"><button class="btn sm ghost" data-act="review.copy" data-scale="${scale}" data-key="${key}">Copy</button><button class="btn sm ghost" data-act="review.form" data-scale="${scale}" data-key="${key}">Edit</button></div></div>
    <div class="rvw-wrote ${scale}">${cols}${rat ? `<div class="rvw-rcol">${rat}</div>` : ''}</div></section>`;
}

/* ── past periods ── */
const clip = (t, n = 140) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
function pastHtml(scale) {
  const st = S(), t = today(), rows = [];
  if (scale === 'day') {
    for (let i = 1; i <= 60 && rows.length < 14; i++) {
      const d = addDays(t, -i), j = st.journal[d]; if (!E.hasJournal(j)) continue;
      const v = verdict((st.game.days[d] || {}).v);
      rows.push(`<button class="rvw-pr" data-act="journal.open" data-date="${d}"><span class="k">${esc(fmtDate(d))}</span><span class="vd ${v ? v[1] : ''}">${v ? v[0] : ''}</span><span class="one">${esc(clip(j.g || j.w || j.l || j.f))}</span><span class="chev">${icon('right')}</span></button>`);
    }
  } else if (scale === 'week') {
    for (let i = 1; i <= 40 && rows.length < 8; i++) {
      const k = weekShift(weekKey(), -i); if (!isDone('week', k)) continue;
      const r = st.weekRatings[k], avg = weekRatingAvg(r), tag = WORD[(st.weekRatings[weekShift(k, 1)] || {})._done];
      rows.push(`<button class="rvw-pr" data-act="review.week" data-key="${k}"><span class="k">${k}</span>${dotsHtml(avg || 0)}<span class="one">${esc(clip(r._one))}</span><span class="rvw-tag ${tag ? tag[1] : ''}">${tag ? tag[0] : ''}</span><span class="chev">${icon('right')}</span></button>`);
    }
  } else {
    Object.keys(st.halfReviews).sort().reverse().filter(k => halfWritten(st.halfReviews[k])).forEach(k => {
      const r = st.halfReviews[k], v = Object.values(r.ratings || {}), avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
      rows.push(`<button class="rvw-pr" data-act="half.go" data-key="${k}"><span class="k">${esc(halfName(k))}</span>${dotsHtml(avg)}<span class="one">${esc(clip(r.next))}</span><span></span><span class="chev">${icon('right')}</span></button>`);
    });
  }
  if (!rows.length) return '';
  return `<section class="card rvw-past ${scale}"><div class="card-h"><span class="wt">${scale === 'day' ? 'Past days' : scale === 'week' ? 'Past weeks' : 'Past halves'}</span></div>${rows.join('')}</section>`;
}

/* ── the folds ── */
function journalFold() {
  const st = S(), q = ui.journalQuery.toLowerCase();
  const entries = Object.keys(st.journal).filter(d => E.hasJournal(st.journal[d])).sort().reverse().filter(d => !q || JSON.stringify(st.journal[d]).toLowerCase().includes(q));
  return `<section class="card rvw-fold-body"><div class="card-h"><span class="wt">Journal</span><div class="end"><button class="btn sm ghost" data-act="journal.export">${icon('download')} Export as Markdown</button></div></div>
    <input class="input" placeholder="Search your journal" value="${esc(ui.journalQuery)}" data-input="journal.search" data-fk="jq" aria-label="Search your journal">
    <div class="rvw-jl">${entries.slice(0, 40).map(d => { const e = st.journal[d], v = verdict((st.game.days[d] || {}).v);
      return `<button class="rvw-pr day" data-act="journal.open" data-date="${d}"><span class="k">${esc(fmtDate(d))}</span><span class="vd ${v ? v[1] : ''}">${v ? v[0] : ''}</span><span class="one">${esc(clip(e.g || e.w || e.l || e.f))}</span><span class="chev">${icon('right')}</span></button>`; }).join('') || '<div class="empty">Nothing written yet. Your day reviews land here.</div>'}</div></section>`;
}
function foldsHtml() {
  const f = ui.reviewFold, tab = (k, label) => `<button class="card rvw-fold ${f === k ? 'open' : ''}" data-act="review.fold" data-k="${k}" aria-expanded="${f === k}"><span class="wt">${label}</span><span class="chev">${icon('right')}</span></button>`;
  return `<div class="rvw-folds">${tab('journal', 'Journal')}${tab('notes', 'Quick notes')}${tab('records', 'Records')}</div>${f === 'journal' ? journalFold() : f === 'notes' ? renderNotes() : f === 'records' ? recordsHtml() : ''}`;
}

function recordsHtml() {
  const rec = E.records(), sr = E.serviceRecord(), st = S();
  const fmtD = d => (d ? fmtDate(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  return `<div class="grid g3" style="margin-top:var(--gap)">
    <section class="card"><div class="card-h"><span class="eyebrow">Service record</span></div><div class="list">
      ${[['Focused hours, all time', sr.hours + 'h'], ['Blocks completed', sr.blocks], ['Habit check-offs', sr.habitDays], ['Habits mastered', sr.mastered],
         ['Days scored', sr.daysScored], ['Lifetime execution', sr.execAvg === null ? '-' : sr.execAvg + '%'], ['Average start delay', fmtMins(sr.ttfbAvg)], ['Campaigns completed', sr.campaigns]]
        .map(([k, v]) => `<div class="li"><span class="grow muted">${k}</span><b>${v}</b></div>`).join('')}</div></section>
    <section class="card"><div class="card-h"><span class="eyebrow">Personal records</span></div><div class="list">
      ${Object.keys(E.RECORD_DEFS).map(k => `<div class="li"><span class="grow muted">${E.RECORD_DEFS[k].label}</span><span style="text-align:right"><b>${rec[k] ? E.fmtRecord(k, rec[k].v) : '-'}</b>${rec[k] && rec[k].d ? `<div class="tiny dim">${fmtD(rec[k].d)}</div>` : ''}</span></div>`).join('')}</div></section>
    <section class="card"><div class="card-h"><span class="eyebrow">Campaign history</span></div>
      ${st.game.campaigns.length ? `<div class="list">${st.game.campaigns.slice().reverse().map(c => `<div class="li" ${c.outcome ? `data-act="campaign.record" data-n="${c.n}" role="button" tabindex="0" style="cursor:pointer"` : ''}><div class="grow"><b>${esc(c.name || 'Campaign')} ${String(c.n).padStart(2, '0')}</b>
          <div class="tiny dim">${fmtD(c.start)} to ${fmtD(c.end)} · ${c.outcome ? `${c.held} of ${c.len} days held, ${esc(c.outcome)}` : `${c.w}-${c.l} · ${c.execAvg}% exec`} · ${c.hours}h</div></div><span class="pill ${c.verdict === 'Victory' ? 'good' : 'bad'}">${esc(c.outcome || c.verdict)}</span></div>`).join('')}</div>`
        : `<div class="empty">No campaigns finished yet.${st.game.campaign.on ? '' : '<br><button class="btn sm" data-act="nav.go" data-tab="settings" data-sub="game">Start a campaign</button>'}</div>`}</section>
  </div>`;
}


/* ── the Day log: everything logged on one day, in one window ── */
const money = (v, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(v); } catch { return v.toFixed(2); } };
const eff5 = n => (n == null ? '' : `<span class="rvw-e5" role="img" aria-label="${n} of 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`);
const block = (label, inner) => `<div class="rvw-blk"><div class="label">${label}</div>${inner}</div>`;
function logSection(s) {
  const st = S(), c = (l, v, cls = '') => `<div><span>${l}</span><b class="${cls}">${v}</b></div>`;
  if (s.k === 'numbers') {
    const v = verdict(s.v);
    return block('The day', `<div class="rvw-tele">${c('Deep focus', fmtDur(s.focus))}${c('XP', s.xp + (shadowOn() && s.shadow ? `<small>${shadowName()} ${s.shadow}</small>` : ''))}${v ? c('Result', v[0], v[1]) : ''}${s.efficacy != null ? c('Efficacy', s.efficacy + '%') : ''}</div>`);
  }
  if (s.k === 'mission') return block('Mission', s.items.map(i => `<div class="rvw-lr"><span class="tier ${i.tier === 'Critical' ? 'bad' : i.tier === 'Primary' ? 'acc' : 'warn'}">${i.tier}</span><span class="grow">${esc(i.t)}</span>${i.done ? '<b class="good">Done</b>' : ''}</div>`).join(''));
  if (s.k === 'timers') return block('Timers', s.items.map(i => `<div class="rvw-lr"><span class="nm" style="color:${safeColor(i.color)}">${esc(i.name)}</span><span class="grow mono">${fmtClock(i.start, h24())} to ${i.live ? 'now' : fmtClock(i.end, h24())}</span><b class="mono">${fmtDur(i.dur)}</b>${eff5(i.eff5)}</div>`).join(''));
  if (s.k === 'tasks') return block('Tasks you finished', s.items.length ? `<ul class="rvw-ul">${s.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : `<p class="rvw-p">You finished ${s.archived === 1 ? 'one task' : (s.archived <= 10 ? ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][s.archived] : s.archived) + ' tasks'}.</p>`);
  if (s.k === 'habits') return block('Habits', `<div class="cal-chips">${s.done.map(n => `<span class="cal-chip on">${icon('check')} ${esc(n)}</span>`).join('')}${s.missed.map(n => `<span class="cal-chip miss">${esc(n)}</span>`).join('')}</div>`);
  if (s.k === 'sleep') return block('Sleep', `<div class="rvw-lr"><b class="mono">${s.hrs}h</b><span class="grow mono">${esc(s.start)} to ${esc(s.end)}</span></div>`);
  if (s.k === 'journal') return block('Your review', s.items.map(i => `<div class="rvw-jr"><h4>${esc(i.label)}</h4>${i.text ? `<p>${esc(i.text)}</p>` : ''}</div>`).join(''));
  if (s.k === 'notes') return block('Quick notes', s.items.map(n => `<div class="rvw-lr"><span class="mono dim">${fmtClock(n.at, h24())}</span><span class="grow">${esc(n.t)}</span></div>`).join(''));
  if (s.k === 'gym') return block('Gym', s.items.map(g => `<div class="rvw-lr"><span class="grow">${esc(g.title)}</span><span class="dim">${g.n} exercises</span><b class="mono">${fmtMins(Math.round(g.dur / 60000))}</b></div>`).join(''));
  if (s.k === 'money') { const cur = st.settings.currency || 'EUR'; return block('Money', s.items.map(m => `<div class="rvw-lr"><span class="grow">${esc(m.n)}</span><b class="mono ${m.a < 0 ? 'bad' : ''}">${money(m.a, cur)}</b></div>`).join('') + `<div class="rvw-lr tot"><span class="grow">Total</span><b class="mono ${s.total < 0 ? 'bad' : ''}">${money(s.total, cur)}</b></div>`); }
  return '';
}
async function openEntry(date) {
  const hidden = S().settings.tabs.hidden; let workouts = [], txs = [];
  try { if (!hidden.includes('gym')) { await Gym.load(); workouts = Gym.cached().workouts; } } catch { /* the Gym store is optional */ }
  try { if (!hidden.includes('finance')) { await Fin.load(); txs = Fin.cached().txs; } } catch { /* the Finance store is optional */ }
  const log = dayLog(date, { workouts, txs }), first = firstDay(), t = today();
  openModal({
    title: fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), say: beatFor('day', date), cancel: '', wide: true,
    body: log.sections.length ? `<div class="rvw-log">${log.sections.map(logSection).join('')}</div>` : '<p class="rvw-empty">Nothing was logged on this day.</p>',
    footer: `<button type="button" class="btn ghost" data-act="journal.open" data-date="${addDays(date, -1)}" ${date <= first ? 'disabled' : ''} aria-label="The day before">${icon('left')} Older day</button>
      <button type="button" class="btn ghost" data-act="journal.open" data-date="${addDays(date, 1)}" ${date >= t ? 'disabled' : ''} aria-label="The day after">Newer day ${icon('right')}</button>
      <span class="grow"></span>${date <= t ? `<button type="button" class="btn ghost" data-act="review.form" data-scale="day" data-key="${date}">${icon('edit')} Edit</button>` : ''}
      <button type="button" class="btn primary" data-act="modal.close">Close</button>`
  });
}
function journalOpen(date) { closeModal(); openEntry(date); }

/* ── the Week read-back ── */
const legendHtml = tr => tr.series.map((s, i) => `<button type="button" data-legend="${esc(s.name)}" aria-pressed="false"><i style="background:oklch(from var(--accent) l c calc(h + ${i * 55}))"></i>${esc(s.name)}</button>`).join('');
function openWeek(key) {
  const st = S(), p = periodStats('week', key), r = st.weekRatings[key] || {}, prev = st.weekRatings[weekShift(key, -1)] || {};
  const beat = (stepsFor('week', key).find(s => s.k === 'ratings') || {}).beat || '';
  const names = [...st.settings.ratings, ...Object.keys(r).filter(n => !n.startsWith('_') && !st.settings.ratings.includes(n))].filter(n => +r[n] > 0 || st.settings.ratings.includes(n));
  const tag = WORD[(st.weekRatings[weekShift(key, 1)] || {})._done];
  const c = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
  const gs = Object.keys(r._gs || {}).map(id => { const g = st.goals.find(x => x.id === id); return g && r._gs[id] ? `<p class="rvw-p">${esc(g.name)}: ${esc(r._gs[id])}</p>` : ''; }).join('');
  const written = (h, t, x = '') => (t ? `<div class="rvw-jr"><h4>${h}</h4><p>${esc(t)}${x}</p></div>` : '');
  const days = daysList(key);
  const trendBox = () => { const mood = ui.reviewTrend === 'mood', tr = mood ? moodTrend(key) : weekRatingTrend(key); return { tr, html: trendLines(tr.series, { keys: tr.keys }) }; };
  const draw = () => {
    const { tr, html } = trendBox();
    return `<div class="rvw-twin">${swHtml(segHtml('review.trend', [['ratings', 'Ratings'], ['mood', 'Mood and energy']], ui.reviewTrend), 'rvw-trend', { label: 'Trend' })}</div><div class="rvw-trendbox" data-key="${key}">${html}</div>
      <div class="rvw-legend">${legendHtml(tr)}</div>`;
  };
  const m = openModal({
    title: fmtRange(key), say: beat, cancel: '', wide: true,
    body: `<div class="rvw-log"><div class="rvw-tele">${c('Locked in', fmtDur(p.focus))}${c('Tasks', p.tasks)}${c('Habits', p.habitPct === null ? '-' : p.habitPct + '%')}${shadowOn() ? c('Days won', `${p.w} - ${p.l}`) : ''}${c('Sleep', p.sleep === null ? '-' : p.sleep + 'h')}</div>
      ${names.length ? `<div class="rvw-rates">${names.map(n => `<div class="rvw-rr"><span>${esc(n)}</span>${dotsHtml(r[n] || 0, prev[n] || 0)}</div>`).join('')}</div>` : ''}
      ${written('Best part', r._w)}${written('Got in the way', r._l)}${written('Pushed', r._note)}${written('Your one thing', r._one, tag ? ` <span class="rvw-tag ${tag[1]}">${tag[0]}</span>` : '')}${gs ? `<div class="rvw-jr"><h4>Goals</h4>${gs}</div>` : ''}
      ${r._wheel ? `<div class="rvw-jr"><h4>Your wheel</h4><div class="rvw-rates">${Object.keys(r._wheel).map(n => `<div class="rvw-rr"><span>${esc(n)}</span>${dotsHtml(r._wheel[n])}</div>`).join('')}</div></div>` : ''}
      <div class="rvw-trendwin">${draw()}</div>
      ${days.length ? `<div class="rvw-jr"><h4>Your days</h4>${days.map(d => `<div class="rvw-lr"><span class="mono dim">${esc(d.day)}</span><span class="grow">${esc(d.text)}</span></div>`).join('')}</div>` : ''}</div>`,
    footer: `<button type="button" class="btn ghost" data-act="review.week" data-key="${weekShift(key, -1)}">${icon('left')} Older week</button>
      <button type="button" class="btn ghost" data-act="review.week" data-key="${weekShift(key, 1)}" ${key >= weekKey() ? 'disabled' : ''}>Newer week ${icon('right')}</button><span class="grow"></span>
      <button type="button" class="btn ghost" data-act="review.copy" data-scale="week" data-key="${key}">Copy</button>
      <button type="button" class="btn ghost" data-act="review.form" data-scale="week" data-key="${key}">Edit</button>
      <button type="button" class="btn primary" data-act="modal.close">Close</button>`,
    onMount: el => {
      el.addEventListener('click', e => {
        const l = e.target.closest('[data-legend]'); if (!l) return;
        const on = l.getAttribute('aria-pressed') !== 'true';
        el.querySelectorAll('[data-legend]').forEach(b => b.setAttribute('aria-pressed', b === l && on));
        el.querySelectorAll('.rvw-trend g[data-n]').forEach(g => g.classList.toggle('dim', on && g.dataset.n !== l.dataset.legend));
      });
    }
  });
  openWeek.cur = { key, m, draw };
}

export default {
  dueCount() { const d = dueReviews(nowObj()); return [d.day, d.week, d.half].filter(Boolean).length; },
  render() {
    const scale = scaleNow(), d = dueReviews(nowObj());
    let sw = swHtml(segHtml('review.scale', [['day', 'Day'], ['week', 'Week'], ['half', 'Half-year']], scale), 'rvw-scale', { label: 'Review period' });
    Object.keys(NAMES).forEach(k => { if (d[k]) sw = sw.replace(`>${NAMES[k]}</button>`, `>${NAMES[k]}<span class="rvw-due">Due</span></button>`); });
    const dt = ui.reviewDate || today();
    const date = `<div class="rvw-date"><button class="icon-btn sm" data-act="review.day" data-d="-1" ${dt <= firstDay() ? 'disabled' : ''} aria-label="The day before">${icon('left')}</button>
      <label class="rvw-dl"><span aria-hidden="true">${esc(fmtDate(dt))}</span><input type="date" value="${dt}" max="${today()}" min="${firstDay()}" data-change="review.day" aria-label="Look up a day"></label>
      <button class="icon-btn sm" data-act="review.day" data-d="1" ${dt >= today() ? 'disabled' : ''} aria-label="The day after">${icon('right')}</button></div>`;
    return `<div class="view-h rvw-h"><h2>Review</h2>${sw}${date}</div>
      <div class="rvw-stack">${dueHtml(scale)}<div class="rvw-two">${numbersHtml(scale)}${chartHtml(scale)}</div>${wordsHtml(scale)}${pastHtml(scale)}${foldsHtml()}</div>`;
  },
  mount(root) {
    const cv = root.querySelector('.rvw-orb canvas'); if (cv) Orb.draw(cv, 2);
    rollIn(root, { fromZero: !!ui.entering });
    if (ui.reviewScroll) { const id = ui.reviewScroll; ui.reviewScroll = null; setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120); }
  }
};

async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); toast(what, 'Paste it wherever you keep your notes.', { kind: 'good', ms: 3000 }); }
  catch { toast('Could not reach the clipboard', 'Your browser blocked it.', { kind: 'bad' }); }
}
const reportText = (scale, key) => {
  const st = S();
  if (scale !== 'week') return reviewText(scale, key);
  const p = periodStats('week', key);
  return [`${st.profile.name || 'Dashboard'}: week of ${fmtRange(key)}`, '', `Focus: ${(p.focus / 3600000).toFixed(1)}h`, `Tasks completed: ${p.tasks}`, `Habits kept: ${p.habitPct === null ? 'n/a' : p.habitPct + '%'}`,
    `Days vs ${L().shadow}: ${p.w} won, ${p.l} lost`, `Average sleep: ${p.sleep === null ? 'not logged' : p.sleep + 'h'}`, '', reviewText('week', key)].join('\n');
};

registerActions({
  'review.scale': d => { ui.reviewScale = d.v; refresh(); },
  'review.fold': d => { ui.reviewFold = ui.reviewFold === d.k ? null : d.k; refresh(); },
  'review.day': (d, e, el) => {
    const base = ui.reviewDate || today();
    const next = el && el.type === 'date' ? el.value : addDays(base, +d.d);
    if (!next || next > today() || next < firstDay()) return;
    ui.reviewDate = next; refresh(); journalOpen(next);
  },
  'review.week': d => { closeModal(); openWeek(d.key); },
  'review.trend': d => {
    ui.reviewTrend = d.v; const w = openWeek.cur, box = document.querySelector('.rvw-trendbox');
    if (!w || !box) return;
    const tr = d.v === 'mood' ? moodTrend(w.key) : weekRatingTrend(w.key);
    box.innerHTML = trendLines(tr.series, { keys: tr.keys });
    document.querySelector('.rvw-legend').innerHTML = legendHtml(tr);
  },
  'review.open': d => { if (d.scale === 'day') journalOpen(today()); else if (d.scale === 'week') openWeek(d.key); else document.getElementById('rvw-words')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'review.copy': d => copyText(reportText(d.scale, d.key), 'Copied'),
  'journal.open': d => { if (d.date) journalOpen(d.date); },
  'half.go': d => { ui.halfKey = d.key; ui.reviewScale = 'half'; ui.reviewScroll = 'rvw-words'; refresh(); },
  'half.copy': d => copyText(halfText(d.key), 'Half-year review copied'),
  'journal.search': (d, e, el) => { ui.journalQuery = el.value; refresh(); },
  'journal.export': () => {
    const st = S(), days = Object.keys(st.journal).filter(d => E.hasJournal(st.journal[d])).sort();
    if (!days.length) { toast('Nothing to export yet'); return; }
    const md = `# Journal: ${st.profile.name || 'Dashboard'}\n\n` + days.map(d => { const e = st.journal[d], v = st.game.days[d];
      return `## ${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${v ? `: ${v.v === 'W' ? 'won' : v.v === 'L' ? 'lost' : 'rest'}, ${v.x} XP` : ''}\n\n` +
        (e.w ? `**Right:** ${e.w}\n\n` : '') + (e.g ? `**Three good things:** ${e.g}\n\n` : '') + (e.l ? `**Wrong:** ${e.l}\n\n` : '') + (e.f ? `**Fix:** ${e.f}\n\n` : '') + (e.m ? `Mood ${e.m}/5\n\n` : '') + (e.e ? `Energy ${e.e}/5\n\n` : ''); }).join('');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = `journal-${today()}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
});
