/* HOME: the day at a glance: you against the rival, the mission, the
   next task to lock in on, habits, and the logbook. */
import { S, save, touch } from '../store.js';
import * as E from '../engine.js';
import { registerActions, runAction, toast, openModal, segHtml } from '../ui.js';
import { icon } from '../icons.js';
import { esc, today, addDays, fmtMins, fmtDate, fmtTimer, uid, safeColor, daysBetween } from '../util.js';
import { ui, refresh } from '../bus.js';
import { duelDial, monthDots, radarChart, weekColumns } from '../charts.js';
import { rollHtml, rollIn } from '../roll.js';
import { L, lockLabel, objectiveRows } from '../flows.js';
import { makeSortable } from '../drag.js';
import { priHtml } from './board.js';
import * as fx from '../fx.js';
import { applyPreset, parseSteps, wholeIn } from '../pomocalc.js';


/* Phone folds, per device (never in S()). Absent = closed. Kept on the section's class, which the tick never rewrites. */
const foldKey = k => 'hq.home.' + k + 'Open';
function foldOpen(k) { try { return localStorage.getItem(foldKey(k)) === '1'; } catch { return false; } }
const FOLD_LABEL = { goals: 'main goals', duel: 'details' };
const foldAria = (k, open) => `${open ? 'Hide' : 'Show'} ${FOLD_LABEL[k]}`;
const foldBtn = (k, label, cls = '') => `<button class="btn sm ghost fold-btn ${cls}" data-act="home.fold" data-k="${k}" aria-expanded="${foldOpen(k)}" aria-label="${foldAria(k, foldOpen(k))}">${label}${icon('down')}</button>`;

/* ── main goals: the lasting ones, written out again each morning ── */
function goalsHtml() {
  const t = today(), cur = E.dayGoals(t), prev = E.prevDayGoals(t), x = S().settings.xp;
  // Three lines to start with (or as many as you wrote last time). More only when you ask.
  const asked = (S().days[t] || {}).goalRows;
  const n = Math.max(1, cur.length, asked != null ? asked : Math.max(3, prev.length));
  let rows = '';
  for (let i = 0; i < n; i++) {
    const g = cur[i] || { t: '' }, ghost = prev[i] ? prev[i].t : '';
    rows += `<div class="dg-row"><input class="input dg" value="${esc(g.t)}" placeholder="${esc(ghost || 'A goal you are working toward')}" maxlength="140" data-change="home.goal" data-i="${i}" data-fk="dg${i}" aria-label="Main goal ${i + 1}" autocomplete="off">
      <button class="icon-btn sm dg-x" data-act="home.goalDel" data-i="${i}" data-n="${n}" title="Remove this goal" aria-label="Remove goal ${i + 1}">${icon('x')}</button></div>`;
  }
  const earned = E.goalXP(t);
  const filled = cur.filter(g => g.t).length;
  return `<div class="goals-row"><span class="eyebrow">Main goals<span class="fold-n"> \u00b7 ${filled}</span></span>${foldBtn('goals', '', 'fold-goals')}
    <div class="dgs">${rows}</div>
    <span class="pill ${earned ? 'good' : ''}" title="Writing your goals out each day earns ${x.goal} XP each, for up to ${x.goalCap} goals.">${earned ? `+${earned} XP` : `+${x.goal} XP each`}</span>
    <button class="btn sm ghost" data-act="home.goalAdd" data-n="${n}" title="Add another goal">${icon('plus')} Add goal</button></div>`;
}

/* ── you vs the rival ── */
/* The window is a few slots (data-slot). The tick rewrites a slot only when its markup changed, so the dial's particles,
   the rolling figures and the build-in animations are not restarted every second. */
function duelHtml() {
  const t = today(), rest = E.isRest(t), show = S().settings.modules.shadow, name = esc(L().shadow);
  const sc = E.dayScore(t), him = E.shadowXP(t), pace = E.shadowPaceNow(), w = E.winMinutes(), now = E.nowMinutes();
  const dl = E.dayLeft(now, w), gap = sc.total - pace, vs = show && !rest;
  const sub = rest ? "It's a rest day" : show ? `${him} to beat` : '';
  const lead = gap === 0 ? 'Level' : gap > 0 ? 'Ahead' : 'Behind';
  return `<div class="daybar" data-slot="hours" title="${esc(dl.title)}">${dl.figure ? `<b>${esc(dl.figure)}</b>` : ''}<span class="k">${esc(dl.label)}</span></div>
    <div class="dial-box" data-slot="dial">${duelDial({ you: sc.total, shadow: him, pace, dayFrac: (now - w.start) / w.total, showShadow: vs, rest, id: 'home' })}
      <div class="dc"><span class="k">${show ? 'XP today' : 'Today'}</span><b>${rollHtml('xp', sc.total)}</b>${sub ? `<span class="s">${esc(sub)}</span>` : ''}</div></div>
    ${vs ? `<div class="vs ${gap > 0 ? 'ahead' : gap === 0 ? 'level' : 'behind'}" data-slot="vs">
      <span class="k">You</span><span class="k mid">${lead}</span><span class="k">${name}</span>
      <b class="f you">${rollHtml('you', sc.total)}</b><b class="f mid">${rollHtml('gap', (gap > 0 ? '+' : gap < 0 ? '-' : '') + Math.abs(gap))}</b><b class="f sh">${rollHtml('pace', pace)}</b></div>` : ''}`;
}
/** Redraw only the slots whose markup changed; when the set of slots changed the whole host is rebuilt. */
function patchSlots(host, html) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const next = [...tmp.querySelectorAll(':scope > [data-slot]')], cur = [...host.querySelectorAll(':scope > [data-slot]')];
  if (next.map(n => n.dataset.slot).join() !== cur.map(n => n.dataset.slot).join()) { host.innerHTML = tmp.innerHTML; signSlots(host); return; }
  next.forEach((n, i) => { if (cur[i].dataset.sig !== n.outerHTML) { n.dataset.sig = n.outerHTML; cur[i].replaceWith(n); } });
}
/* The dial's arcs and notch hold their value in --v and move by a CSS transition. A redrawn node starts at the value the old one was
   showing (read live, so a move that is cut short carries on from where it had got to) and is then sent to the new one. */
