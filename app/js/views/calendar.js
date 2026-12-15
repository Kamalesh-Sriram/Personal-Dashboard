/* CALENDAR: the month at a glance: each day's verdict, XP, focus and
   sleep. Open a day to log sleep, mark a rest day or pin an emoji. */
import { S, save } from '../store.js';
import * as E from '../engine.js';
import { registerActions, runAction, openModal, closeModal, toast } from '../ui.js';
import { icon } from '../icons.js';
import { esc, today, addDays, ymd, parseYmd, fmtDate, fmtDur, fmtMins, pad } from '../util.js';
import { ui, refresh } from '../bus.js';
import { L } from '../flows.js';

const month = () => ui.calMonth || today().slice(0, 7);

/** Numbers for any day: the frozen verdict if it was settled, live figures otherwise. */
function dayInfo(date) {
  const st = S(), settled = st.game.days[date], log = st.days[date] || {};
  const t = today(), future = date > t;
  const x = settled ? settled.x : future ? 0 : E.dayXP(date);
  const hours = settled ? settled.h : future ? 0 : Math.round(E.focusMsOn(date) / 36000) / 100;
  return { settled, log, x, hours, future, rest: !!log.rest, v: settled ? settled.v : null, sleep: log.sleep && log.sleep.hrs ? log.sleep.hrs : null };
}

/** The month's record in one mono line: the figures monthHtml showed, as text. */
function recordLine(m) {
  const b = E.monthBoard(m), t = today().slice(0, 7);
  let tail = '';
  if (m === t && !b.over) {
    if (b.secured) tail = `Month won, ${b.open} left`;
    else if (b.outOfReach) tail = `Out of reach, best ${b.w + b.open} won`;
    else tail = `${b.need} of ${b.open} to win`;
  } else if (b.w + b.l) tail = b.result === 'won' ? 'Won the month' : b.result === 'lost' ? 'Lost the month' : 'Ended level';
  return `<b class="tone-good">${b.w} won</b> · <b class="tone-bad">${b.l} lost</b>${b.r ? ` · ${b.r} rest` : ''}${tail ? ` · ${esc(tail)}` : ''}`;
}

function cellHtml(date, inMonth) {
  const i = dayInfo(date), t = today(), d = parseYmd(date).getDate();
  const eff = i.log.efficacy != null ? i.log.efficacy : date === t ? E.autoEfficacy(S(), date) : null;
  const v = i.rest ? 'R' : i.v === 'W' || i.v === 'L' ? i.v : '';
  const word = { W: 'Won', L: 'Lost', R: 'Rest' }[v] || '';
  return `<button class="cal-c ${inMonth ? '' : 'out'} ${date === t ? 'now' : ''} ${i.future ? 'future' : ''} ${i.rest ? 'rest' : ''} ${v === 'R' ? '' : v}" data-act="cal.day" data-date="${date}" aria-label="${esc(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }))}${word ? ', ' + word.toLowerCase() : ''}">
    <span class="cal-n">${d}<span class="cal-e">${(i.log.emojis || []).slice(0, 4).map(esc).join('')}</span>${word ? `<span class="cal-v ${v}">${word}</span>` : ''}</span>
    ${i.future ? '' : `<span class="cal-f">
      <span><i>Focus</i><b class="f">${i.hours ? i.hours.toFixed(1) + 'h' : '-'}</b></span>
      <span><i>Efficacy</i><b class="e">${eff != null ? eff + '%' : '-'}</b></span>
      <span><i>Sleep</i><b class="s">${i.sleep ? i.sleep + 'h' : '-'}</b></span></span>`}
  </button>`;
}

