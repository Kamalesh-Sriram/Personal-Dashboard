/* ══════════════════════════════════════════════════════════════════════
   FLOWS: the things that cut across tabs: starting and stopping timers,
   Lock in, the morning brief, the night debrief, the break challenge,
   rest days and the daily logbook.
   ══════════════════════════════════════════════════════════════════════ */
import { S, save, touch } from './store.js';
import * as E from './engine.js';
import { registerActions, runAction, openModal, closeModal, toast, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { esc, today, addDays, fmtTimer, fmtDur, fmtMins, fmtDate, hmToMin, clamp, safeColor } from './util.js';
import { ui, refresh } from './bus.js';
import { notify, pushEvent } from './notify.js';
import * as fx from './fx.js';
import * as Pomo from './pomo.js';
import * as Island from './island.js';
import { renderSession, tickSession } from './session-view.js';
import { channel, startTyping, toggle as toggleChannel } from './channel.js';

export const L = () => S().settings.labels;
/** The Lock in button's name: it starts a Pomodoro session in that mode. */
export const lockLabel = () => (S().settings.focus.mode === 'pomodoro' ? `${L().lockIn} · Pomodoro` : L().lockIn);
const shadowName = () => L().shadow;

/* ── the month's record: one cell per day, and what it takes to win it ── */
export function monthHtml(month, { link = false, line: showLine = true } = {}) {
  const b = E.monthBoard(month), cur = month === today().slice(0, 7), n = esc(shadowName());
  const name = new Date(+month.slice(0, 4), +month.slice(5) - 1, 1).toLocaleDateString(undefined, { month: 'long' });
  const title = { W: 'won', L: 'lost', R: 'rest day', T: 'today' };
  const cells = b.days.map(d => `<i class="${d.v === '-' ? 'x' : d.v}" title="${esc(fmtDate(d.date, { day: 'numeric', month: 'short' }))}${title[d.v] ? ': ' + title[d.v] : ''}"></i>`).join('');
  const days = k => `${k} day${k === 1 ? '' : 's'}`;
  let line;
  if (!cur || b.over) line = b.w + b.l === 0 ? 'No days were scored.' : b.result === 'won' ? 'You won the month.' : b.result === 'lost' ? `${n} won the month.` : 'The month ended level.';
  else if (b.secured) line = `Month won. ${days(b.open)} left.`;
  else if (b.outOfReach) line = `Out of reach this month. Best finish: ${b.w + b.open} wins.`;
  else line = `${b.need}/${b.open} days needed to win.`;
  const inner = `<div class="month-h"><span class="eyebrow">${esc(name)}</span><span class="month-rec"><b class="tone-good">${b.w}</b> won<span class="dim"> · </span><b class="tone-bad">${b.l}</b> lost${b.r ? `<span class="dim"> · ${b.r} rest</span>` : ''}</span></div>
    <div class="month-days" style="--n:${b.days.length}">${cells}</div>
    ${showLine ? `<div class="month-s">${line}</div>` : ''}`;
  return link ? `<button class="month" data-act="nav.go" data-tab="calendar" title="Open the calendar">${inner}</button>` : `<div class="month">${inner}</div>`;
}

/* ── session rating: quick, optional, never blocks ── */
function offerRating(activity) {
  const s = (activity.sessions || [])[activity.sessions.length - 1];
  if (!s || s.dur < E.COMBO.minMs || s.eff != null || !E.isDeep(activity) || s.blk) return;   // a Pomodoro block is rated once, on its own screen
  toast(`You logged ${fmtDur(s.dur)} of ${E.label(activity)}`, 'How focused were you?', {
    ms: 14000,
    buttons: [1, 2, 3, 4, 5].map(n => ({ label: String(n), run: () => E.rateSession(activity.id, s.start, n / 5) }))
  });
}
function stopAndRate() {
  const r = E.stopRunning();
  if (!r) return null;
  fx.sound('stop');
  if (!r.kept) toast('Not saved', 'That was under 15 seconds, so it was left out.', { ms: 3500 });
  else offerRating(r.activity);
  return r;
}

/* Open mode: the first Today card still to do, other than the one just finished, as a toast button that locks in on it. */
function nextUp(doneId) {
  const next = S().settings.focus.mode === 'open' && (S().cards.today || []).find(c => c.id !== doneId);
  return next ? { line: `Next up: ${next.text}.`, buttons: [{ label: lockLabel(), run: () => lockIn(next.id) }] } : null;
}

/* ══════════════════════ LOCK IN ══════════════════════ */
let focusInt = null, focusCardId = null, focusTaskId = null, focusStart = 0, focusPomo = false;

function pickCard(id) {
  const st = S();
  const f = id ? E.findCard(id) : null;
  if (f && f.col !== 'done') return f.card;
  const sel = ui.selCard && E.findCard(ui.selCard);
  if (sel && sel.col !== 'done') return sel.card;
  return (st.cards.today || [])[0] || null;
}
function renderFocus() {
  const el = document.getElementById('focus');
  const a = E.runningActivity();
  const f = focusCardId ? E.findCard(focusCardId) : null;
  const card = f ? f.card : null;
  const tag = card && S().tags.find(t => t.id === card.tagId);
  const gt = E.findGoalTask(focusTaskId);
  const title = card ? card.text : gt ? gt.t.name : '';
  const subs = card && card.subs && card.subs.length ? `<div class="focus-subs">${card.subs.map(s =>
    `<button class="focus-sub ${s.done ? 'done' : ''}" data-act="focus.sub" data-id="${esc(s.id)}"><span class="check sq ${s.done ? 'on' : ''}">${icon('check')}</span><span>${esc(s.t)}</span></button>`).join('')}</div>` : '';
  el.innerHTML = `<div class="focus-in">
      <div class="eyebrow">${a ? esc(E.label(a)) : 'Focus'}${tag && (!a || tag.name !== a.name) ? ' · ' + esc(tag.name) : ''}</div>
      <div class="focus-task">${title ? esc(title) : 'No task picked. Just work.'}</div>
      ${gt ? `<div class="muted" style="margin-top:-10px">${esc(gt.g.name)}${gt.t === gt.m ? '' : ' · ' + esc(gt.m.name)}</div>` : ''}
      <div class="focus-timer" id="focus-timer">00:00</div>
      <div class="focus-combo" id="focus-combo"></div>
      ${card && card.est ? `<div class="focus-pace"><span title="Estimated time">${icon('clock')} ${fmtMins(card.est)}</span><span class="focus-mult" id="focus-mult" title="Task XP multiplier if you finish now"></span></div>` : ''}
      <div class="muted" id="focus-hint"></div>
      ${subs}
      ${title ? `<button class="btn primary focus-done" data-act="focus.done">${icon('check')} Mark task as done</button>` : ''}
      <div class="row wrap" style="justify-content:center;gap:10px">
        <button class="btn" data-act="focus.stop" id="focus-stop" disabled>${icon('stop')} Stop</button>
        <button class="btn ghost" data-act="focus.hide" id="focus-hide" disabled>Keep the timer running and hide this</button>
      </div>
    </div>`;
}
function tickFocus() {
  // the session screen closes when its session ends, whatever is running then
  if (focusPomo) { if (S().game.pomo) tickSession(document.getElementById('focus')); else closeFocus(true); return; }
  const a = E.runningActivity();
  if (!a) { closeFocus(true); return; }
  const el = Date.now() - focusStart;
  const t = document.getElementById('focus-timer');
  if (!t) return;
  t.textContent = fmtTimer(Date.now() - a.lastStart);
  const cb = document.getElementById('focus-combo');
  if (cb) { const c = E.comboWalk(today()); cb.innerHTML = `<b>${c.mult.toFixed(1)}\u00d7</b>${c.chain > 1 ? `<span>\u00b7 ${c.chain} in a row</span>` : ''}`; cb.classList.toggle('up', c.mult > 1); }
  const mult = document.getElementById('focus-mult'), f = mult && E.findCard(focusCardId);
  if (f) { const p = E.paceMult(f.card); mult.textContent = p.toFixed(2) + '\u00d7'; mult.className = 'focus-mult ' + (p > 1 ? 'tone-good' : p < 1 ? 'tone-bad' : 'tone-mute'); }
  const hint = document.getElementById('focus-hint'), stop = document.getElementById('focus-stop'), hide = document.getElementById('focus-hide');
  const lock = E.lockMs(), left = Math.ceil((lock - el) / 1000);
  if (el < lock) hint.textContent = `You can stop in ${left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left + 's'}`;
  else { if (stop.disabled) { stop.disabled = false; hide.disabled = false; } hint.textContent = ''; }
}
function openFocus() {
  focusStart = Date.now();
  const el = document.getElementById('focus');
  focusPomo = !!S().game.pomo;
  el.classList.toggle('pomo', focusPomo);
  if (focusPomo) renderSession(el); else renderFocus();
  Island.openWindow(el);                       // the window grows out of the island
  clearInterval(focusInt);
  focusInt = setInterval(tickFocus, 250);
  tickFocus();
}
/** `stopped`: the timer is ending, so the window fades out; otherwise it springs back into the island. */
function closeFocus(stopped = false) {
  clearInterval(focusInt); focusInt = null;
  Island.hideWindow(document.getElementById('focus'), stopped);
}
export const focusOpen = () => document.getElementById('focus').classList.contains('shown');

function lockIn(cardId, taskId = null) {
  // started from a goal: no board card, the time goes to that goal task
  const gt = taskId ? E.findGoalTask(taskId) : null;
  const card = gt ? null : pickCard(cardId);
  const a = gt ? E.activityForGoal(gt.g, true) : card ? E.activityForCard(card, true) : E.focusActivity(true);
  // a task whose tag points at a break starts a break: it is challenged like any other
  if (E.needsEscapeChallenge(a)) { escapeChallenge(a); return; }
  if ((S().game.pomo || S().settings.focus.mode === 'pomodoro') && !E.isEscape(a)) {
    const entry = card ? { c: card.id } : taskId ? { t: taskId } : null;
    // a session is open: the task asked for joins its list and becomes the one you work on (or is next, in a break)
    if (!S().game.pomo) Pomo.startSession(entry);
    else if (entry && (cardId || taskId)) Pomo.selectEntry(Pomo.addEntry(entry));
    fx.sound('start');
    openFocus();
    return;
  }
  focusCardId = card ? card.id : null;
  focusTaskId = gt ? gt.t.id : card && E.findGoalTask(card.goalTask) ? card.goalTask : null;
  E.startActivity(a.id, { cardId: focusCardId, taskId: focusTaskId });
  fx.sound('start');
  openFocus();
}
const completeGoalTask = id => { if (E.completeGoalTask(id)) save(); };
/** A stop within 5 minutes of starting is a false start. `start`: when the focus view (or the session) began. */
export function bailCheck(start = focusStart) {
  if (Date.now() - start < 5 * 60000) {
    const n = E.logFriction();
    if (n === 3 || n === 6) notify(`That's ${n} false starts today`, E.voice('idle'), { tag: 'hq-friction', key: `friction:${today()}:${n}` });
  }
}
export function completeCard(id) {
  const f = E.findCard(id);
  if (!f || f.col === 'done') return;
  if (ui.selCard === id) ui.selCard = null;
  E.moveCard(id, 'done');
}

/* ══════════════════════ MISSION: BRIEF ══════════════════════ */
function openBrief() {
  const t = today(), m = E.missionFor(t) || {};
  const v = o => esc((o && o.t) || ''), h = new Date().getHours();
  openModal({
    title: `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}. What is your mission for today?`,
    submit: 'Set mission', wide: true,
    onMount: startTyping,
    body: `${channel('brief', E.hasMission(t) ? 'morning' : 'nomission', shadowName())}
      <div class="field"><label>Critical · The one thing to get done today</label><input class="input" name="c" value="${v(m.c)}" maxlength="140" autofocus></div>
      <div class="field"><label>Primary · Up to three main tasks</label>
        <input class="input" name="p0" value="${v((m.p || [])[0])}" maxlength="140" placeholder="Optional">
        <input class="input" name="p1" value="${v((m.p || [])[1])}" maxlength="140" placeholder="Optional">
        <input class="input" name="p2" value="${v((m.p || [])[2])}" maxlength="140" placeholder="Optional"></div>
      <div class="field"><label>Fallback · The least you'd like to do today</label><input class="input" name="f" value="${v(m.f)}" maxlength="140"></div>`,
    onSubmit: d => {
      const prev = E.missionFor(t) || {};
      const keep = (txt, old) => ({ t: txt.trim(), done: !!(txt.trim() && old && old.t === txt.trim() && old.done) });
      const p = ['p0', 'p1', 'p2'].map((k, i) => keep(d[k], (prev.p || [])[i])).filter(x => x.t);
      const mission = { c: keep(d.c, prev.c), p, f: keep(d.f, prev.f), src: prev.src || 'morning', at: prev.at || Date.now() };
      if (!mission.c.t && !p.length && !mission.f.t) { toast('Add at least one objective first', '', { kind: 'bad', ms: 4000 }); return false; }
      S().game.missions[t] = mission;
      S().game.notif.brief = t;
      save();
      toast('Mission set', mission.c.t ? 'Your critical task: ' + mission.c.t : 'Your objectives are saved.', { kind: 'good' });
    }
  });
}
function toggleObjective(path) {
  const m = E.missionFor(today());
  if (!m) return;
  if (path === 'c') m.c.done = !m.c.done;
  else if (path === 'f') m.f.done = !m.f.done;
  else { const o = m.p[+path.slice(1)]; if (o) o.done = !o.done; }
  save();
}
export function objectiveRows(m) {
  const row = (tier, o, path, tone) => `<div class="obj ${o.done ? 'done' : ''}">
      <button class="check ${o.done ? 'on' : ''}" data-act="mission.toggle" data-path="${path}" aria-label="Toggle objective" aria-pressed="${!!o.done}">${icon('check')}</button>
      <span class="obj-tier tone-${tone}">${tier}</span><span class="obj-t">${esc(o.t)}</span></div>`;
  let h = '';
  if (m.c && m.c.t) h += row('Critical', m.c, 'c', 'bad');
  (m.p || []).forEach((o, i) => { if (o.t) h += row('Primary', o, 'p' + i, 'accent'); });
  if (m.f && m.f.t) h += row('Fallback', m.f, 'f', 'warn');
  return h;
}

/* ══════════════════════ MISSION: DEBRIEF ══════════════════════ */
function debriefExecHtml() {
  if (!S().settings.modules.mission) return '';
  const ex = E.execScoreFor(today()), xp = E.levelState().today.parts.mission;
  if (E.isRest(today())) return `<div class="pill">It's a rest day, so nothing is scored.</div>`;
  return ex === null
    ? `<div class="pill bad">No mission was set, so it earned no level XP</div>`
    : `<div class="pill ${ex >= 60 ? 'good' : ex >= 40 ? 'warn' : 'bad'}">Execution ${ex}% · +${xp} level XP</div>`;
}
function openDebrief() {
  const t = today(), st = S(), sc = E.dayScore(t), m = E.missionFor(t);
  const j = st.journal[t] || {}, day = st.days[t] || {};
  const tm = E.missionFor(addDays(t, 1)) || {};
  const x = st.settings.xp;
  const modal = openModal({
    title: 'Close the day', submit: 'Save', wide: true,
    body: `<div class="telemetry">
        <div><span>Focus</span><b>${fmtDur(E.focusMsOn(t))}</b></div>
        <div><span>Tasks</span><b>${E.tasksDoneOn(t)}</b></div>
        <div><span>Habits</span><b>${E.habitsDoneOn(t)}/${E.habitsDue(t).length}</b></div>
        <div><span>XP vs ${esc(shadowName())}</span><b>${sc.total} / ${E.shadowXP(t)}</b></div>
        <div><span>Start delay</span><b>${fmtMins(E.ttfbFor(t))}</b></div>
        <div><span>Hesitations</span><b>${st.game.friction[t] || 0}</b></div>
      </div>
      ${m && st.settings.modules.mission ? `<div><div class="label" style="margin-bottom:6px">Tick off what you finished</div><div id="debrief-obj">${objectiveRows(m)}</div></div>` : ''}
      <div id="debrief-exec">${debriefExecHtml()}</div>
      <div class="form-row">
        <div class="field"><label>What went right</label><textarea class="input" name="w" maxlength="2000">${esc(j.w || '')}</textarea></div>
        <div class="field"><label>What went wrong</label><textarea class="input" name="l" maxlength="2000">${esc(j.l || '')}</textarea></div>
      </div>
      <div class="field"><label>The fix for tomorrow</label><input class="input" name="f" value="${esc(j.f || '')}" maxlength="300"></div>
      <div class="form-row">
        <div class="field"><label>How effective was today? (0-100)</label><input class="input" type="number" min="0" max="100" name="efficacy" value="${day.efficacy ?? ''}" placeholder="Your honest read">
          <div class="hint">An honest number is worth more than a high one.</div></div>
        <div class="field"><label>Energy (1-5)</label><input class="input" type="number" min="1" max="5" name="e" value="${j.e || ''}"></div>
        <div class="field"><label>Minutes lost to social media</label><input class="input" type="number" min="0" max="1440" name="sm" value="${j.sm || ''}">
          <div class="hint">First ${x.socialFreeMins} min free, then ${x.socialPerMin} XP per minute.</div></div>
      </div>
      ${st.settings.modules.mission ? `<div class="sep" style="margin:2px 0"></div>
      <div class="form-row">
        <div class="field"><label>Tomorrow's critical objective</label><input class="input" name="tc" value="${esc((tm.c && tm.c.t) || '')}" maxlength="140"></div>
        <div class="field"><label>Tomorrow's fallback</label><input class="input" name="tf" value="${esc((tm.f && tm.f.t) || '')}" maxlength="140"></div>
      </div><div class="hint">Set these tonight and tomorrow starts with a plan.</div>` : ''}`,
    onSubmit: d => {
      const st = S();                        // the state may have been replaced while this was open
      const e = {};
      ['w', 'l', 'f'].forEach(k => { if (d[k].trim()) e[k] = d[k].trim(); });
      const sm = clamp(parseInt(d.sm) || 0, 0, 1440), en = clamp(parseInt(d.e) || 0, 0, 5);
      if (sm) e.sm = sm; if (en) e.e = en;
      st.journal[t] = e;               // kept even when empty, so a merge cannot bring an old entry back
      const dd = st.days[t] || (st.days[t] = {});
      if (d.efficacy !== '') dd.efficacy = clamp(parseInt(d.efficacy) || 0, 0, 100);
      if (st.settings.modules.mission && (d.tc.trim() || d.tf.trim())) {
        const tom = addDays(t, 1), ex = E.missionFor(tom) || {};
        st.game.missions[tom] = { c: { t: d.tc.trim(), done: false }, p: ex.p || [], f: { t: d.tf.trim(), done: false }, src: 'night', at: Date.now() };
      }
      st.game.notif.debrief = t;
      E.invalidate(); save();
      const pen = E.socialPenalty(t);
      toast('Day saved', pen ? `${sm} minutes of social media cost you ${pen} XP. ${E.voice('social')}`.trim() : (d.tc && d.tc.trim() ? 'Tomorrow starts with: ' + d.tc.trim() : 'See you tomorrow.'), { kind: 'good' });
    }
  });
  modal.el.dataset.debrief = '1';
}
function refreshDebrief() {
  const o = document.getElementById('debrief-obj'), e = document.getElementById('debrief-exec'), m = E.missionFor(today());
  if (o && m) o.innerHTML = objectiveRows(m);
  if (e) e.innerHTML = debriefExecHtml();
}

/* ══════════════════════ BREAK CHALLENGE ══════════════════════ */
let escTimer = null;
function escapeChallenge(a) {
  const g = S().game, wk = E.breakWeek(), until = g.notif.holdUntil || 0, holding = until > Date.now();
  const at = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  openModal({
    title: holding ? 'Your 15 minutes are not up yet' : 'Taking a break already?', cancel: '',
    onMount: startTyping,
    body: `<div class="esc-score" style="--won:${wk.holds + wk.folds ? (wk.holds / (wk.holds + wk.folds) * 100).toFixed(1) : 50}%" title="This week, Monday to Sunday">
        <div class="esc-n good"><b class="num">${wk.holds}</b><span>Stayed strong</span></div>
        <div class="esc-n bad"><b class="num">${wk.folds}</b><span>Gave in</span></div>
        <div class="esc-bar" aria-hidden="true"><i></i></div>
      </div>
      ${channel('escape', 'escape', shadowName())}
      <div class="esc-meta">${holding ? `Your break is yours at <b>${at(until)}</b>` : `<b>${fmtDur(E.focusMsOn(today()))}</b> of focus today`}</div>`,
    footer: `<button type="button" class="btn ghost" data-act="escape.fold" data-id="${esc(a.id)}">Take it anyway</button>
             <button type="button" class="btn primary" data-act="escape.hold" autofocus>${holding ? 'Keep going' : 'Work 15 minutes first'}</button>`
  });
}

/* ══════════════════════ REST DAY ══════════════════════ */
async function toggleRest(date = today()) {
  const on = !E.isRest(date), b = E.restBudget(date);
  if (on && b.left <= 0) {
    toast('You have no rest days left this week', `You get ${b.allowed} every 7 days. You can change that in Settings > Game.`, { kind: 'bad' });
    return;
  }
  const ok = await confirmDialog(on
    ? { title: `Make ${date === today() ? 'today' : fmtDate(date)} a rest day?`, ok: 'Rest day',
        body: `Nothing is scored: no win or loss, no level XP won or lost for the result, and habit streaks freeze instead of breaking. ${b.left - 1} of ${b.allowed} left this week after this.` }
    : { title: 'Cancel the rest day?', ok: 'Cancel rest day', body: 'The day goes back to being scored normally.' });
  if (!ok) return;
  E.setRest(date, on);
  if (on && E.runningActivity() === null) toast('Rest day set', E.voice('rest'), { ms: 5000 });
}

/* ══════════════════════ LOGBOOK ENTRIES ══════════════════════ */
function openSleep(date = today()) {
  const day = S().days[date] || {}, sl = day.sleep || {};
  openModal({
    title: `Sleep: night before ${date === today() ? 'today' : fmtDate(date)}`,
    body: `<div class="form-row">
        <div class="field"><label>Asleep at</label><input class="input" type="time" name="start" value="${esc(sl.start || '23:30')}" required></div>
        <div class="field"><label>Awake at</label><input class="input" type="time" name="end" value="${esc(sl.end || S().settings.window.start)}" required></div>
      </div><div class="hint">Logging sleep counts toward the day's logbook.</div>`,
    left: sl.hrs ? `<button type="button" class="btn danger" data-act="log.sleepClear" data-date="${date}">Clear</button>` : '',
    onSubmit: d => {
      if (!d.start || !d.end) return false;
      let mins = hmToMin(d.end) - hmToMin(d.start);
      if (mins <= 0) mins += 1440;
      const dd = S().days[date] || (S().days[date] = {});
      dd.sleep = { start: d.start, end: d.end, hrs: Math.round(mins / 6) / 10 };
      E.invalidate(); save();
    }
  });
}
function openEfficacy(date = today()) {
  const day = S().days[date] || {};
  openModal({
    title: 'How well did today go?',
    body: `<div class="field"><label>Efficacy: <span id="eff-out">${day.efficacy ?? 50}</span>%</label>
        <input type="range" min="0" max="100" step="5" name="efficacy" value="${day.efficacy ?? 50}" data-input="log.effPreview"></div>
      <div class="hint">Did your hours go to the right things? This is only a record. It doesn't change your XP beyond the logbook entry.</div>`,
    onSubmit: d => {
      const dd = S().days[date] || (S().days[date] = {});
      dd.efficacy = clamp(parseInt(d.efficacy) || 0, 0, 100);
      E.invalidate(); save();
    }
  });
}

registerActions({
  'lock.in': d => lockIn(d.card || null, d.task || null),
  'focus.done': () => { const id = focusCardId, task = focusTaskId; closeFocus(true); stopAndRate(); if (id) completeCard(id); else if (task) completeGoalTask(task); fx.sound('done'); const nx = nextUp(id); if (nx) toast(nx.line, '', { kind: 'good', ms: 9000, buttons: nx.buttons }); else toast('Task done', 'Start another block soon to keep your combo.', { kind: 'good', ms: 4500 }); },
  'focus.stop': () => { bailCheck(); closeFocus(true); stopAndRate(); },
  // the island's stop button: a Pomodoro session has its own rating step on its screen, so it opens that instead
  'island.stop': () => { const a = E.runningActivity(); if (!a) return; if (S().game.pomo) { runAction('focus.show'); return; } bailCheck(a.lastStart); closeFocus(true); stopAndRate(); },
  'focus.hide': () => closeFocus(),
  'focus.show': () => { const a = E.runningActivity(); if (a && S().game.pomo) openFocus(); else if (a) { focusCardId = a.runCardId || null; focusTaskId = a.runTaskId || null; openFocus(); focusStart = Date.now() - E.lockMs(); tickFocus(); } },
  'focus.sub': d => {
    const f = focusCardId && E.findCard(focusCardId);
    const s = f && (f.card.subs || []).find(x => x.id === d.id);
    if (!s) return;
    s.done = !s.done; touch(f.card); save(); renderFocus(); tickFocus();
  },
  'activity.toggle': d => {
    const a = S().activities.find(x => x.id === d.id);
    if (!a) return;
    if (a.isRunning) { stopAndRate(); return; }
    if (E.needsEscapeChallenge(a)) { escapeChallenge(a); return; }
    const prev = E.runningActivity();
    E.startActivity(a.id);
    fx.sound('start');
    if (prev && prev !== a) offerRating(prev);
  },
  'track.stop': () => stopAndRate(),
  'card.complete': (d, e, el) => {
    // the round tick already had its flourish; the board's small button gets one here
    if (el && !el.classList.contains('check')) { fx.burst(el); fx.sound('tick'); }
    const f = E.findCard(d.id), x = S().settings.xp.task;
    const pace = f && f.col !== 'done' ? E.paceMult(f.card) : 1, xp = Math.round(x * pace);
    if (el) fx.float(el, `+${xp} XP`);
    const paced = f && pace !== 1 ? { title: pace > 1 ? 'Done early' : 'Over the estimate', line: `${fmtDur(E.cardMs(d.id))} against ${fmtMins(f.card.est)}: ${xp} XP instead of ${x}.`, kind: pace > 1 ? 'good' : '' } : null;
    completeCard(d.id);
    const nx = f && f.col !== 'done' ? nextUp(d.id) : null;   // one toast per tick: the next-up line rides on the pace toast
    if (paced) toast(paced.title, nx ? `${paced.line} ${nx.line}` : paced.line, { kind: paced.kind, ms: nx ? 9000 : 4500, buttons: nx ? nx.buttons : [] });
    else if (nx) toast(nx.line, '', { ms: 9000, buttons: nx.buttons });
  },
  'brief.open': openBrief,
  'debrief.open': openDebrief,
  'channel.toggle': (d, e, el) => toggleChannel(el, shadowName()),
  'mission.toggle': d => { toggleObjective(d.path); refreshDebrief(); },
  'escape.hold': async () => {
    closeModal();
    const g = S().game, now = Date.now();
    if ((g.notif.holdUntil || 0) > now) { toast('Good', 'Your break is yours when the 15 minutes are up.', { kind: 'good', ms: 4000 }); return; }
    g.holds++; E.breakWeek().holds++; g.notif.holdUntil = now + E.HOLD_MS; save();
    // the follow-up arrives at the right time even with the app closed; while open, the page says it too
    const title = '15 minutes done', body = 'Take your break now if you still want it.';
    const pushed = await pushEvent(`hold:${now}`, title, body, { tag: 'hq-break', at: now + E.HOLD_MS });
    clearTimeout(escTimer);
    escTimer = setTimeout(() => (pushed ? toast(title, body, { kind: 'good', ms: 11000 }) : notify(title, body, { kind: 'good', tag: 'hq-break' })), E.HOLD_MS);
    toast('Good call', 'Do 15 minutes of work, then the break is yours.', { kind: 'good', ms: 5000 });
  },
  'escape.fold': d => {
    closeModal(); const g = S().game; g.folds++; E.breakWeek().folds++; save();
    E.logFriction();
    E.startActivity(d.id);
    toast('Break started', 'Your combo has been reset.', { ms: 5000 });
  },
  'rest.toggle': d => toggleRest(d.date || today()),
  'log.sleep': d => openSleep(d.date || today()),
  'log.sleepClear': d => { const dd = S().days[d.date]; if (dd) dd.sleep = null; E.invalidate(); save(); closeModal(); },
  'log.efficacy': d => openEfficacy(d.date || today()),
  'log.effPreview': (d, e, el) => { const o = document.getElementById('eff-out'); if (o) o.textContent = el.value; },
  'session.rate': d => {
    const a = S().activities.find(x => x.id === d.id);
    const s = a && (a.sessions || []).find(x => String(x.start) === d.start);
    if (!s) return;
    const v = +d.v / 5;
    s.eff = s.eff === v ? null : v;
    touch(a); E.invalidate(); save();
  }
});


/* ══════════════════════ LEVEL: the window behind the top-bar badge ══════════════════════ */
/* a picked column or point (the level week, the gym weeks, a lift chart) lets go when you click anywhere else */
document.addEventListener('click', e => {
  if (e.target.closest('.xw-col, .gym-week-bar, .lt-hit')) return;
  document.querySelectorAll('.xw-col.sel, .gym-week-bar.sel, .lt-hit.sel').forEach(c => c.classList.remove('sel'));
  document.querySelectorAll('.xw-plot.picking, .gym-weeks.picking, .lt-plot.picking').forEach(p => p.classList.remove('picking'));
});
/** Today's XP against yesterday's: the number and which way it went. */
function xpCompare(lv) {
  const t = lv.today.total, y = lv.days.length > 1 ? lv.days[lv.days.length - 2].total : 0, diff = t - y;
  const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  return `<div class="xp-cmp">
      <div><span class="label">XP today</span><div class="xc-num ${t < 0 ? 'neg' : ''}">${xpSign(t)}<small>XP</small></div></div>
      <div class="xc-trend ${dir}">${dir === 'flat' ? 'Level with yesterday' : `${icon(dir)}${xpSign(diff)} XP<small>vs yesterday</small>`}</div>
    </div>`;
}
/* Each rank's colour as a two-stop gradient, the same in every theme. The second stop is an
 * analogous hue 30 to 60 degrees round the wheel and deeper than the first, so the blend
 * (done in OKLCH) stays clean instead of passing through grey. The line is a warm or cool
 * colour opposite the pair, so it reads over the columns. */
const RANK_PAIRS = {
  '#9aa7b4': ['#B7C4D8', '#5A67A8', '#F2B24C'],   // Novice: silver into slate indigo
  '#4ade80': ['#4ADE80', '#0E9F8E', '#F2B24C'],   // Apprentice: green into teal
  '#38bdf8': ['#38BDF8', '#5B4BF5', '#F2B24C'],   // Expert: sky into indigo
  '#a78bfa': ['#A78BFA', '#C935B4', '#F2C14C'],   // Elite: violet into magenta
  '#ff5d73': ['#FF6A5C', '#C41E3A', '#F2C14C'],   // Master: coral red into crimson
  '#f2c14c': ['#F7D774', '#C08A1E', '#38BDF8'],   // Grand Master: gold, pale into deep
  '#f5b544': ['#F7D774', '#C08A1E', '#38BDF8']    // the old amber reads as gold too
};
function rankGrad(color) {
  const hex = String(color || '').trim().toLowerCase(), m = /^#([0-9a-f]{6})$/.exec(hex);
  if (RANK_PAIRS[hex]) { const [c1, c2, ln] = RANK_PAIRS[hex]; return { c1, c2, ln }; }
  if (!m) return { c1: '#38BDF8', c2: '#5B4BF5', ln: '#F2B24C' };
  // a colour of your own: pair it the same way
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dd = mx - mn, sat = dd ? dd / (1 - Math.abs(2 * l - 1)) : 0;
  const h = ((!dd ? 220 : mx === r ? 60 * (((g - b) / dd) % 6) : mx === g ? 60 * ((b - r) / dd + 2) : 60 * ((r - g) / dd + 4)) + 360) % 360;
  const warm = h < 75 || h > 300;
  return { c1: hex, c2: `hsl(${Math.round((h + (warm ? -40 : 50) + 360) % 360)} ${sat < .25 ? 40 : 78}% 50%)`, ln: warm ? '#38BDF8' : '#F2B24C' };
}
const xpSign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString();
/** The last seven days as columns, with the seven-day average drawn over them as a line,
 *  and when level 100 falls at this week's pace. Tap a column for its XP. */
function xpWeek(lv) {
  const by = Object.fromEntries(lv.days.map(x => [x.d, x.total])), t = today();
  const avgTo = d => { const v = []; for (let i = 0; i < 7; i++) { const k = addDays(d, -i); if (k in by) v.push(by[k]); } return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(t, i - 6); return { d, v: d in by ? by[d] : null, avg: d in by ? avgTo(d) : null }; });
  const avg = avgTo(t) || 0, prev = avgTo(addDays(t, -7));
  const vals = week.flatMap(x => x.v == null ? [] : [x.v, x.avg]);
  const lo = Math.min(0, ...vals), hi = Math.max(1, ...vals) * 1.18, pos = v => (v - lo) / (hi - lo) * 100;
  const pts = week.map((x, i) => x.avg == null ? null : [i * 100 + 50, 100 - pos(x.avg)]).filter(Boolean);
  // a Catmull-Rom curve through the points, as cubic Béziers
  const path = pts.map((p, i) => { if (!i) return `M${p[0]},${p[1].toFixed(2)}`;
    const a = pts[i - 2] || pts[i - 1], b = pts[i - 1], c = p, d = pts[i + 1] || p;
    return `C${b[0] + (c[0] - a[0]) / 6},${(b[1] + (c[1] - a[1]) / 6).toFixed(2)} ${c[0] - (d[0] - b[0]) / 6},${(c[1] - (d[1] - b[1]) / 6).toFixed(2)} ${c[0]},${c[1].toFixed(2)}`; }).join(' ');
  const trend = prev == null || Math.round(avg) === Math.round(prev) ? '' : `<em class="${avg > prev ? 'up' : 'down'}">${icon(avg > prev ? 'up' : 'down')}${xpSign(avg - prev)}</em>`;
  // level 100 at this week's pace
  const left = Math.max(0, E.levelStart(E.LEVEL_MAX) - lv.xp);
  let eta;
  if (lv.level >= E.LEVEL_MAX) eta = 'You have reached level 100.';
  else if (avg <= 0) eta = 'At this rate, you will not reach level 100.';
  else { const n = Math.ceil(left / avg);
    eta = `At this rate, you will reach level 100 in <b>${n > 365 ? `${(n / 365).toFixed(1)} years` : `${n} ${n === 1 ? 'day' : 'days'}`}</b>, around ${fmtDate(addDays(t, n), { month: 'long', year: 'numeric' })}.`; }
  const g = rankGrad(lv.rank.cur.color);
  return `<div class="xw" style="--c1:${g.c1};--c2:${g.c2};--ln:${g.ln}">
      <div class="xw-head"><span class="label"><i class="xw-key"></i>Weekly average</span><div class="xw-num">${xpSign(avg)}<small>XP a day</small>${trend}</div></div>
      <div class="xw-plot">
        ${lo < 0 ? `<div class="xw-zero" style="bottom:${pos(0)}%"></div>` : ''}
        ${week.map((x, i) => x.v == null ? `<div class="xw-col"></div>` : `<button type="button" class="xw-col${x.d === t ? ' now' : ''}" style="--d:${i}" data-act="xw.pick" aria-label="${esc(fmtDate(x.d))}: ${xpSign(x.v)} XP">
            <i class="gbar${x.v < 0 ? ' neg' : ''}" style="bottom:${pos(Math.min(0, x.v))}%;height:${Math.max(1.5, Math.abs(pos(x.v) - pos(0)))}%"></i>
            <b class="xw-val" style="bottom:${pos(Math.max(0, x.v))}%">${xpSign(x.v)} XP</b></button>`).join('')}
        ${pts.length > 1 ? `<svg viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>` : ''}
        ${week.map((x, i) => x.avg == null ? '' : `<span class="xw-pt" style="--d:${i};left:${(i + .5) / 7 * 100}%;bottom:${pos(x.avg)}%"></span>`).join('')}
      </div>
      <div class="xw-days">${week.map(x => `<span class="${x.d === t ? 'now' : ''}">${x.d === t ? 'Today' : fmtDate(x.d, { weekday: 'short' })}</span>`).join('')}</div>
      <div class="xw-eta">${eta}</div>
    </div>`;
}
const LV_PARTS = [['mission', 'Mission'], ['habits', 'Habits kept'], ['linked', 'Linked habits'], ['deep', 'Deep work'], ['milestones', 'Milestones'], ['tasks', 'Tasks'], ['result', 'Day result']];
export function openLevel() {
  const st = S(), lv = E.levelState();
  const ranks = [...st.settings.ranks].sort((a, b) => (a.lv || 1) - (b.lv || 1));
  const parts = LV_PARTS.filter(([k]) => lv.today.parts[k] !== 0);
  openModal({
    title: `Level ${lv.level}`, cancel: 'Close', wide: true,
    left: `<button type="button" class="btn ghost" data-act="level.settings">${icon('settings')} What earns XP</button>`,
    body: `<div class="lv-hero" style="--rk:${safeColor(lv.rank.cur.color, 'var(--accent)')}">
        <div class="lv-badge"><span>LV</span><b>${lv.level}</b></div>
        <div class="grow"><div class="lv-rank">${esc(lv.rank.cur.name)}</div>
          <div class="lv-bar" style="height:5px;margin:10px 0 7px"><i style="width:${lv.pct}%"></i></div>
          <div class="row between small muted"><span>${lv.level >= E.LEVEL_MAX ? 'The top level' : `${lv.into} of ${lv.need} XP to level ${lv.level + 1}`}</span><span>${lv.xp.toLocaleString()} XP in total</span></div></div>
      </div>
      ${xpCompare(lv)}
      <div><div class="label" style="margin-bottom:6px">Where today's XP came from</div>
        <div class="row wrap">${parts.map(([k, n]) => `<span class="pill ${lv.today.parts[k] < 0 ? 'bad' : ''}">${n} ${lv.today.parts[k] > 0 ? '+' : ''}${lv.today.parts[k]}</span>`).join('') || '<span class="muted">Nothing yet today.</span>'}</div></div>
      <div><div class="label" style="margin-bottom:6px">Last week</div>${xpWeek(lv)}</div>
      <div><div class="label" style="margin-bottom:6px">Ranks</div>
        <div class="lv-ranks">${ranks.map((r, i) => { const to = ranks[i + 1] ? ranks[i + 1].lv - 1 : E.LEVEL_MAX, on = r === lv.rank.cur, past = lv.level > to;
          return `<div class="${on ? 'on' : past ? 'past' : ''}" style="--rk:${safeColor(r.color, 'var(--accent)')}"><b>${esc(r.name)}</b><span>${r.lv === to ? `level ${r.lv}` : `levels ${r.lv} to ${to}`}</span></div>`; }).join('')}</div></div>`
  });
}
registerActions({
  'level.open': () => openLevel(),
  // a column of the week tapped: show its XP above it (tap again to hide)
  'xw.pick': (d, e, el) => { const on = !el.classList.contains('sel'); el.parentElement.querySelectorAll('.xw-col.sel').forEach(c => c.classList.remove('sel')); el.classList.toggle('sel', on); el.parentElement.classList.toggle('picking', on); },
  'level.settings': () => { closeModal(); ui.settingsTab = 'game'; location.hash = '#/settings'; refresh(); }
});

export { openBrief, openDebrief, stopAndRate };