const arcFrom = {};
function liveV(el) {
  const cs = getComputedStyle(el);
  if (el.classList.contains('notch')) { const m = cs.transform.match(/matrix\(([^,]+),\s*([^,]+)/); return m ? ((Math.atan2(+m[2], +m[1]) * 180 / Math.PI + 360) % 360) / 270 : null; }
  const v = parseFloat(cs.strokeDasharray);
  return Number.isFinite(v) ? v : null;
}
const grabArcs = root => root.querySelectorAll('[data-arc]').forEach(el => { const v = liveV(el); if (v != null) arcFrom[el.dataset.arc] = v; });
function moveArcs(root) {
  root.querySelectorAll('[data-arc]:not([data-moved])').forEach(el => {
    el.dataset.moved = 1;
    const was = arcFrom[el.dataset.arc], now = parseFloat(el.style.getPropertyValue('--v'));
    delete arcFrom[el.dataset.arc];
    if (was == null || Math.abs(was - now) < 0.0005 || fx.motion() === 'off') return;
    el.style.setProperty('--v', was);
    void el.getBoundingClientRect();
    el.style.setProperty('--v', now);
  });
}
/** Remember what each slot was drawn from (before a rolling figure rewrites its inside). */
const signSlots = host => host.querySelectorAll(':scope > [data-slot]').forEach(n => { n.dataset.sig = n.outerHTML; });
/** The month: wins still needed, a calendar of dots and the count of days won, lost and rested. A button, so the tick rewrites it only when it changes. */
function monthBlockHtml() {
  if (!S().settings.modules.shadow) return '';
  const t = today(), month = t.slice(0, 7), b = E.monthBoard(month);
  const name = new Date(+month.slice(0, 4), +month.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'long' });
  const xpOf = d => (S().game.days[d] || {}).x || (d === t ? E.dayXP(d) : 0);
  const head = b.secured ? 'Won' : b.outOfReach ? 'Out of reach' : `<b>${b.need}</b>to win`;
  const tip = b.secured ? `You have won ${name}.` : b.outOfReach ? `${name} is out of reach. Best finish: ${b.w + b.open} wins.` : `Wins still needed to take ${name}, from ${b.open} day${b.open === 1 ? '' : 's'} left`;
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<span class="cd">${d}</span>`).join('');
  return `<button class="month" data-act="nav.go" data-tab="calendar" title="Open the calendar">
    <span class="month-h"><span class="eyebrow">${esc(name)}</span><span class="towin" title="${esc(tip)}">${head}</span></span>
    <span class="cal" role="img" aria-label="${esc(`${name} so far: ${b.w} won, ${b.l} lost, ${b.r} rest`)}">${dow}${monthDots(b, { xpOf, today: t })}</span>
    <span class="cal-k"><span><i class="W"></i><b>${b.w}</b>won</span><span><i class="L"></i><b>${b.l}</b>lost</span><span><i class="R"></i><b>${b.r}</b>rest</span></span></button>`;
}
/** The combo beside Lock in: back-to-back blocks multiply what they pay. */
function comboHtml() {
  const c = E.dayScore(today()).combo;
  return `<b class="num">${c.mult.toFixed(1)}×</b>${c.chain > 1 ? `<span>${c.chain} in a row</span>` : ''}`;
}
const comboTitle = 'Working in back-to-back blocks multiplies your XP. A gap of more than 10 minutes, or a break, resets it.';

/* ── mission + lock in ── */
function missionHtml() {
  const st = S(), t = today();
  if (!st.settings.modules.mission) return '';
  const m = E.missionFor(t), has = E.hasMission(t), ex = E.execScoreFor(t);
  return `<div class="card-h"><span class="eyebrow">${esc(L().mission)}</span>
      ${has ? `<span class="pill ${ex >= 60 ? 'good' : ex >= 40 ? 'warn' : 'bad'}">${ex}% done</span>` : ''}
      <button class="icon-btn sm" data-act="brief.open" title="${has ? 'Edit the mission' : 'Set the mission'}" aria-label="${has ? 'Edit the mission' : 'Set the mission'}">${icon('edit')}</button></div>
    ${has ? `<div class="objs">${objectiveRows(m)}</div>`
      : `<div class="empty" style="padding:10px 0 4px">${E.isRest(t) ? "It's a rest day, so you don't need one." : "You haven't set a mission for today yet."}
          <br><button class="btn sm primary" data-act="brief.open">Set today's mission</button></div>`}
    <div class="sep"></div>`;
}
const TOP_TASKS = 3;
const selLine = sel => sel ? `${esc(sel.text.slice(0, 60))} · ${esc(E.label(E.activityForCard(sel)))}` : esc(E.label(E.focusActivity()));
function lockHtml() {
  const st = S(), cards = st.cards.today || [];
  const sel = cards.find(c => c.id === ui.selCard) || cards[0] || null;
  const act = sel ? E.activityForCard(sel) : E.focusActivity();
  const running = E.runningActivity();
  const rows = cards.slice(0, TOP_TASKS).map(c => {
    const tag = st.tags.find(x => x.id === c.tagId), isSel = sel && sel.id === c.id;
    const live = running && running.runCardId === c.id;
    return `<div class="task ${tag ? 'tagged' : ''} ${isSel ? 'sel' : ''} ${live ? 'live' : ''}" ${tag ? `style="--c:${safeColor(tag.color)}"` : ''} data-act="home.select" data-nofx data-id="${esc(c.id)}" data-flip="c-${esc(c.id)}" role="button" tabindex="0" aria-pressed="${isSel}">
      <button class="check" data-act="card.complete" data-id="${esc(c.id)}" title="Mark as done" aria-label="Mark as done">${icon('check')}</button>
      <div class="grow"><div class="task-t">${esc(c.text)}${c.pri ? ` ${priHtml(c.pri)}` : ''}</div>
        <div class="task-m">${tag ? `<span class="tag" style="color:${safeColor(tag.color)}"><i></i>${esc(tag.name)}</span>` : ''}
          ${c.est ? `<span>${fmtMins(c.est)}</span>` : ''}
          ${c.deadline ? `<span class="${c.deadline < today() ? 'tone-bad' : ''}">due ${fmtDate(c.deadline, { day: 'numeric', month: 'short' })}</span>` : ''}</div></div>
      <button class="icon-btn sm" data-act="lock.in" data-card="${esc(c.id)}" title="Start this task" aria-label="Start this task">${icon('play')}</button>
    </div>`;
  }).join('');
  const up = E.dayScore(today()).combo.mult > 1;
  const combo = `<span class="lock-combo ${up ? 'up' : ''}" id="home-combo" title="${esc(comboTitle)}">${comboHtml()}</span>`;
  // the whole bar is one button: Lock in, or open the running timer; the combo is part of it
  const fs = st.settings.focus;
  // the preset for the next session; one that is running keeps the plan it started with, so it hides meanwhile
  const preset = fs.mode === 'pomodoro' && !st.game.pomo
    ? segHtml('foc.pick', [['classic', '25/5'], ['50-10', '50/10'], ['custom', 'Custom'], ['ladder', 'Ladder']], fs.ladder.on ? 'ladder' : ['classic', '50-10'].includes(fs.preset) ? fs.preset : 'custom').replace('role="group"', 'role="group" data-seg="preset" aria-label="Pomodoro preset"') : '';
  const mode = `<div class="lock-mode">${segHtml('foc.mode', [['open', st.settings.labels.lockIn], ['pomodoro', 'Pomodoro']], fs.mode).replace('class="seg" role="group">', 'class="seg" data-sw="mode" role="group"><span class="ind" aria-hidden="true"></span>')}${preset}</div>`;   // the mode switch stays first, so it never moves
  return `
    ${mode}${running
      ? `<button class="lock-row running" data-act="focus.show"><span class="lockin running"><span class="lockin-t">${esc(E.label(running))} · <span id="home-run">${fmtTimer(Date.now() - running.lastStart)}</span></span>
           <span class="lockin-s">Tap to open the focus view</span></span>${combo}</button>`
      : `<button class="lock-row" data-act="lock.in"><span class="lockin"><span class="lockin-t">${esc(lockLabel())}</span>
           <span class="lockin-s"><span class="ls">${selLine(sel)}</span></span></span>${combo}</button>`}
    <div class="card-h tasks-h"><span class="eyebrow">Top 3 tasks</span>
      <button class="btn sm ghost" data-act="nav.go" data-tab="board">${cards.length > TOP_TASKS ? `${cards.length - TOP_TASKS} more in Tasks` : 'Open Tasks'}</button></div>
    <div class="tasks">${rows || `<div class="empty" style="padding:10px 0 6px">No tasks for today yet.</div>`}</div>
    <form class="add" data-quickadd>
      <input name="text" placeholder="Add a task for today" maxlength="200" data-fk="home-add" aria-label="Add a task for today">
      <button type="submit" aria-label="Add task">${icon('plus')}</button>
    </form>`;
}

/* ── logbook ── */
function logbookHtml() {
  const lb = E.logStatus(), day = S().days[today()] || {};
  const item = (ok, label, act, ico, hint, val = '') => `<button class="log ${ok ? 'ok' : ''}" data-act="${act}" title="${esc(hint)}">${icon(ok ? 'check' : ico)}<span>${label}</span>${val ? `<i>${esc(val)}</i>` : ''}</button>`;
  return `<div class="card-h"><span class="eyebrow">Logbook</span></div>
    <div class="logbook">
      ${item(lb.sleep, 'Sleep', 'log.sleep', 'bed', "Log last night's sleep", lb.sleep && day.sleep && day.sleep.hrs ? day.sleep.hrs + 'h' : '')}
      ${item(lb.rated, lb.unrated ? `${lb.unrated} to rate` : 'Sessions rated', 'home.rate', 'gauge', 'Rate how focused each deep work session was')}
      ${item(lb.efficacy, 'Efficacy', 'log.efficacy', 'goals', 'Rate how well the day went', lb.efficacy && day.efficacy != null ? day.efficacy + '%' : '')}
      ${item(lb.journal, 'Debrief', 'debrief.open', 'note', 'Write up the day')}
    </div>`;
}

/* ── today: the radar beside the measures, against yesterday ── */
/** "↑ 1 vs yesterday": arrow and words, so the tone is never the only signal. Nothing when yesterday has no figure. */
function deltaLine(m, vs = 'yesterday') {
  if (m.delta == null) return '';
  const mins = m.key === 'focus' ? Math.round(Math.abs(m.delta) / 60000) : Math.abs(m.delta);
  if (!mins) return `<span class="md">Same as ${vs}</span>`;
  const up = m.delta > 0, n = m.key === 'focus' ? fmtMins(mins) : mins + (m.key === 'mission' || m.key === 'efficacy' ? '%' : '');
  return `<span class="md ${up ? 'up' : 'dn'}">${up ? '\u2191' : '\u2193'} ${n} <span>vs ${vs}</span></span>`;
}
function todayBodyHtml() {
  const ms = E.homeMeasures();
  return `<div class="rad-box" data-slot="radar">${radarChart(ms, { id: 'home' })}</div>
    <div class="mets" data-slot="mets">${ms.map(m => {
      const go = m.tab ? { act: 'nav.go', tab: m.tab, to: m.tab === 'board' ? 'Tasks' : m.tab === 'track' ? 'Track' : 'Habits' }
        : m.key === 'mission' ? { act: 'brief.open', to: 'the mission' } : m.key === 'level' ? { act: 'level.open', to: 'your level' } : null;
      const label = `${esc(m.label)}: ${esc(m.shown)}`;
      return `<${go ? 'button' : 'div'} class="met"${go ? ` data-act="${go.act}"${go.tab ? ` data-tab="${go.tab}"` : ''} aria-label="${label}. Open ${go.to}"` : ''}>
        <span class="ml">${esc(m.label)}</span><b>${rollHtml('m-' + m.key, m.shown)}</b>${deltaLine(m)}${go ? icon('right') : ''}</${go ? 'button' : 'div'}>`;
    }).join('')}</div>`;
}
function todayHtml() {
  return `<div class="card-h"><span class="eyebrow">Today</span><span class="meta">against yesterday</span></div>
    <div class="today-b" id="home-today-b">${todayBodyHtml()}</div>`;
}

/* ── lower row ── */
function weekHtml() {
  const g = S().game, t = today(), shadow = S().settings.modules.shadow, rows = [];
  for (let i = 6; i >= 1; i--) { const d = addDays(t, -i), r = g.days[d] || {}; rows.push({ d, x: r.x || 0, s: r.s || 0, v: r.v || '' }); }
  rows.push({ d: t, x: E.dayXP(t), s: E.shadowXP(t), v: E.isRest(t) ? 'R' : 'T' });
  return `<div class="card-h"><span class="eyebrow">Last 7 days</span>${shadow ? `<span class="meta"><i class="rv-key"></i>${esc(L().shadow)}</span>` : ''}</div>
    ${weekColumns(rows, { showShadow: shadow })}`;
}

function deadlinesHtml() {
  const st = S(), t = today(), items = [];
  st.goals.forEach(g => { if (g.deadline) items.push({ name: g.name, d: g.deadline, color: g.color }); });
  st.columns.forEach(c => { if (c.id !== 'done') (st.cards[c.id] || []).forEach(k => { if (k.deadline) items.push({ name: k.text, d: k.deadline, color: null }); }); });
  items.sort((a, b) => (a.d < b.d ? -1 : 1));
  const row = it => { const n = daysBetween(t, it.d);
    const when = n < 0 ? `${-n} day${n === -1 ? '' : 's'} late` : n === 0 ? 'Today' : `${n} day${n === 1 ? '' : 's'}`;
    return `<div class="li"><span class="dot" style="background:${safeColor(it.color, '#888888')}"></span><span class="grow ell">${esc(it.name)}</span>
      <span class="dd ${n < 0 ? 'late' : n === 0 ? 'soon' : ''}">${when}</span></div>`; };
  return `<div class="card-h"><span class="eyebrow">Deadlines</span></div>
    <div class="list">${items.slice(0, 5).map(row).join('') || '<div class="empty">No deadlines coming up.</div>'}</div>`;
}
/* The preset row's raised pill is one element that slides. A redraw replaces the buttons, so where the pill was is kept
   (per switch) and it is drawn there first, then moved to the chosen option on the shared spring. */
const segPos = new Map();
function slideSegs(root) {
  const still = fx.motion() === 'off' || ui.entering, seen = new Set();   // (nothing here may measure the page before the old pill position is set)
  root.querySelectorAll('[data-seg]').forEach(seg => {
    const k = seg.dataset.seg, btns = [...seg.querySelectorAll('button')], i = btns.findIndex(b => b.classList.contains('on')), prev = segPos.get(k);
    const set = (x, w) => { seg.style.setProperty('--x', x.toFixed(2) + 'px'); seg.style.setProperty('--w', w.toFixed(2) + 'px'); };
    seen.add(k);
    if (i < 0) return;
    const slide = prev && prev.i !== i && prev.n === btns.length && !still;
    if (slide) { btns[i].classList.remove('on'); btns[prev.i].classList.add('on'); set(prev.x, prev.w); }   // drawn where the pill was
    const z = fx.zoom(), s = seg.getBoundingClientRect(), r = btns[i].getBoundingClientRect(), x = (r.left - s.left) / z - 1, w = r.width / z;
    segPos.set(k, { i, n: btns.length, x, w });
    // two frames later (so the old picture has been drawn) the pill moves and the labels cross-fade
    if (slide) requestAnimationFrame(() => requestAnimationFrame(() => { btns[prev.i].classList.remove('on'); btns[i].classList.add('on'); set(x, w); }));
    else { seg.classList.add('nt'); set(x, w); seg.offsetWidth; seg.classList.remove('nt'); }
  });
  [...segPos.keys()].forEach(k => { if (!seen.has(k)) segPos.delete(k); });
}

/* The Lock in / Pomodoro switch is mounted once. A redraw of Home swaps its fresh copy for this node and patches only the state
   (which option is on, the preset row), so nothing else can set its slide off. The click itself starts the slide in the same
   frame: the pill (.ind) goes by WAAPI from where it is now (mid-slide included) to the chosen option, on the island's spring. */
let modeEl = null, modeFocus = null;
const pillAt = seg => { const b = seg.querySelector('button.on'); if (!b) return null;
  const z = fx.zoom(), s = seg.getBoundingClientRect(), r = b.getBoundingClientRect(); return { x: (r.left - s.left) / z - 1, w: r.width / z }; };
function placePill(seg, animate) {
  const ind = seg.querySelector('.ind'), to = pillAt(seg);
  if (!ind || !to) return;
  const cs = getComputedStyle(ind), from = { transform: cs.transform === 'none' ? `translateX(${to.x}px)` : cs.transform, width: cs.width };   // the live value, so a second click retargets from where the pill is
  const end = { transform: `translateX(${to.x.toFixed(2)}px)`, width: `${to.w.toFixed(2)}px` };
  ind.getAnimations().forEach(a => a.cancel());
  Object.assign(ind.style, end);
  ind.dataset.at = [...seg.children].findIndex(b => b.classList.contains('on'));
  if (animate && fx.motion() !== 'off') ind.animate([from, end], { duration: 420, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out' });
}
function wireMode(el) {
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-sw] button'), seg = b && b.parentElement;
    if (!b || b.classList.contains('on')) return;
    seg.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    placePill(seg, true);
  });
}
function adoptMode(root) {
  const fresh = root.querySelector('.lock-mode');
  if (!fresh) { modeEl = null; return; }
  if (!modeEl || ui.entering) { const p0 = fresh.querySelector('[data-seg]'); if (p0) p0.dataset.sig = p0.outerHTML; modeEl = fresh; wireMode(fresh); placePill(fresh.querySelector('[data-sw]'), false); return; }
  const kept = modeEl, ks = kept.querySelector('[data-sw]'), fs = fresh.querySelector('[data-sw]');
  fs.querySelectorAll('button').forEach((fb, i) => { const kb = ks.querySelectorAll('button')[i]; kb.className = fb.className; kb.setAttribute('aria-pressed', fb.getAttribute('aria-pressed')); if (kb.textContent !== fb.textContent) kb.textContent = fb.textContent; });
  const kp = kept.querySelector('[data-seg]'), fp = fresh.querySelector('[data-seg]'), sig = fp && fp.outerHTML;
  if (fp) fp.dataset.sig = sig;
  if (!fp) { if (kp) kp.remove(); } else if (!kp) kept.append(fp); else if (kp.dataset.sig !== sig) kp.replaceWith(fp);
  fresh.replaceWith(kept);
  const at = [...ks.children].findIndex(b => b.classList.contains('on'));
  if (ks.querySelector('.ind').dataset.at !== String(at)) placePill(ks, true);   // the state changed some other way (Settings, sync): slide there
  if (modeFocus && kept.contains(modeFocus)) modeFocus.focus({ preventScroll: true });
}
addEventListener('resize', () => document.querySelectorAll('[data-seg]').forEach(seg => { const b = seg.querySelector('button.on'); if (!b) return; const s = seg.getBoundingClientRect(), r = b.getBoundingClientRect(), z = fx.zoom();
  seg.style.setProperty('--x', ((r.left - s.left) / z - 1).toFixed(2) + 'px'); seg.style.setProperty('--w', (r.width / z).toFixed(2) + 'px'); }));
addEventListener('resize', () => document.querySelectorAll('[data-sw]').forEach(seg => placePill(seg, false)));
let lastToday = 0;   // when the Today figures were last refreshed
export default {
  render() {
    const old = document.getElementById('home-duel');
    if (!document.querySelector('#view .lock-mode')) modeEl = null;   // Home is not on screen: nothing to keep
    modeFocus = modeEl && modeEl.contains(document.activeElement) ? document.activeElement : null;
    if (old) grabArcs(old);   // about to be replaced: note where the arcs are
    const st = S(), t = today(), rest = E.isRest(t), b = E.restBudget(t);
    return `<div class="home">
      <section class="card home-goals${foldOpen('goals') ? ' fold-open' : ''}" aria-label="Main goals">${goalsHtml()}</section>
      <section class="card home-duel${foldOpen('duel') ? ' fold-open' : ''}" aria-label="Today's score">
        <div class="card-h"><span class="eyebrow">${st.settings.modules.shadow ? `You vs ${esc(L().shadow)}` : 'Today'}</span>
          <button class="btn sm ghost" data-act="home.campaign" aria-label="${st.game.campaign.on ? 'End campaign' : 'Start a campaign'}" title="${st.game.campaign.on ? `End ${esc(st.game.campaign.name)}` : 'Start a campaign'}">${icon('crosshair')}<span class="lbl">${st.game.campaign.on ? 'End campaign' : 'Campaign'}</span></button>
          <button class="btn sm ${rest ? 'primary' : 'ghost'}" data-act="rest.toggle" aria-label="${rest ? 'Rest day on' : 'Rest day'}" title="A rest day is not scored. You have ${b.left} of ${b.allowed} left this week.">${icon('moon')}<span class="lbl">${rest ? 'Rest day on' : 'Rest day'}</span></button>
          ${st.settings.modules.shadow ? `<button class="icon-btn sm" data-act="home.shadowInfo" title="Today's numbers" aria-label="Today's numbers">${icon('help')}</button>` : ''}</div>
        <div id="home-duel">${duelHtml()}</div>
        ${st.settings.modules.shadow ? foldBtn('duel', 'Details', 'fold-duel') : ''}
        <div id="home-stats">${monthBlockHtml()}</div>
      </section>
      <section class="card home-main" aria-label="Mission and tasks">${missionHtml()}<div id="home-lock">${lockHtml()}</div></section>
      <section class="card home-today" id="home-today" aria-label="Today at a glance">${todayHtml()}</section>
      <div class="home-row">
        <section class="card" aria-label="Logbook">${logbookHtml()}</section>
        <section class="card">${weekHtml()}</section>
        <section class="card">${deadlinesHtml()}</section>
      </div>
    </div>`;
  },
  mount(root) {
    const duel = root.querySelector('#home-duel'), stats = root.querySelector('#home-stats'), tb = root.querySelector('#home-today-b');
    adoptMode(root);
    slideSegs(root);   // first, before anything measures the page
    lastToday = Date.now();
    if (duel) { signSlots(duel); if (!ui.entering) moveArcs(duel); else duel.querySelectorAll('[data-arc]').forEach(el => { el.dataset.moved = 1; }); }
    if (tb) signSlots(tb);
    if (stats) stats.dataset.html = monthBlockHtml();
    rollIn(root, { fromZero: !!ui.entering });
    if (ui.dgFocus != null) { const el = root.querySelector(`.dg[data-i="${ui.dgFocus}"]`); ui.dgFocus = null; if (el) el.focus(); }
    const tasks = root.querySelector('.tasks');
    if (tasks) makeSortable(tasks, {
      item: '.task', container: '.tasks',
      onDrop({ el, index }) { E.moveCard(el.dataset.id, 'today', index); }
    });
    const f = root.querySelector('[data-quickadd]');
    if (f) f.addEventListener('submit', e => {
      e.preventDefault();
      const text = f.elements.text.value.trim();
      if (!text) return;
      S().cards.today.push(touch({ id: uid(), text, tagId: null, subs: [] }));
      f.elements.text.value = '';
      save();
    });
  },
  tick(root) {
    // while Home is still opening the window is left alone so its build-in can finish
    const duel = root.querySelector('#home-duel');
    if (duel && !root.classList.contains('entering')) { grabArcs(duel); patchSlots(duel, duelHtml()); moveArcs(duel);
      const tb = root.querySelector('#home-today-b');
      if (tb && Date.now() - lastToday >= 15000) { lastToday = Date.now(); patchSlots(tb, todayBodyHtml()); }   // rolling shows the change; an unchanged radar is not redrawn
      rollIn(root); }
    const stats = root.querySelector('#home-stats'), mh = monthBlockHtml();
    if (stats && stats.dataset.html !== mh && !root.classList.contains('entering')) { stats.dataset.html = stats.innerHTML = mh; }
    const combo = root.querySelector('#home-combo');
    if (combo) { combo.innerHTML = comboHtml(); combo.classList.toggle('up', E.dayScore(today()).combo.mult > 1); }
    const run = root.querySelector('#home-run'), a = E.runningActivity();
    if (run && a) run.textContent = fmtTimer(Date.now() - a.lastStart);
  }
};

/* Custom and Ladder on Home ask for their minutes, with the limits Settings uses; the values are written to the
   live state when you save, so a sync landing while the dialog is open is not lost. */
const numField = (label, name, v, min, max) => `<div class="field"><label for="ft-${name}">${label}</label><input class="input" id="ft-${name}" type="number" name="${name}" value="${v}" min="${min}" max="${max}" step="1" inputmode="numeric"></div>`;
function customTimer() {
  const f = S().settings.focus;
  openModal({
    title: 'Custom timer', submit: 'Save',
    body: `<div class="form-row">${numField('Focus minutes', 'focus', f.focus, 5, 120)}${numField('Break minutes', 'brk', f.brk, 1, 60)}</div>
      <div class="form-row">${numField('Longer break minutes', 'longBrk', f.longBrk, 0, 60)}${numField('Longer break every (blocks)', 'every', f.every, 0, 12)}</div>`,
    onSubmit: d => {
      const v = { focus: wholeIn(d.focus, 5, 120), brk: wholeIn(d.brk, 1, 60), longBrk: wholeIn(d.longBrk, 0, 60), every: wholeIn(d.every, 0, 12) };
      if (Object.values(v).some(x => !isFinite(x))) { toast('Fill in every field', 'Each one takes a whole number of minutes, or blocks for the last one.', { kind: 'bad', ms: 5000 }); return false; }
      const fs = S().settings.focus;
      S().settings.focus = { ...applyPreset({ ...fs, ...v }, 'custom'), ladder: { ...fs.ladder, on: false } };
      save();
    }
  });
}
function ladderTimer() {
  const l = S().settings.focus.ladder;
  openModal({
    title: 'Ladder', submit: 'Save',
    body: `<div class="field"><label for="ft-steps">Steps in minutes</label><input class="input" id="ft-steps" name="steps" value="${esc(l.steps.join(', '))}" placeholder="50, 40, 30, 20, 10" maxlength="60" autocomplete="off"></div>
      <div class="form-row">${numField('Break minutes', 'brk', l.brk, 1, 60)}${numField('Long break minutes', 'longBrk', l.longBrk, 0, 60)}</div>`,
    onSubmit: d => {
      const steps = parseSteps(d.steps), brk = wholeIn(d.brk, 1, 60), longBrk = wholeIn(d.longBrk, 0, 60);
      if (!steps.length || !isFinite(brk) || !isFinite(longBrk)) { toast('Check the ladder', 'Type the minutes for each step separated by commas, like 50, 40, 30, and fill in both breaks.', { kind: 'bad', ms: 6000 }); return false; }
      const fs = S().settings.focus;
      S().settings.focus = { ...fs, ladder: { ...fs.ladder, on: true, steps, brk, longBrk } };
      save();
    }
  });
}

registerActions({
  'foc.pick': d => {
    if (d.v === 'custom') return customTimer();
    if (d.v === 'ladder') return ladderTimer();
    const fs = S().settings.focus;
    S().settings.focus = { ...applyPreset(fs, d.v), ladder: { ...fs.ladder, on: false } };
    save();
  },
  // start a campaign from Home, or end the one running (the same steps as Settings > Game)
  'home.campaign': () => {
    const c = S().game.campaign;
    if (c.on) { runAction('campaign.conclude'); return; }
    openModal({
      title: 'Start a campaign', submit: 'Start campaign',
      body: `<div class="field"><label>Name</label><input class="input" name="name" value="${esc(c.name || 'War Mode')}" maxlength="30" required autofocus></div>
        <div class="form-row"><div class="field"><label>Start</label><input class="input" type="date" name="start" value="${today()}" max="${today()}" required></div>
          <div class="field"><label>Length (days)</label><input class="input" type="number" name="len" value="${c.len || 60}" min="1" max="730" required></div></div>`,
      onSubmit: d => {
        const name = d.name.trim(); if (!name) return false;
        E.startCampaign({ name, start: d.start && d.start <= today() ? d.start : today(), len: Math.max(1, Math.min(730, parseInt(d.len) || 60)) });
        toast(`${name} has begun`, 'The red theme is on until it ends.', { ms: 6000 });
      }
    });
  },
  // Picking a task patches the rows and the Lock in line in place (no redraw), so the ring fades and the text swaps instead of restarting.
  'home.select': (d, e) => {
    if (e && e.target.closest('button')) return;
    ui.selCard = d.id; fx.sound('lift');
    const card = (S().cards.today || []).find(c => c.id === d.id), host = document.getElementById('home-lock'), line = host && host.querySelector('.lock-row:not(.running) .lockin-s');
    if (!card || !host) { refresh(); return; }
    host.querySelectorAll('.task').forEach(t => { const on = t.dataset.id === d.id; t.classList.toggle('sel', on); t.setAttribute('aria-pressed', on); });
    if (!line) return;   // a timer is running: the key says so, and the choice only waits
    const old = line.querySelector('.ls:not(.out)'), html = selLine(card);
    if (old && old.innerHTML === html) return;
    line.querySelectorAll('.out').forEach(x => x.remove());
    if (old && fx.motion() !== 'off') { old.classList.add('out'); setTimeout(() => old.remove(), 130); } else if (old) old.remove();
    line.insertAdjacentHTML('beforeend', `<span class="ls">${html}</span>`);
  },
  // Phone fold: flip the class and the stored flag in place, so nothing re-renders and the tick never touches it.
  'home.fold': (d, e, el) => {
    const sec = el.closest('section'), open = !sec.classList.contains('fold-open');
    sec.classList.toggle('fold-open', open);
    el.setAttribute('aria-expanded', open);
    el.setAttribute('aria-label', foldAria(d.k, open));
    try { localStorage.setItem(foldKey(d.k), open ? '1' : '0'); } catch {}
  },
  'home.goal': (d, e, el) => E.setDayGoal(today(), +d.i, { t: el.value.trim() }),
  // Open one more line and put the cursor in it. If a line is already empty, use that one.
  'home.goalAdd': d => {
    const empty = [...document.querySelectorAll('.dgs .dg')].find(el => !el.value.trim());
    if (empty) { empty.focus(); return; }
    const t = today(), day = S().days[t] || (S().days[t] = {});
    day.goalRows = +d.n + 1; ui.dgFocus = +d.n; save();
  },
  // Remove a goal, or an empty line you do not want.
  'home.goalDel': d => {
    const t = today(), day = S().days[t] || (S().days[t] = {}), i = +d.i;
    day.goalRows = Math.max(1, +d.n - 1);
    E.removeDayGoal(t, i);
  },
  'home.rate': () => { ui.sessView = 'list'; location.hash = '#/track'; },
  'habit.toggle': (d, e, el) => {
    const gain = E.toggleHabit(d.id, d.date || today());
    if (!d.date) ui.flipHold = 280;                        // let the tick finish drawing before the row slides to its new section
    if (gain > 0 && el) fx.float(el, `+${gain} XP`);
    if (gain > 0 && (!d.date || d.date === today())) {
      const sw = E.sweepStatus();
      if (sw.done && E.habitsDue(today()).length > 1) toast('Every habit done', `That's a ${sw.chain}-day sweep. You earned an extra ${sw.bonus} XP.`, { kind: 'good', ms: 5000, sound: 'win' });
    }
    void el;
  },
  'home.shadowInfo': () => {
    const t = today(), i = E.shadowInfo(t), n = esc(L().shadow), sc = E.dayScore(t);
    const parts = [['Habits', sc.habits], ['Focus', sc.focus], ['Tasks', sc.tasks], ['Efficiency', sc.eff], ['Clean sweep', sc.sweep], ['Logbook', sc.log], ['Main goals', sc.goals]].filter(p => p[1] > 0);
    openModal({
      title: "Today's numbers", cancel: 'Close',
      body: `<div><div class="label" style="margin-bottom:6px">Your ${sc.total} XP so far</div>
        <div class="row wrap">${parts.map(([k, v]) => `<span class="pill">${k} ${v}</span>`).join('') || '<span class="muted">Nothing yet.</span>'}${sc.penalty ? `<span class="pill bad">Social media -${sc.penalty}</span>` : ''}</div></div>
        <div><div class="label" style="margin-bottom:6px">How ${n} gets his target</div>
        <p class="muted">Every morning ${n} sets a target a little above how you have been doing lately.</p></div>
        <div class="telemetry">
          ${i.calibrating ? `<div><span>Still learning your pace</span><b>${i.need} more day${i.need === 1 ? '' : 's'}</b><i>Until then he aims for 60% of a full day.</i></div>`
            : `<div><span>Your 7-day average</span><b>${i.avg7} XP</b><i>Counts for 60%</i></div>
               <div><span>Your last scored day</span><b>${i.last} XP</b><i>Counts for 40%</i></div>
               <div><span>His edge</span><b>+${i.edge}%</b><i>You can change this in Settings.</i></div>
               <div><span>Your best in 30 days</span><b>${i.best} XP</b><i>He never asks for more than this.</i></div>`}
          <div><span>His target today</span><b class="tone-accent">${i.xp} XP</b></div>
        </div>`
    });
  },
});