function openDay(date) {
  const st = S(), i = dayInfo(date), t = today(), log = i.log, j = st.journal[date] || {};
  const sess = E.sessionsOn(date), byAct = new Map();
  sess.forEach(({ a, s }) => byAct.set(a, (byAct.get(a) || 0) + s.dur));
  const canRest = date <= t && date >= st.game.start;
  const b = E.restBudget(date);
  const habits = E.habitsDue(date);
  const emojis = () => (S().days[date] && S().days[date].emojis) || [];   // S(), not st: sync may replace the state while this stays open
  // his saved quick marks (settings.calMarks); Edit shows a remove button on each, which takes it off the list only
  let editing = false;
  const marksHtml = () => {
    const on = emojis(), list = S().settings.calMarks || [];
    return `${on.length ? `<div class="cal-chips">${on.map(e => `<button type="button" class="cal-mark" data-emo="${esc(e)}" title="Remove" aria-label="Remove ${esc(e)}">${esc(e)}<span aria-hidden="true">×</span></button>`).join('')}</div>` : ''}
      <div class="cal-quick">${list.map(e => `<span class="cal-qw"><button type="button" class="emo ${on.includes(e) ? 'on' : ''}" data-q="${esc(e)}" aria-pressed="${on.includes(e)}" aria-label="${esc(e)}">${esc(e)}</button>${editing ? `<button type="button" class="cal-qx" data-rm="${esc(e)}" aria-label="Remove ${esc(e)} from the saved marks">×</button>` : ''}</span>`).join('')}
        <button type="button" class="btn sm ghost" data-edit>${editing ? 'Done' : 'Edit'}</button></div>
      ${list.length ? '' : '<div class="tiny dim">No saved marks. A mark you add below is saved here.</div>'}`;
  };
  const tile = (k, v, sub = '') => `<div class="stat-tile"><span>${k}</span><b class="${v ? '' : 'none'}">${v || '-'}</b>${sub ? `<i>${sub}</i>` : ''}</div>`;
  const xSub = i.settled && i.settled.s ? `${esc(L().shadow)} ${i.settled.s} · ${i.v === 'W' ? 'won' : 'lost'}` : i.rest ? 'rest day: not scored' : '';
  const exec = i.settled && i.settled.ex != null ? i.settled.ex + '%' : date === t && E.execScoreFor(t) !== null ? E.execScoreFor(t) + '%' : '-';
  openModal({
    title: fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), cancel: 'Close', wide: true,
    body: `<div class="cal-day">
      <div class="stat-tiles">${tile('Focus', i.hours ? i.hours.toFixed(1) + 'h' : '')}${tile('Efficacy', log.efficacy != null ? log.efficacy + '%' : '')}${tile('Sleep', i.sleep ? i.sleep + 'h' : '', log.sleep && log.sleep.hrs ? `${esc(log.sleep.start)} to ${esc(log.sleep.end)}` : '')}${tile('XP', String(i.x), xSub)}</div>
      <div class="cal-facts"><span>Tasks done <b>${E.tasksDoneOn(date)}</b></span><span>Execution <b>${exec}</b></span><span>Start delay <b>${fmtMins(i.settled ? i.settled.tt : E.ttfbFor(date))}</b></span></div>
      <div><div class="label" style="margin-bottom:8px">Habits done · ${E.habitsDoneOn(date)}/${habits.length}</div>
        <div class="cal-chips">${habits.map(h => `<span class="cal-chip ${h.history[date] === 'done' ? 'on' : ''}">${esc(h.name)}</span>`).join('') || '<span class="tiny dim">No habits due</span>'}</div></div>
      ${byAct.size ? `<div><div class="label" style="margin-bottom:8px">Time</div><div class="row wrap">${[...byAct.entries()].sort((a, b2) => b2[1] - a[1]).map(([a, ms]) => `<span class="pill">${esc(E.label(a))} · ${fmtDur(ms)}</span>`).join('')}</div></div>` : ''}
      ${j.w || j.l || j.f ? `<div><div class="label" style="margin-bottom:8px">Journal</div><div class="muted small">${j.w ? `<p><b>Right:</b> ${esc(j.w)}</p>` : ''}${j.l ? `<p><b>Wrong:</b> ${esc(j.l)}</p>` : ''}${j.f ? `<p><b>Fix:</b> ${esc(j.f)}</p>` : ''}</div></div>` : ''}
      <div><div class="label" style="margin-bottom:8px">Marks</div><div id="emo-box">${marksHtml()}</div>
        <div class="emo-add"><input class="input" id="emo-custom" maxlength="4" placeholder="Type or paste an emoji" aria-label="Add a mark to this day"><button type="button" class="btn" id="emo-go">Add</button></div></div>
      <div class="cal-rest"><div><b>Rest day</b><span>${canRest ? `${b.left} of ${b.allowed} rest days left in this 7-day window` : 'Not available for this day'}</span></div>
        <button type="button" class="switch" role="switch" aria-checked="${!!i.rest}" data-act="cal.rest" data-date="${date}" ${canRest ? '' : 'disabled'} aria-label="Rest day"></button></div>
    </div>`,
    footer: `<div class="left">
        ${date <= t ? `<button type="button" class="btn" data-act="cal.sleep" data-date="${date}">${icon('bed')} ${i.sleep ? 'Edit sleep' : 'Log sleep'}</button>` : ''}
        ${date < t ? `<button type="button" class="btn ghost" data-act="cal.track" data-date="${date}">${icon('track')} Sessions</button>` : ''}
      </div><button type="button" class="btn ghost" data-act="modal.close">Close</button>`,
    onMount: el => {
      const box = el.querySelector('#emo-box'), field = el.querySelector('#emo-custom');
      const redraw = () => { box.innerHTML = marksHtml(); };
      const set = list => { const days = S().days, d = days[date] || (days[date] = {}); d.emojis = list.slice(0, 6); save(); redraw(); };
      const toggle = v => {
        if (emojis().includes(v)) return set(emojis().filter(x => x !== v));
        if (emojis().length >= 6) return toast('Six marks a day', 'Take one off to add another.', { ms: 3000 });
        set([...emojis(), v]);
      };
      // read fresh on every use: sync may replace the state while this window stays open
      const saved = () => S().settings.calMarks || [];
      const saveList = list => { S().settings.calMarks = list; save(); redraw(); };
      // the field puts the mark on the day and saves it to the list; a mark already on the day is left on it
      const add = () => {
        const v = field.value.trim(); field.value = ''; field.focus();
        if (!v) return;
        if (!emojis().includes(v)) { if (emojis().length >= 6) return toast('Six marks a day', 'Take one off to add another.', { ms: 3000 }); set([...emojis(), v]); }
        const list = saved();
        if (list.includes(v)) return;
        if (list.length >= E.MARKS_MAX) return toast(`${E.MARKS_MAX} saved marks`, 'Remove one from the list to save another.', { ms: 3000 });
        saveList(E.marksAdd(list, v));
      };
      el.addEventListener('click', e => {
        const rm = e.target.closest('[data-emo]'), q = e.target.closest('[data-q]'), del = e.target.closest('[data-rm]');
        if (rm) set(emojis().filter(x => x !== rm.dataset.emo));
        else if (q) toggle(q.dataset.q);
        else if (del) saveList(E.marksRemove(saved(), del.dataset.rm));
        else if (e.target.closest('[data-edit]')) { editing = !editing; redraw(); }
        else if (e.target.closest('#emo-go')) add();
      });
      field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    }
  });
}

