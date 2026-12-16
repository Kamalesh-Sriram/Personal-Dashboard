/* ══════════════════════════════════════════════════════════════════════
   FLOWS: the things that cut across tabs: starting and stopping timers,
   Lock in, the morning brief, the night debrief, the break challenge,
   rest days and the daily logbook.
   ══════════════════════════════════════════════════════════════════════ */
import { roundTop, effDial } from './charts.js';
import { S, save, touch } from './store.js';
import * as E from './engine.js';
import { registerActions, runAction, openModal, closeModal, toast, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { rollHtml, rollIn } from './roll.js';
import { gaugeModel, partRows, roadModel, weekModel, mixHex, rankGrad, level100Line } from './levelcalc.js';
import { esc, today, addDays, fmtTimer, fmtDur, fmtMins, fmtDate, fmtClock, hmToMin, clamp, safeColor } from './util.js';
import { ui, refresh } from './bus.js';
import { notify, pushEvent } from './notify.js';
import * as fx from './fx.js';
import * as Pomo from './pomo.js';
import * as Island from './island.js';
import { renderSession, tickSession, hideBtn, lockText } from './session-view.js';
import { lineText, toggle as toggleChannel } from './channel.js';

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
/** Ms until Stop and Hide unlock: from when the run started, so hiding, reopening or redrawing never resets it. */
function focusLeft() {
  const p = S().game.pomo, a = E.runningActivity(), start = focusPomo ? p && p.startedAt : a && a.lastStart;
  return start ? E.lockLeftMs(start) : 0;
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
      <div class="ss-head"><span class="eyebrow ss-eye wt">${a ? esc(E.label(a)) : 'Focus'}${tag && (!a || tag.name !== a.name) ? ' · ' + esc(tag.name) : ''}</span>
        ${hideBtn('timer', focusLeft())}</div>
      <div class="focus-task">${title ? esc(title) : 'No task picked. Just work.'}</div>
      ${gt ? `<div class="muted" style="margin-top:-10px">${esc(gt.g.name)}${gt.t === gt.m ? '' : ' · ' + esc(gt.m.name)}</div>` : ''}
      <div class="focus-timer" id="focus-timer">00:00</div>
      ${card && card.est ? `<div class="focus-pace"><span title="Estimated time">${icon('clock')} ${fmtMins(card.est)}</span><span class="focus-mult" id="focus-mult" title="Task XP multiplier if you finish now"></span></div>` : ''}
      <div class="muted" id="focus-hint"></div>
      ${subs}
      <div class="focus-btns">
        ${title ? `<button class="btn primary focus-done" data-act="focus.done">${icon('check')} Mark task as done</button>` : ''}
        <button class="btn" data-act="focus.stop" id="focus-stop" ${focusLeft() > 0 ? 'disabled aria-disabled="true"' : ''}>${icon('stop')} Stop</button>
      </div>
    </div>`;
}
function tickFocus() {
  // the session screen closes when its session ends, whatever is running then
  if (focusPomo) { if (S().game.pomo) tickSession(document.getElementById('focus')); else closeFocus(true); return; }
  const a = E.runningActivity();
  if (!a) { closeFocus(true); return; }
  const t = document.getElementById('focus-timer');
  if (!t) return;
  t.textContent = fmtTimer(Date.now() - a.lastStart);
  const mult = document.getElementById('focus-mult'), f = mult && E.findCard(focusCardId);
  if (f) { const p = E.paceMult(f.card); mult.textContent = E.fmtMult(p); mult.className = 'focus-mult ' + (p > 1 ? 'tone-good' : p < 1 ? 'tone-bad' : 'tone-mute'); }
  const hint = document.getElementById('focus-hint'), stop = document.getElementById('focus-stop'), hide = document.getElementById('ss-hide');
  const ms = focusLeft(), text = lockText(ms), locked = ms > 0;
  hint.textContent = locked ? text : '';
  [stop, hide].forEach(b => { if (!b) return; b.disabled = locked; b.toggleAttribute('aria-disabled', locked); if (locked) b.setAttribute('aria-disabled', 'true'); b.title = locked ? text : b === hide ? 'Hide this. Your timer keeps running.' : ''; });
}
function openFocus() {
  const el = document.getElementById('focus');
  focusPomo = !!S().game.pomo;
  const a = E.runningActivity();
  focusStart = a ? a.lastStart : Date.now();   // when the run began, not when this window opened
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
    submit: 'Set mission', wide: true, say: lineText(E.hasMission(t) ? 'morning' : 'nomission'),
    body: `<div class="field"><label>Critical · The one thing to get done today</label><input class="input" name="c" value="${v(m.c)}" maxlength="140" autofocus></div>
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
      if (!mission.c.t && !p.length && !mission.f.t) { toast('Add at least one objective first', '', { kind: 'bad', ms: 4000, stay: true }); return false; }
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
        <div class="field"><label>Efficacy</label><div id="debrief-eff" class="eff-line">${effLineHtml(t)}</div></div>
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
  const at = ts => fmtClock(ts, S().settings.clock24 !== false);
  openModal({
    title: holding ? 'Your 15 minutes are not up yet' : 'Taking a break already?', cancel: '', say: lineText('escape'),
    body: `<div class="esc-score" style="--won:${wk.holds + wk.folds ? (wk.holds / (wk.holds + wk.folds) * 100).toFixed(1) : 50}%" title="This week, Monday to Sunday">
        <div class="esc-n good"><b class="num">${wk.holds}</b><span>Stayed strong</span></div>
        <div class="esc-n bad"><b class="num">${wk.folds}</b><span>Gave in</span></div>
        <div class="esc-bar" aria-hidden="true"><i></i></div>
      </div>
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
/** "Efficacy: 67%, worked out from your tasks" for the day log form, with the button that opens the dial. */
function effLineHtml(date) {
  const saved = Number.isFinite((S().days[date] || {}).efficacy), v = E.efficacyOn(date);
  return `<span>${v == null ? 'Efficacy: not set yet' : `Efficacy: ${v}%, ${saved ? 'set by you' : 'worked out from your tasks'}`}</span>
    <button type="button" class="btn sm" data-act="log.efficacy" data-date="${date}">${saved ? 'Change' : 'Set'}</button>`;
}
/** The efficacy window: the worked-out figure on a half-ring dial, which he can turn. Saving stores what is on the dial. */
function openEfficacy(date = today()) {
  const st = S(), day = st.days[date] || {}, auto = E.autoEfficacy(st, date);
  const saved = Number.isFinite(day.efficacy), start = saved ? day.efficacy : auto ?? 50;
  const own = saved && auto != null && day.efficacy !== auto;
  const modal = openModal({
    title: 'How much of today did you get done?',
    body: `<div class="eff-box"><div class="eff" role="slider" tabindex="0" autofocus aria-label="Efficacy" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${start}" aria-valuetext="${start} percent">
        ${effDial(start, 'eff')}<div class="eff-n"><input id="eff-n" type="text" inputmode="numeric" maxlength="3" value="${start}" aria-label="Efficacy, type a number from 0 to 100" autocomplete="off"><i>%</i></div></div>
        <input type="hidden" name="eff" value="${start}">
        ${own ? `<div class="eff-tools"><button type="button" class="icon-btn" data-act="log.effAuto" data-date="${date}" aria-label="Use the worked-out value" title="Use the worked-out value">${icon('refresh')}</button></div>` : ''}</div>`,
    onMount: form => { form.classList.add('lvm', 'effm'); wireEffDial(form); },
    onClose: () => { const e = document.getElementById('debrief-eff'); if (e) e.innerHTML = effLineHtml(date); },
    onSubmit: d => {
      const dd = S().days[date] || (S().days[date] = {});      // looked up now: the state may have been replaced while this was open
      dd.efficacy = clamp(parseInt(d.eff) || 0, 0, 100);
      E.invalidate(); save();
    }
  });
  return modal;
}
/** Pointer, touch and keyboard on the dial. Pointer maths uses fractions of the element's own box, so the page zoom cancels out. */
function wireEffDial(form) {
  const el = form.querySelector('.eff'), svg = el.querySelector('svg'), out = form.querySelector('#eff-n'), inp = form.querySelector('input[name=eff]');
  let v = +inp.value, drag = false;
  // the typed figure is as wide as its digits (field-sizing: content); browsers without it get the width here
  const fit = () => { if (!CSS.supports('field-sizing', 'content')) out.style.width = (out.value.length || 1) + 'ch'; };
  const show = (x, hover) => { el.style.setProperty(hover ? '--h' : '--v', x / 100); if (document.activeElement !== out) out.value = Math.round(x); fit(); };
  const set = x => {
    v = clamp(Math.round(x), 0, 100);
    inp.value = v; show(v);
    el.classList.toggle('z', v === 0);
    el.setAttribute('aria-valuenow', v); el.setAttribute('aria-valuetext', v + ' percent');
  };
  /** Pointer to percent along the arc, and whether it is on the ring band. Below the centre line it snaps to the nearer end. */
  const at = e => {
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 220 - 110, y = 110 - (e.clientY - r.top) / r.height * 118;
    const p = y < 0 ? (x < 0 ? 0 : 100) : (Math.PI - Math.atan2(y, x)) / Math.PI * 100, h = Math.hypot(x, y);
    return { p: clamp(p, 0, 100), band: h > 68 && h < 118 && y > -14 };
  };
  set(v);
  // the figure under the ring is typed into: digits only, the dial follows each keystroke, Enter or leaving the field clamps to 0-100
  out.addEventListener('input', () => { out.value = out.value.replace(/\D/g, '').slice(0, 3); fit(); if (out.value !== '') set(+out.value); });
  out.addEventListener('blur', () => { set(out.value === '' ? v : +out.value); out.value = v; fit(); });
  out.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); out.blur(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(v + (e.key === 'ArrowUp' ? 1 : -1)); out.value = v; } });
  out.addEventListener('focus', () => out.select());
  el.addEventListener('pointerdown', e => {
    const a = at(e);
    if (!a.band) return;
    drag = true; el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true });
    el.classList.remove('hov'); set(a.p);
    el.classList.add('drag');                                // the first press eases in; once dragging the fill follows the pointer directly
    requestAnimationFrame(() => { if (drag) el.classList.add('live'); });
  });
  el.addEventListener('pointermove', e => {
    const a = at(e);
    if (drag) { set(a.p); return; }
    if (e.pointerType !== 'mouse') return;
    const on = a.band;
    el.classList.toggle('hov', on);
    if (on) show(a.p, true); else show(v);
  });
  const end = () => { drag = false; el.classList.remove('drag', 'live'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => { if (!drag) { el.classList.remove('hov'); show(v); } });
  el.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (step) set(v + step); else if (e.key === 'Home') set(0); else if (e.key === 'End') set(100); else return;
    e.preventDefault();
  });
}

registerActions({
  'lock.in': d => lockIn(d.card || null, d.task || null),
  'focus.done': () => { const id = focusCardId, task = focusTaskId; closeFocus(true); stopAndRate(); if (id) completeCard(id); else if (task) completeGoalTask(task); fx.sound('done'); const nx = nextUp(id); if (nx) toast(nx.line, '', { kind: 'good', ms: 9000, buttons: nx.buttons }); else toast('Task done', 'Start another block soon to keep your combo.', { kind: 'good', ms: 4500 }); },
  'focus.stop': () => { if (focusLeft() > 0) return; bailCheck(); closeFocus(true); stopAndRate(); },
  // a Pomodoro session has its own rating step on its screen, so it opens that instead
  'focus.hide': () => { if (focusLeft() === 0) closeFocus(); },   // Escape and the button alike: locked until the minimum time
  'focus.show': () => { const a = E.runningActivity(); if (a && S().game.pomo) openFocus(); else if (a) { focusCardId = a.runCardId || null; focusTaskId = a.runTaskId || null; openFocus(); } },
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
  'log.effAuto': d => {
    const dd = S().days[d.date || today()];
    if (dd) { dd.efficacy = null; E.invalidate(); save(); }   // null, not deleted: a missing key would let the synced copy bring the old value back
    closeModal();
  },
  'session.rate': (d, e, el) => {
    const a = S().activities.find(x => x.id === d.id);
    const s = a && (a.sessions || []).find(x => String(x.start) === d.start);
    if (!s) return;
    const v = +d.v / 5;
    s.eff = s.eff === v ? null : v;
    touch(a); E.invalidate();
    ui.inPlace = true; try { save(); } finally { ui.inPlace = false; }   // no redraw: the focus wave keeps its motion
    const row = el && el.closest('.sess');
    if (!row) return;
    row.querySelectorAll('.rate button').forEach((b, i) => b.classList.toggle('on', s.eff != null && s.eff * 5 >= i + 1 - 0.01));
    const eff = row.querySelector('.sess-eff'); if (eff) eff.textContent = s.eff != null ? `${Math.round(s.eff * 5)}/5` : '';
  }
});


/* ══════════════════════ LEVEL: the window behind the top-bar badge ══════════════════════ */
/* a picked column or point (the level week, the gym weeks, a lift chart) lets go when you click anywhere else */
document.addEventListener('click', e => {
  if (e.target.closest('.gym-week-bar, .lt-hit')) return;
  document.querySelectorAll('.gym-week-bar.sel, .lt-hit.sel').forEach(c => c.classList.remove('sel'));
  document.querySelectorAll('.gym-weeks.picking, .lt-plot.picking').forEach(p => p.classList.remove('picking'));
});
const xpSign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('en-GB');
const LV_PARTS = [['mission', 'Mission'], ['habits', 'Habits kept'], ['linked', 'Linked habits'], ['deep', 'Deep work'], ['milestones', 'Milestones'], ['tasks', 'Tasks'], ['result', 'Day result']];
let lvOpens = 0;   // rolling digits remember what they last showed; a fresh key per open makes each open roll up from zero
/** Today's level XP against yesterday's: the number and which way it went. */
function xpCompare(lv, k) {
  const t = lv.today.total, y = lv.days.length > 1 ? lv.days[lv.days.length - 2].total : 0, diff = t - y;
  const dir = diff > 0 ? 'up' : 'down';
  return `<div class="lw-today"><div><span class="k">Level XP today</span><b class="lw-big ${t < 0 ? 'neg' : ''}">${rollHtml('lvx' + k, xpSign(t))}<small>level XP</small></b></div>
      ${diff ? `<span class="md ${dir === 'up' ? 'up' : 'dn'}">${icon(dir)}${xpSign(diff)} level XP<span>vs yesterday</span></span>` : '<span class="md">Level with yesterday</span>'}</div>`;
}
/** The lit road line's gradient: each lit rank's pair, its first colour at its node and its second halfway to the next. */
const roadLine = road => {
  const lit = road.items.filter(x => x.state !== 'next'), pos = i => ((i + .5) / road.n * 100 - road.a) / Math.max(.01, road.b - road.a) * 100;
  const st = lit.flatMap((x, i) => { const g = rankGrad(x.r.color), p = Math.max(0, pos(i)), q = i < lit.length - 1 ? (p + pos(i + 1)) / 2 : 100; return [`${g.c1} ${p.toFixed(1)}%`, `${g.c2} ${Math.min(100, q).toFixed(1)}%`]; });
  return `linear-gradient(90deg,${st.length > 1 ? st.join(',') : '#38BDF8,#5B4BF5'})`;
};
const polar = (a, r) => [130 + Math.cos(a * Math.PI / 180) * r, 130 + Math.sin(a * Math.PI / 180) * r].map(v => v.toFixed(1));
function lvGauge(lv, cur, next) {   // cur and next are the current rank's gradient pair, not two ranks
  const g = gaugeModel({ pct: lv.pct, from: lv.rank.from, to: lv.rank.to, level: lv.level }, cur, next);
  let bars = '', glow = '', pts = '', dots = '', sd = 5;
  for (const b of g.bars) {
    const [x0, y0] = polar(b.a, b.long ? 98 : 104), [x1, y1] = polar(b.a, 118), l = `x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"`;
    const col = b.tip ? '#fff' : b.on ? b.color : 'rgba(200,212,255,.09)';
    bars += `<line ${l} class="${b.on ? 'on' : ''}" style="--i:${b.i}" stroke="${col}" stroke-width="4.5"/>`;
    if (b.on) glow += `<line ${l} stroke="${col}" stroke-width="6"/>`;
  }
  dots = g.dots.map(d => { const [x, y] = polar(d.a, 84);
    return d.state === 'kept' ? `<circle cx="${x}" cy="${y}" r="3" fill="${cur}" style="filter:drop-shadow(0 0 4px ${cur})"><title>Level ${d.level}</title></circle>`
      : d.state === 'now' ? `<circle class="pulse" cx="${x}" cy="${y}" r="4.5" fill="none" stroke="${cur}" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="4.5" fill="#fff" style="filter:drop-shadow(0 0 6px ${cur})"><title>Level ${d.level}, now</title></circle>`
      : `<circle cx="${x}" cy="${y}" r="2.5" fill="none" stroke="${cur}" stroke-opacity=".4" stroke-width="1.2"><title>Level ${d.level}</title></circle>`; }).join('');
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;   // fixed seed: the specks sit the same every open
  if (g.lit) for (let i = 0; i < 18; i++) { const [x, y] = polar(120 + 300 * (g.lit / 60) * rnd(), 111 + (rnd() - .5) * 30);
    pts += `<circle class="pt" cx="${x}" cy="${y}" r="${(.5 + rnd() * .9).toFixed(2)}" fill="${mixHex(cur, '#ffffff', .4)}" style="--dx:${(rnd() * 6 - 3).toFixed(1)}px;--dy:${(rnd() * 6 - 3).toFixed(1)}px;animation-delay:-${(rnd() * 4).toFixed(1)}s"/>`; }
  return `<svg viewBox="0 0 260 260" role="img" aria-label="${lv.into} of ${lv.need} level XP to level ${lv.level + 1}"><g class="glow">${glow}</g>${bars}${dots}${pts}</svg>`;
}
function lvWeek(lv) {
  const t = today(), { week, lo, hi } = weekModel(lv.days, t, addDays), W = 520, top = 24, bot = 140, cw = W / 7, bw = 28;
  const y = v => bot - (v - lo) / (hi - lo) * (bot - top), y0 = y(0), dayY = bot + (lo < 0 ? 34 : 20);
  const have = week.filter(x => x.avg != null);
  // the bars in the current rank's pair as on main (.gbar): its first colour at the top, the second by 45% from the foot, fading out
  let s = `<defs><linearGradient id="lwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c1)"/><stop offset=".55" stop-color="var(--c2)"/><stop offset="1" stop-color="var(--c2)" stop-opacity="0"/></linearGradient>
    <linearGradient id="lwn" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF3B4E"/><stop offset="1" stop-color="#FF3B4E" stop-opacity="0"/></linearGradient></defs>`;
  week.forEach((x, i) => {
    const c = cw * i + cw / 2, rest = E.isRest(x.d);
    if (i) s += `<line x1="${cw * i}" y1="${top - 10}" x2="${cw * i}" y2="${dayY - 10}" stroke="rgba(200,212,255,.06)"/>`;
    if (rest || x.v == null) s += `<text x="${c}" y="${y0 - 6}" text-anchor="middle" class="d">${rest ? 'Rest' : 'None'}</text>`;
    else { const neg = x.v < 0, h = Math.max(2, Math.abs(y(x.v) - y0));
      const top = neg ? y0 : y0 - h, x0 = c - bw / 2;
      s += `<path d="${roundTop(x0, top, bw, h, 4, neg)}" class="bar${neg ? ' neg' : ''}${x.today ? ' t' : ''}" fill="url(#${neg ? 'lwn' : 'lwg'})" style="--i:${i}"/>
        <text x="${c}" y="${(neg ? y(x.v) + 15 : Math.min(y0 - h, y(x.avg)) - 8).toFixed(1)}" text-anchor="middle" class="${x.today ? 't' : ''}">${xpSign(x.v)}</text>`; }
    s += `<text x="${c}" y="${dayY}" text-anchor="middle" class="d ${x.today ? 't' : ''}">${x.today ? 'Today' : fmtDate(x.d, { weekday: 'short' })}</text>`;
  });
  const pt = have.map(x => [cw * week.indexOf(x) + cw / 2, y(x.avg)]);
  // a smooth line through the points (Catmull-Rom as cubic Beziers); a control point stays between its two ends in height, so it never overshoots
  const curve = pt.map(([x, yy], i) => { if (!i) return `M${x.toFixed(1)} ${yy.toFixed(1)}`;
    const p0 = pt[i - 2] || pt[i - 1], p1 = pt[i - 1], p3 = pt[i + 1] || pt[i], lo = Math.min(p1[1], yy), hi = Math.max(p1[1], yy), cl = v => Math.min(hi, Math.max(lo, v));
    return `C${(p1[0] + (x - p0[0]) / 6).toFixed(1)} ${cl(p1[1] + (yy - p0[1]) / 6).toFixed(1)} ${(x - (p3[0] - p1[0]) / 6).toFixed(1)} ${cl(yy - (p3[1] - p1[1]) / 6).toFixed(1)} ${x.toFixed(1)} ${yy.toFixed(1)}`; }).join('');
  if (have.length) s += `<defs><filter id="lwb" filterUnits="userSpaceOnUse" x="-20" y="-20" width="${W + 40}" height="${dayY + 40}"><feGaussianBlur stdDeviation="5"/></filter></defs>
    <g class="avg">${have.length > 1 ? `<path d="${curve}" pathLength="1" fill="none" stroke="var(--ln)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" filter="url(#lwb)" opacity=".55"/><path d="${curve}" pathLength="1" fill="none" stroke="var(--ln)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}${pt.map(([x, yy]) => `<circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.6" fill="#000" stroke="var(--ln)" stroke-width="1.4"/>`).join('')}</g>`;
  return `<svg class="lw-wk" viewBox="0 0 ${W} ${dayY + 8}" role="img" aria-label="Level XP over the last seven days with the seven-day average">${s}</svg>`;
}
export function openLevel() {
  const st = S(), lv = E.levelState(), k = ++lvOpens, rk = lv.rank, gr = rankGrad(rk.cur.color), cur = gr.c1;
  const rows = partRows(lv.today.parts, LV_PARTS), road = roadModel(st.settings.ranks, lv.level, E.LEVEL_MAX), top = lv.level >= E.LEVEL_MAX;
  // the forecast: the average of the last seven days (the days with a total), as the Level week's line shows it
  const by = Object.fromEntries(lv.days.map(x => [x.d, x.total])), got = [0, 1, 2, 3, 4, 5, 6].map(i => by[addDays(today(), -i)]).filter(v => v != null);
  const eta = top ? '' : level100Line(E.levelStart(E.LEVEL_MAX) - lv.xp, got.length ? got.reduce((a, b) => a + b, 0) / got.length : 0);
  const m = openModal({
    title: `Level ${lv.level}`, cancel: '', footer: '', wide: true,
    onMount: f => { f.classList.add('lvm'); f.querySelector('.modal-h .icon-btn').insertAdjacentHTML('beforebegin', `<button type="button" class="btn ghost" data-act="level.settings">${icon('settings')} What earns level XP</button>`); rollIn(f, { fromZero: true }); },
    body: `<div class="lw-g" style="--rk:${cur};--rk2:${gr.c2}">
        <div><div class="lw-gauge">${lvGauge(lv, cur, gr.c2)}<div class="lw-c"><span class="k">Level</span><b>${rollHtml('lvn' + k, lv.level)}</b><span class="rk">${esc(rk.cur.name)}</span></div></div>
          <div class="lw-two"><div><span class="k">${top ? 'The top level' : `To level ${lv.level + 1}`}</span>${top ? '' : `<b>${rollHtml('lvi' + k, lv.into.toLocaleString('en-GB'))}<small>of ${lv.need.toLocaleString('en-GB')} level XP</small></b>`}</div>
            <div><span class="k">In total</span><b>${rollHtml('lvt' + k, lv.xp.toLocaleString('en-GB'))}<small>level XP</small></b></div></div></div>
        <div>${xpCompare(lv, k)}
          <div class="lw-sec"><div class="lw-l">Today's level XP</div>
            ${rows.map((r, i) => `<div class="lp ${r.neg ? 'neg' : ''}" style="--i:${i}"><span class="n">${r.name}</span><span class="tr"><i style="width:${(r.share * 100).toFixed(1)}%"></i></span><b>${xpSign(r.v)}</b></div>`).join('') || '<div class="lw-none">Nothing yet today.</div>'}</div>
          <div class="lw-sec" style="--c1:${gr.c1};--c2:${gr.c2};--ln:${gr.ln}"><div class="lw-l">Last week<span class="meta"><i></i>7-day average</span></div>${lvWeek(lv)}</div>
        </div>
      </div>
      <div class="ranks"><div class="lw-l">Ranks</div><div class="road-s"><div class="road" style="--a:${road.a.toFixed(2)}%;--b:${road.b.toFixed(2)}%;--n:${road.n};--lg:${roadLine(road)}">${road.items.map(({ r, lo, hi, state }, i) => `<div class="rn ${state === 'next' ? '' : state}" style="--rk:${rankGrad(r.color).c1};--rk2:${rankGrad(r.color).c2};--i:${i}"><i></i><b>${esc(r.name)}</b><span>${lo === hi ? `level <em>${lo}</em>` : `levels <em>${lo}</em> to <em>${hi}</em>`}</span></div>`).join('')}</div></div></div>${eta}`
  });
  return m;
}
registerActions({
  'level.open': () => openLevel(),
  'level.settings': () => { closeModal(); ui.settingsTab = 'game'; location.hash = '#/settings'; refresh(); }
});

export { openBrief, openDebrief, stopAndRate };