export default {
  render() {
    const m = month(), [y, mo] = m.split('-').map(Number), t = today();
    const first = new Date(y, mo - 1, 1), lead = (first.getDay() + 6) % 7;           // Monday-first
    const start = addDays(ymd(first), -lead), daysIn = new Date(y, mo, 0).getDate();
    const cells = Math.ceil((lead + daysIn) / 7) * 7;
    let grid = '';
    for (let i = 0; i < cells; i++) { const d = addDays(start, i); grid += cellHtml(d, d.slice(0, 7) === m); }
    // month totals from settled days + today
    let hrs = 0;
    for (let d = 1; d <= daysIn; d++) {
      const date = `${m}-${pad(d)}`; if (date > t) break;
      const i = dayInfo(date);
      hrs += i.hours;
    }
    return `<div class="view-h"><h2>${esc(first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))}</h2>
        <span class="pill">${hrs.toFixed(1)}h focus</span>
        <button class="icon-btn" data-act="cal.nav" data-d="-1" aria-label="Previous month">${icon('left')}</button>
        <button class="btn sm ghost" data-act="cal.nav" data-d="0" ${m === t.slice(0, 7) ? 'disabled' : ''}>Today</button>
        <button class="icon-btn" data-act="cal.nav" data-d="1" aria-label="Next month">${icon('right')}</button></div>
      <div class="card flush cal-month">${S().settings.modules.shadow && m <= t.slice(0, 7) ? `<div class="cal-rec">${recordLine(m)}</div>` : ''}<div class="cal-h">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span>${d}</span>`).join('')}</div>
        <div class="cal-g">${grid}</div></div>`;
  }
};

registerActions({
  'cal.nav': d => {
    const n = +d.d;
    if (n === 0) ui.calMonth = null;
    else { const [y, mo] = month().split('-').map(Number); const nd = new Date(y, mo - 1 + n, 1); ui.calMonth = `${nd.getFullYear()}-${pad(nd.getMonth() + 1)}`; }
    refresh();
  },
  'cal.day': d => openDay(d.date),
  'cal.sleep': d => { closeModal(); runAction('log.sleep', { date: d.date }); },
  'cal.rest': async d => {
    await runAction('rest.toggle', { date: d.date });   // asks first if it must; the day window stays open
    const sw = document.querySelector(`.modal-back .cal-rest .switch[data-date="${d.date}"]`);
    if (sw) {   // the switch and its line follow the saved state (read fresh, after the confirm)
      const b = E.restBudget(d.date), t = today(), can = d.date <= t && d.date >= S().game.start;
      sw.setAttribute('aria-checked', String(E.isRest(d.date)));
      sw.closest('.cal-rest').querySelector('span').textContent = can ? `${b.left} of ${b.allowed} rest days left in this 7-day window` : 'Not available for this day';
    }
    refresh();
  },
  'cal.track': d => { closeModal(); ui.trackDate = d.date; location.hash = '#/track'; }
});
