/* ══════════════════════════════════════════════════════════════════════
   POMODORO SESSION SCREEN: the focus block and the break, drawn into the
   #focus overlay. It only reads the session (pomocalc.js) and the timers;
   every press goes through pomo.js, which finds things by id.
   ══════════════════════════════════════════════════════════════════════ */
import { S, save } from './store.js';
import * as E from './engine.js';
import * as Pomo from './pomo.js';
import { phaseClock, breakFor, nextFocusMs, nextStep, focusDone, overrunAt, ringSegments, findAddable, browseAddable, cycleMap } from './pomocalc.js';
import { ladderRing, donut } from './charts.js';
import { registerActions, runAction, openModal } from './ui.js';
import { icon } from './icons.js';
import { esc, today, fmtTimer, fmtDur, fmtMins, fmtClock, safeColor } from './util.js';
import * as fx from './fx.js';
import { bailCheck } from './flows.js';   // flows imports this module too; used only inside a press, so the cycle is safe

const MIN = 60000;
const cur = () => S().game.pomo;
const isLadder = p => p.plan.kind === 'ladder';
/** The number a block goes by: its ladder step, else how many blocks the session has had. */
const blockNo = (p, i) => (isLadder(p) ? p.phases[i].step + 1 : p.phases.slice(0, i + 1).filter(x => x.k === 'f').length);
const nextNo = p => (isLadder(p) ? nextStep(p) + 1 : focusDone(p) + 1);
const blkVar = n => `var(--blk-${(n - 1) % 5 + 1})`;
const countdown = ms => fmtTimer(Math.ceil(ms / 1000) * 1000);   // 25:00 at the start, not 24:59
/** The break the open block would earn now: at least the planned one, more once you keep going. */
const brkMin = (p, c, ph, now) => Math.round(breakFor(p, c.index, Math.max(ph.planMs, now - ph.start)).ms / MIN);

/** Stop follows Lock in's lock: ms until it unlocks, counted from the session's start. */
const lockLeft = (p, now) => E.lockLeftMs(p.startedAt, now);
/** The open-mode focus view's wording. */
export const lockText = ms => { const s = Math.ceil(ms / 1000); return `You can stop in ${s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : s + 's'}`; };
/** The Hide button: shown but not clickable until the minimum time has passed. */
export const hideBtn = (what, left) => `<button type="button" class="icon-btn sm" data-act="focus.hide" id="ss-hide" aria-label="Hide the ${what === 'session' ? 'session screen' : 'timer window'}" ${left > 0 ? `disabled aria-disabled="true" title="${lockText(left)}"` : `title="Hide this. Your ${what} keeps running."`}>${icon('down')}</button>`;
const stopBtn = (p, now, label) => (lockLeft(p, now) > 0
  ? `<p class="ss-hint" id="ss-lock">${lockText(lockLeft(p, now))}</p><button type="button" class="btn ss-stop" data-act="pomo.stop" disabled aria-disabled="true" title="${lockText(lockLeft(p, now))}">${label}</button>`
  : `<button type="button" class="btn ss-stop" data-act="pomo.stop">${label}</button>`);

let asking = null;               // `${session}:${phase}` while Stop session asks for the block's rating
let sig = '', lastSec = -1;

/* ── pieces ── */
function entryInfo(e) {
  if (e.kind === 'c') {
    const f = E.findCard(e.id), tag = f && S().tags.find(t => t.id === f.card.tagId);
    return { card: f ? f.card : null, ms: E.cardMs(e.id), meta: tag ? tag.name : '', color: tag ? safeColor(tag.color) : '' };
  }
  const f = E.findGoalTask(e.id);
  return { card: null, ms: E.taskMs(e.id), meta: f ? f.g.name : '', color: f ? safeColor(f.g.color, '') : '' };
}
const open = list => list.map((e, i) => ({ ...e, i })).filter(e => !e.done && !e.missing);

const rateRow = (p, i, rate, q, act = 'pomo.rate') => `<div class="ss-rate">
    <span>${q}</span>
    <div class="ss-nums" role="group" aria-label="${esc(q)}">${[1, 2, 3, 4, 5].map(n =>
      `<button type="button" class="${rate === n ? 'on' : ''}" data-act="${act}" data-pomo="${esc(p.id)}" data-ph="${i}" data-v="${n}" aria-pressed="${rate === n}">${n}</button>`).join('')}</div>
  </div>`;

/** The pencil on a listed task: a board task opens Edit task, a milestone Edit milestone; a goal task has no window. */
function editBtn(e) {
  if (e.kind === 'c') return `<button type="button" class="icon-btn sm" data-act="pomo.edit" data-id="${esc(e.id)}" title="Edit this task" aria-label="Edit ${esc(e.text)}">${icon('edit')}</button>`;
  const f = E.findGoalTask(e.id);
  return f && f.t === f.m ? `<button type="button" class="icon-btn sm" data-act="goal.msEdit" data-goal="${esc(f.g.id)}" data-ms="${esc(f.m.id)}" title="Edit this milestone" aria-label="Edit ${esc(e.text)}">${icon('edit')}</button>` : '';
}
function rowHtml(e, title) {
  const x = entryInfo(e);
  return `<div class="ss-row${x.color ? ' tint' : ''}" style="${x.color ? `--c:${x.color}` : ''}">
      <button type="button" class="check sq" data-act="pomo.done" data-id="${esc(e.id)}" title="Mark as done" aria-label="Mark ${esc(e.text)} as done">${icon('check')}</button>
      <button type="button" class="ss-pick" data-act="pomo.select" data-id="${esc(e.id)}" title="${title}"><span class="ss-pk-t">${x.meta ? `<span class="tint-tag ss-pk-tag">${esc(x.meta)}</span>` : ''}<span class="ell">${esc(e.text)}</span></span></button>
      ${editBtn(e)}
      <button type="button" class="icon-btn sm ss-x" data-act="pomo.remove" data-id="${esc(e.id)}" title="Take it off this session" aria-label="Take ${esc(e.text)} off this session">${icon('x')}</button>
    </div>`;
}
const listHtml = (label, rows, title) => (rows.length ? `<div class="eyebrow ss-lab">${label}</div><div class="ss-list">${rows.map(e => rowHtml(e, title)).join('')}</div>` : '');
const addHtml = `<form class="ss-add" data-pomo-add>
    <input class="input" name="text" placeholder="Add a task" maxlength="200" autocomplete="off" aria-label="Add a task to this session" role="combobox" aria-expanded="false" aria-controls="ss-res" aria-autocomplete="list">
    <button type="button" class="icon-btn sm" data-act="pomo.add" aria-label="Add the task">${icon('plus')}</button>
    <button type="button" class="btn sm ss-browse" data-act="pomo.browse" aria-haspopup="dialog">Browse</button>
  </form><div class="ss-res" id="ss-res" role="listbox" aria-label="Tasks you can add" hidden></div>`;

/* ── the Add a task field's list: what you already have, then a new task ── */
let opts = [], hi = -1, shut = false;   // options as drawn, the highlighted one, closed with Escape
function drawResults(form) {
  const input = form.elements.text, box = form.nextElementSibling, q = input.value.trim(), p = cur();
  const r = p && !shut ? findAddable(S(), p, q) : { tasks: [], goals: [] };
  opts = [...r.tasks.map(x => ({ c: x.id, text: x.text, meta: (S().columns.find(k => k.id === x.col) || {}).name || '' })),
    ...r.goals.map(x => ({ t: x.id, text: x.name, meta: x.goal }))];
  if (q && p && !shut) opts.push({ text: q, add: true });
  hi = -1;
  const row = (o, i) => `<div class="ss-opt ${o.add ? 'new' : ''}" role="option" id="ss-opt-${i}" aria-selected="false" data-act="pomo.pick" data-i="${i}"><span class="ell">${o.add ? `Add “${esc(o.text)}” as a new task` : esc(o.text)}</span>${o.meta ? `<span class="ss-meta">${esc(o.meta)}</span>` : ''}</div>`;
  const grp = (name, from, to) => (to > from ? `<div role="group" aria-label="${name}"><div class="ss-gl">${name}</div>${opts.slice(from, to).map((o, k) => row(o, from + k)).join('')}</div>` : '');
  const a = r.tasks.length, b = a + r.goals.length;
  box.innerHTML = grp('Tasks', 0, a) + grp('Goals', a, b) + (opts.length > b ? row(opts[b], b) : '');
  box.hidden = !opts.length;
  input.setAttribute('aria-expanded', String(!!opts.length));
  input.removeAttribute('aria-activedescendant');
}
function moveHi(form, d) {
  if (!opts.length) return;
  hi = (hi + d + opts.length + (hi < 0 && d < 0 ? 1 : 0)) % opts.length;
  const box = form.nextElementSibling;
  box.querySelectorAll('[role=option]').forEach((o, i) => o.setAttribute('aria-selected', String(i === hi)));
  const o = box.querySelector(`#ss-opt-${hi}`);
  form.elements.text.setAttribute('aria-activedescendant', o.id);
  o.scrollIntoView({ block: 'nearest' });
}
function pick(form, i) {
  const o = opts[i];
  if (!o || !cur()) return;
  if (o.add) { addFrom(form); return; }
  form.elements.text.value = '';
  Pomo.addEntry(o.c ? { c: o.c } : { t: o.t });
  shut = false;
  redraw();
}
function wireAdd(form) {
  const input = form.elements.text, box = form.nextElementSibling;
  form.addEventListener('submit', e => { e.preventDefault(); if (hi >= 0) pick(form, hi); else addFrom(form); });
  input.addEventListener('input', () => { shut = false; drawResults(form); });
  input.addEventListener('focus', () => { shut = false; drawResults(form); });
  input.addEventListener('blur', () => { if (!input.isConnected) return; shut = true; drawResults(form); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (shut) { shut = false; drawResults(form); } moveHi(form, e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); shut = true; drawResults(form); }
  });
  box.addEventListener('mousedown', e => e.preventDefault());   // a tap picks without taking focus off the field
}

/* ── Browse: every open task, grouped, ticked several at a time. It lives in #modal-root, outside the
   overlay that redraws, and holds only ids: what it adds is looked up when Add is pressed. ── */
let pk = null;   // { ticked: Set of 'c:id' / 't:id', open: Set of group keys, q }
function pickRow(key, text, listed, { color = '', meta = '', cls = '' } = {}) {
  const on = listed || pk.ticked.has(key);
  return `<label class="pk-row ${color ? 'tint' : ''} ${cls}"${color ? ` style="--c:${safeColor(color)}"` : ''}><input type="checkbox" data-key="${esc(key)}" ${on ? 'checked' : ''} ${listed ? 'disabled' : ''}><span class="ell">${esc(text)}</span>${
    listed ? '<span class="ss-meta">In session</span>' : meta ? `<span class="ss-meta">${meta}</span>` : ''}</label>`;
}
function pickGroup(key, head, body, count = '', color = '') {
  const f = !!pk.q.trim(), o = f || pk.open.has(key);
  return `<button type="button" class="pk-grp${color ? ' tint' : ''}" style="${color ? `--c:${color}` : ''}" data-pk-open="${esc(key)}" aria-expanded="${o}" ${f ? 'disabled' : ''}>${icon('down')}${head}${count !== '' ? `<span class="pk-n">${count}</span>` : ''}</button>
    <div class="pk-in" ${o ? '' : 'hidden'}>${body}</div>`;
}
function pickerHtml() {
  const p = cur();
  if (!p) return '';
  const r = browseAddable(S(), p, pk.q);
  const cols = r.cols.map(k => pickGroup('col:' + k.id, `<span>${esc(k.name)}</span>`,
    k.items.map(x => pickRow('c:' + x.c, x.text, x.listed, { color: x.color, meta: x.est ? fmtMins(x.est) : '' })).join(''), k.items.length));
  const goals = r.goals.map(g => pickGroup('goal:' + g.id, `<span>${esc(g.name)}</span>`,
    g.ms.map(m => (m.tasks.length
      ? `<div class="pk-ms">${pickRow('t:' + m.t, m.name, m.listed, { cls: 'mile' })}${pickGroup('ms:' + m.t, `<span class="sr">Tasks under ${esc(m.name)}</span>`,
        m.tasks.map(x => pickRow('t:' + x.t, x.name, x.listed, { cls: 'sub' })).join(''), m.tasks.length)}</div>`
      : pickRow('t:' + m.t, m.name, m.listed, { cls: 'mile' }))).join(''), '', safeColor(g.color, '')));
  return cols.join('') + goals.join('') || `<p class="ss-hint">${pk.q.trim() ? 'Nothing matches that.' : 'You have no open tasks to add.'}</p>`;
}
function drawPicker(el) {
  const list = el.querySelector('.pk-list'), go = el.querySelector('.modal-f [type=submit]'), n = pk.ticked.size;
  list.innerHTML = pickerHtml();
  go.textContent = n ? `Add ${n} to session` : 'Add to session';
  go.disabled = !n;
}
function openPicker(focus) {   // focus: { goal, ms } opens that milestone's group and scrolls to it
  if (!cur()) return;
  pk = { ticked: new Set(), open: new Set(['col:today']), q: '' };
  if (focus) { pk.open.add('goal:' + focus.goal); pk.open.add('ms:' + focus.ms); }
  openModal({
    title: 'Add to this session', submit: 'Add to session',
    body: '<input class="input" name="q" placeholder="Filter" maxlength="80" autocomplete="off" aria-label="Filter your tasks"><div class="pk-list"></div>',
    onMount: el => {
      el.classList.add('lvm', 'pk');   // the Home black neon window
      drawPicker(el);
      if (focus) el.querySelector(`[data-pk-open="${CSS.escape('ms:' + focus.ms)}"]`)?.scrollIntoView({ block: 'center' });
      el.addEventListener('input', e => { if (e.target.name === 'q') { pk.q = e.target.value; drawPicker(el); } });
      el.querySelector('[name=q]').addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });   // Enter filters, it does not add
      el.addEventListener('change', e => {
        const k = e.target.dataset.key;
        if (!k) return;
        if (e.target.checked) pk.ticked.add(k); else pk.ticked.delete(k);
        drawPicker(el);
        el.querySelector(`[data-key="${CSS.escape(k)}"]`)?.focus();
      });
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-pk-open]');
        if (!b) return;
        const k = b.dataset.pkOpen;
        if (pk.open.has(k)) pk.open.delete(k); else pk.open.add(k);
        drawPicker(el);
        el.querySelector(`[data-pk-open="${CSS.escape(k)}"]`)?.focus();
      });
    },
    onSubmit: () => {
      if (!pk.ticked.size) return false;
      // the session may have ended while the picker was open: addEntry then returns -1
      for (const k of pk.ticked) if (Pomo.addEntry(k[0] === 'c' ? { c: k.slice(2) } : { t: k.slice(2) }) < 0) break;
      redraw();
    },
    onClose: () => {
      pk = null;
      // Add redraws the session, so the Browse button the dialog would hand focus back to is gone
      setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a.closest('#modal-root')) document.querySelector('#focus [data-act="pomo.browse"]')?.focus(); });
    }
  });
}

/** The task XP multiplier if you finish now, as Lock in shows it: above 1 while you beat the estimate. */
const multTone = m => 'focus-mult ' + (m > 1 ? 'tone-good' : m < 1 ? 'tone-bad' : 'tone-mute');
const multHtml = card => { const m = E.paceMult(card); return `<span class="${multTone(m)}" id="ss-mult" title="Task XP multiplier if you finish now">${E.fmtMult(m)}</span>`; };
function nowHtml(e, n) {
  if (!e) return `<div class="ss-now" style="--c:${blkVar(n)}"><div class="grow"><h4>No task picked. Just work.</h4></div></div>`;
  const x = entryInfo(e), est = x.card && x.card.est, subs = (x.card && x.card.subs) || [], openSubs = subs.filter(s => !s.done);
  // a milestone shows the tasks under it; ticking the last one finishes the milestone (pomo.done), so the session moves on
  const f = !x.card && E.findGoalTask(e.id), ms = f && f.t === f.m ? f.m.tasks || [] : [];
  const open = ms.filter(t => !t.done);   // the card shows three open steps; the rest are one click away in Browse
  return `<div class="ss-now tint" style="--c:${x.color || '#8E97AA'}">
      <div class="grow">
        ${x.meta ? `<span class="tint-tag">${esc(x.meta)}</span>` : ''}
        <h4>${esc(e.text)}</h4>
        <div class="ss-meta"><span id="ss-spent">${fmtDur(x.ms)}</span></div>
        ${est ? `<div class="focus-pace ss-pace"><span title="Estimated time">${icon('clock')} ${fmtMins(est)}</span>${multHtml(x.card)}</div>` : ''}
        ${openSubs.length ? `<div class="ss-steps">${openSubs.slice(0, 3).map(s => `<button type="button" class="focus-sub" data-act="card.subToggle" data-id="${esc(x.card.id)}" data-sub="${esc(s.id)}"><span class="check sq">${icon('check')}</span><span>${esc(s.t)}</span></button>`).join('')}${openSubs.length > 3 ? `<button type="button" class="focus-sub ss-more" data-act="pomo.edit" data-id="${esc(x.card.id)}"><span>${openSubs.length - 3} more steps</span>${icon('right')}</button>` : ''}</div>` : ''}
        ${open.length ? `<div class="ss-steps">${open.slice(0, 3).map(t => `<button type="button" class="focus-sub" data-act="${open.length === 1 ? 'pomo.done' : 'goal.taskToggle'}" data-goal="${esc(f.g.id)}" data-ms="${esc(f.m.id)}" data-task="${esc(t.id)}" aria-pressed="false"><span class="check sq">${icon('check')}</span><span>${esc(t.name)}</span></button>`).join('')}${open.length > 3 ? `<button type="button" class="focus-sub ss-more" data-act="pomo.browse" data-goal="${esc(f.g.id)}" data-ms="${esc(f.m.id)}"><span>${open.length - 3} more in Browse</span>${icon('right')}</button>` : ''}</div>` : ''}
      </div>
      <button type="button" class="check ss-tick" data-act="pomo.done" title="Mark as done" aria-label="Mark ${esc(e.text)} as done">${icon('check')}</button>
    </div>`;
}

/* ── the session map, on wide screens only: this cycle's blocks and breaks, drawn like the Finance ring ── */
const focusSoFar = (p, now) => p.phases.reduce((a, ph) => a + (ph.k === 'f' ? (ph.end ?? now) - ph.start : 0), 0);
function mapHtml(p, now) {
  const r = cycleMap(p, now);
  let b = 0;
  const parts = r.parts.map((x, i) => ({
    id: String(i), value: x.m, dim: x.state === 'ahead' || x.state === 'skip',
    color: x.k === 'f' ? `var(--blk-${x.ci + 1})` : 'var(--brk)',
    label: `${x.k === 'f' ? `Block ${++b}, work` : x.long ? 'Long break' : 'Break'}, ${x.m} minute${x.m === 1 ? '' : 's'}${x.state === 'now' ? ', now' : x.state === 'done' ? ', done' : x.state === 'skip' ? ', skipped' : ''}`
  }));
  const on = r.parts.findIndex(x => x.state === 'now');
  return `<div class="ss-mapc"><div class="eyebrow ss-lab">This cycle</div>
    <div class="pie-wrap ss-mapring">${donut(parts, { on: on >= 0 ? [String(on)] : [], wide: true, act: 'pomo.seg', label: `This cycle: block ${r.at} of ${r.of}` })}
      <div class="pie-mid"><div class="pie-txt"><b>${r.at} of ${r.of}</b><span>${r.long ? `Long break after ${r.of}` : 'Blocks this round'}</span></div>
        <div class="pie-pick" hidden><span class="pk-k"></span><b class="pk-d"></b></div></div></div></div>
    <dl class="ss-stats">
      <div><dt>Focus so far</dt><dd id="ss-fsofar">${fmtDur(focusSoFar(p, now))}</dd></div>
      <div><dt>Tasks done</dt><dd>${Pomo.entries(p).filter(e => e.done).length}</dd></div>
    </dl>`;
}

/* ── the cycle ring: each segment is a button; pressing it (or hovering, with a mouse) shows its kind and length in the
      centre, and lights it. A press holds for 4 seconds, or until it is pressed again or you press elsewhere. ── */
let pinned = null, hover = null, pinTimer = 0;   // segment indexes; the ring is redrawn with the screen, so these outlive it
function paintRing(el) {
  const p = cur(), i = hover ?? pinned, ring = el.querySelector('.ss-mapring');
  if (!ring) return;
  const part = p && i != null ? cycleMap(p, Date.now()).parts[i] : null, pk = ring.querySelector('.pie-pick');
  ring.querySelectorAll('.seg').forEach(s => { const on = part && +s.dataset.cat === i; s.classList.toggle('pick', !!on); s.setAttribute('aria-pressed', String(!!on)); });
  ring.querySelector('.pie-txt').hidden = !!part;
  pk.hidden = !part;
  if (part) { pk.querySelector('.pk-k').textContent = part.k === 'f' ? 'Work' : part.long ? 'Long break' : 'Break'; pk.querySelector('.pk-d').textContent = fmtMins(part.m); }
}
function setPin(i) {
  clearTimeout(pinTimer);
  pinned = i;
  if (i != null) pinTimer = setTimeout(() => { pinned = null; paintRing(focusEl()); }, 4000);
  paintRing(focusEl());
}
function wireRing(el) {
  if (el._ssRing) return;
  el._ssRing = true;
  const seg = e => e.target.closest && e.target.closest('.ss-mapring .seg');
  el.addEventListener('pointerover', e => { const s = seg(e); if (s && e.pointerType === 'mouse') { hover = +s.dataset.cat; paintRing(el); } });
  el.addEventListener('pointerout', e => { if (seg(e) && hover != null) { hover = null; paintRing(el); } });
  el.addEventListener('keydown', e => { const s = (e.key === 'Enter' || e.key === ' ') && seg(e); if (s) { e.preventDefault(); runAction('pomo.seg', { cat: s.dataset.cat }); } });
  el.addEventListener('click', e => { if (pinned != null && !seg(e)) setPin(null); });
}

/* ── the two screens ── */
function focusScreen(p, c, ph, now) {
  const n = blockNo(p, c.index), list = Pomo.entries(p), sel = Pomo.selected(p);
  const lastStep = isLadder(p) && ph.step === p.plan.steps.length - 1, brk = brkMin(p, c, ph, now);
  const ended = c.leftMs === 0 && ph.choice == null;
  const status = `<p class="ss-cap"><i class="ss-sw" style="background:${blkVar(n)}"></i><b>Block ${n}${isLadder(p) ? ` of ${p.plan.steps.length}` : ''}</b> · ${brk} min break next</p>`;
  const under = ended
    ? `<div class="ss-panel">
        <p class="ss-say">${lastStep ? 'Your ladder is done.' : 'Your block is done.'}</p>
        ${rateRow(p, c.index, ph.rate, 'How focused were you?')}
        <div class="ss-acts">${lastStep
          ? `<button type="button" class="btn ss-go" style="--c:var(--brk)" data-act="pomo.ladder" data-v="long">Take a ${brk} minute break, then start again</button>
             <button type="button" class="btn ss-go" style="--c:var(--blk-1)" data-act="pomo.ladder" data-v="now">Start again now</button>
             <button type="button" class="btn ghost" data-act="pomo.ladder" data-v="stop">Stop</button>`
          : `<button type="button" class="btn" data-act="pomo.keep">Keep going</button>
             <button type="button" class="btn ss-go" style="--c:var(--brk)" data-act="pomo.break">Take a ${brk} minute break</button>`}</div>
      </div>`
    : `${status}<div class="ss-under">${now - ph.start >= E.lockMs() ? '<button type="button" class="ss-link" data-act="pomo.breakNow">Take a break now</button>' : ''}</div>`;
  const stop = asking === `${p.id}:${c.index}`
    ? `<div class="ss-panel ss-ask">
        ${rateRow(p, c.index, null, 'How focused were you in this block?', 'pomo.stop')}
        <div class="ss-acts"><button type="button" class="btn" data-act="pomo.stay">Keep working</button>
          <button type="button" class="btn ghost" data-act="pomo.stop" data-v="0">Stop without rating</button></div>
      </div>`
    : stopBtn(p, now, 'Stop session');
  const a = E.runningActivity(), e = sel >= 0 ? list[sel] : null, x = e && entryInfo(e);
  const eye = `<b>${esc(a ? E.label(a) : 'Focus')}</b>${x && x.meta && (!a || x.meta !== a.name) ? ' · ' + esc(x.meta) : ''}`;
  return { eye, color: blkVar(n), under, now: nowHtml(e, n), queue: listHtml('Up next', open(list).filter(y => y.i !== sel), 'Switch to this task'), stop };
}

function breakScreen(p, c, ph, now) {
  const nn = nextNo(p), list = Pomo.entries(p), rest = open(list), nx = rest[0], prev = p.phases[c.index - 1];
  const k = isLadder(p) ? prev.step + 1 : p.phases.slice(0, c.index + 1).filter(x => x.k === 'b').length;
  // a ladder with no long break gives the normal one after its last step: not one of the breaks between steps
  const what = ph.long ? 'Long break' : isLadder(p) && k >= p.plan.steps.length ? 'Break' : `Break ${k}${isLadder(p) ? ` of ${p.plan.steps.length - 1}` : ''}`;
  const back = ph.over ? 'Your break ran over, so your combo has reset.'
    : `${c.leftMs ? '' : 'Your break is over. '}Back by <b>${fmtClock(overrunAt(p, S().settings.focus.grace), S().settings.clock24 !== false)}</b> to keep your combo.`;
  // a block that ended early (Break now) was never offered the rating: offer it once here
  const rate = prev && prev.k === 'f' && prev.rate == null && prev.end < prev.start + prev.planMs
    ? rateRow(p, c.index - 1, null, `How focused were you in block ${blockNo(p, c.index - 1)}?`) : '';
  const x = nx && entryInfo(nx);
  return {
    eye: `<b class="g">Break</b> · ${ph.over ? 'ran over' : 'earned'}`,
    color: ph.over ? 'var(--over)' : 'var(--brk)',
    under: `<p class="ss-cap"><i class="ss-sw" style="background:var(--brk)"></i><b>${what}</b> · block ${nn} is ${nextFocusMs(p) / MIN} min</p>
      <p class="ss-back ${ph.over ? 'bad' : ''}">${back}</p>${rate}`,
    now: `<div class="eyebrow ss-lab">Next up</div>
      <div class="ss-next" style="--c:${blkVar(nn)}">
        <div><h4>${nx ? esc(nx.text) : 'No task picked. Just work.'}</h4>${x && x.meta ? `<div class="ss-meta">${esc(x.meta)}</div>` : ''}</div>
        <button type="button" class="btn ss-go" data-act="pomo.next">Start block ${nn} now</button>
      </div>`,
    queue: listHtml('Then', rest.slice(1), 'Do this one next'),
    stop: stopBtn(p, now, 'End session')
  };
}

const timeText = c => (c.leftMs ? countdown(c.leftMs) : '+' + fmtTimer(c.overMs));
function ringLabel(p, c, ph) {
  const mins = Math.ceil((c.leftMs || c.overMs) / MIN), m = `${mins} minute${mins === 1 ? '' : 's'}`;
  const what = ph.k === 'f' ? `Block ${blockNo(p, c.index)}` : 'Break';
  return `${what}, ${m} ${c.leftMs ? 'left' : 'over'}`;
}

function signature(p, now) {
  const c = phaseClock(p, now), ph = p.phases[c.index] || {}, prev = p.phases[c.index - 1] || {};
  return JSON.stringify([S()._rev, p.id, p._m, c.index, ph.choice, ph.rate, ph.over, prev.rate, c.leftMs === 0,
    now - ph.start >= E.lockMs(), lockLeft(p, now) > 0, Pomo.selected(p), Pomo.entries(p), ph.k === 'f' ? brkMin(p, c, ph, now) : 0, asking]);
}

/** Draw the whole screen. Called on open, and by tickSession whenever the session changed shape. */
export function renderSession(el) {
  const p = cur(), now = Date.now(), c = p && phaseClock(p, now), ph = c && p.phases[c.index];
  if (!ph) return;
  wireSwipe(el); wireRing(el); syncWake();
  const field = el.querySelector('.ss-add input'), typed = field ? field.value : '', had = field && document.activeElement === field, shutNow = shut;
  // the focused control is found again after the redraw by all its data-* attributes (a step, a task, a rating)
  const fa = document.activeElement, keep = fa && fa !== field && el.contains(fa) && fa.dataset.act ? { ...fa.dataset } : null;
  const s = (ph.k === 'f' ? focusScreen : breakScreen)(p, c, ph, now);
  el.innerHTML = `<div class="ss ${ph.k === 'b' ? 'brk' : ''}">
      <div class="ss-head">
        <span class="eyebrow ss-eye wt">${s.eye}</span>
        ${hideBtn('session', lockLeft(p, now))}
      </div>
      <div class="ss-top"><div class="ss-ring" style="color:${s.color}">
        <div id="ss-svg"></div>
        <div class="ss-time ${ph.k === 'b' ? (ph.over ? 'bad' : 'brk') : ''}" id="ss-time"></div>
      </div>
      ${s.under}</div>
      <div class="ss-cur">${s.now}</div>
      <div class="ss-queue"><div class="ss-qlist">${s.queue}</div>${addHtml}</div>
      <div class="ss-foot">${s.stop}</div>
      <aside class="ss-map" aria-label="This cycle">${mapHtml(p, now)}</aside>
    </div>`;
  const form = el.querySelector('[data-pomo-add]');
  wireAdd(form);
  if (typed) form.elements.text.value = typed;
  if (had) { shut = shutNow; form.elements.text.focus(); shut = shutNow; drawResults(form); }
  else if (keep) {
    const sel = Object.entries(keep).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`).join('');
    [...el.querySelectorAll(sel)].find(x => Object.keys(x.dataset).length === Object.keys(keep).length)?.focus();
  }
  hover = null;
  paintRing(el);
  sig = signature(p, now); lastSec = -1;
  patch(el, p, now);
}

/** Every 250 ms while the overlay is open: the time and the ring move; anything else redraws the screen. */
export function tickSession(el) {
  const p = cur(), now = Date.now();
  if (!p) return;
  // the sound when a countdown runs out is pomoReminderTick's (notify.js), whether or not this screen is open
  if (signature(p, now) !== sig) renderSession(el);
  else patch(el, p, now);
}

function patch(el, p, now) {
  const c = phaseClock(p, now), ph = p.phases[c.index], s = Math.floor(now / 1000);
  if (!ph || s === lastSec) return;
  lastSec = s;
  const svg = el.querySelector('#ss-svg'), t = el.querySelector('#ss-time'), spent = el.querySelector('#ss-spent');
  if (svg) svg.innerHTML = ladderRing(ringSegments(p, now), { label: ringLabel(p, c, ph) });
  if (t) t.textContent = timeText(c);
  const lock = el.querySelector('#ss-lock');
  if (lock) { lock.textContent = lockText(lockLeft(p, now)); el.querySelectorAll('#ss-hide,.ss-stop').forEach(b => { b.title = lock.textContent; }); }
  const fsofar = el.querySelector('#ss-fsofar');
  if (fsofar) fsofar.textContent = fmtDur(focusSoFar(p, now));
  if (spent) {
    const sel = Pomo.selected(p), e = sel >= 0 && Pomo.entries(p)[sel], x = e && entryInfo(e), mult = el.querySelector('#ss-mult');
    if (x) spent.textContent = fmtDur(x.ms);
    if (mult && x && x.card) { const m = E.paceMult(x.card); mult.textContent = E.fmtMult(m); mult.className = multTone(m); }
  }
}

/* ── presses ── */
const focusEl = () => document.getElementById('focus');
const redraw = () => { if (cur()) renderSession(focusEl()); };
/** The list index of an entry, looked up when pressed: the state may have been replaced since it was drawn. */
const indexOf = id => { const p = cur(); return p ? p.list.findIndex(e => (e.c || e.t) === id) : -1; };
/** The open focus block's rating, passed to whatever closes it, so the session still running then is rated too. */
const blockRate = () => { const p = cur(), c = p && phaseClock(p, Date.now()), ph = c && p.phases[c.index]; return ph && ph.k === 'f' ? ph.rate : null; };

function addFrom(form) {
  const text = form.elements.text.value.trim();
  if (!text || !cur()) return;
  form.elements.text.value = '';
  shut = false;
  Pomo.addTask(text);
  redraw();
}

registerActions({
  'pomo.keep': () => { Pomo.endBlock('keep'); redraw(); },
  'pomo.break': () => { Pomo.endBlock('break', blockRate()); redraw(); },
  'pomo.breakNow': () => { Pomo.breakNow(blockRate()); redraw(); },
  'pomo.next': () => { Pomo.nextBlock(); fx.sound('start'); redraw(); },
  'pomo.ladder': d => {
    Pomo.afterLadder(d.v, blockRate());
    if (d.v === 'stop') { fx.sound('stop'); runAction('focus.hide'); } else { if (d.v === 'now') fx.sound('start'); redraw(); }
  },
  'pomo.done': d => {
    const p = cur(), i = d.id ? indexOf(d.id) : Pomo.selected(p);
    if (!p || i < 0) return;
    if (i === Pomo.selected(p)) { Pomo.completeSelected(); fx.sound('done'); }
    else if (p.list[i].c) runAction('card.complete', { id: p.list[i].c });
    else if (E.completeGoalTask(p.list[i].t)) save();
    redraw();
  },
  'pomo.select': d => {
    const i = indexOf(d.id);
    if (i < 0) return;
    const fly = swapStart(d.id);
    Pomo.selectEntry(i);
    redraw();
    if (fly) swapPlay(fly);
  },
  'pomo.remove': d => { const i = indexOf(d.id); if (i >= 0) { Pomo.removeEntry(i); redraw(); } },
  'pomo.add': (d, e, el) => addFrom(el.closest('form')),
  'pomo.pick': (d, e, el) => pick(el.closest('#ss-res').previousElementSibling, +d.i),
  'pomo.browse': d => openPicker(d.ms ? { goal: d.goal, ms: d.ms } : undefined),
  'pomo.edit': d => runAction('card.edit', { id: d.id }),
  'pomo.rate': d => {
    const p = cur();
    if (!p || p.id !== d.pomo) return;
    Pomo.rateBlock(+d.ph, +d.v);
    redraw();
  },
  /* Stopping in the middle of a block asks for its rating first (the session is gone once it stops);
     a number stops with that rating. */
  'pomo.stop': d => {
    const p = cur(), c = p && phaseClock(p, Date.now()), ph = c && p.phases[c.index];
    if (!ph || lockLeft(p, Date.now()) > 0) return;
    const key = `${p.id}:${c.index}`;
    if (ph.k === 'f' && ph.rate == null && c.leftMs > 0 && d.v == null && asking !== key) { asking = key; redraw(); return; }
    asking = null;
    bailCheck(p.startedAt);
    Pomo.stopSession(+d.v || blockRate());
    fx.sound('stop');
    runAction('focus.hide');
  },
  'pomo.stay': () => { asking = null; redraw(); },
  'pomo.seg': d => { hover = null; setPin(pinned === +d.cat ? null : +d.cat); }
});

/* ── swipe a row left to take it off the session ── */
const SWIPE_AT = 0.4;   // of the row's width
function wireSwipe(el) {
  if (el._ssSwipe) return;
  el._ssSwipe = true;
  let g = null, swiped = false;
  const end = () => { if (g) g.row.classList.remove('swiping'); g = null; };
  el.addEventListener('pointerdown', e => {
    const row = e.pointerType !== 'mouse' && e.target.closest && e.target.closest('.ss-row');
    swiped = false;
    if (row && e.isPrimary) g = { row, id: row.querySelector('.ss-x').dataset.id, x: e.clientX, y: e.clientY, dx: 0, lock: '', pid: e.pointerId };
  });
  el.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.pid) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.lock && Math.hypot(dx, dy) > 8) {
      g.lock = Math.abs(dx) > Math.abs(dy) && dx < 0 ? 'x' : 'y';
      if (g.lock === 'x') { g.row.classList.add('swiping'); try { g.row.setPointerCapture(e.pointerId); } catch {} }
    }
    if (g.lock !== 'x') return;
    g.dx = Math.min(0, dx);
    g.row.style.transform = `translateX(${g.dx}px)`;
    g.row.style.opacity = String(1 - Math.min(1, -g.dx / g.row.offsetWidth) * 0.5);
  });
  const up = e => {
    if (!g || e.pointerId !== g.pid) return;
    const { row, id, dx, lock } = g;
    end();
    if (lock !== 'x') return;
    swiped = true;
    if (e.type === 'pointerup' && -dx > SWIPE_AT * row.offsetWidth) { row.style.transform = row.style.opacity = ''; runAction('pomo.remove', { id }); return; }
    row.style.transition = 'transform .18s ease-out, opacity .18s ease-out';   // snap back (the global reduced-motion rule zeroes this)
    row.style.transform = row.style.opacity = '';
    setTimeout(() => { row.style.transition = ''; }, 220);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  // a drag that ends over a button must not also press it
  el.addEventListener('click', e => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

/* ── picking an Up next task: its name flies to the current task while the old one flies back into the slot it left ── */
let swap = null;   // { layer, anims, hid }: the clones in flight and the real names hidden under them
function swapCancel() {
  if (!swap) return;
  swap.anims.forEach(a => a.cancel());
  swap.layer.remove();
  swap.hid.forEach(n => n.classList.remove('ss-fly'));
  swap = null;
}
const nameOf = root => root && root.querySelector('.ss-now h4, .ss-pk-t .ell');
/** Before the redraw: where the chosen row's name and the current task's name are. null when nothing should move. */
function swapStart(id) {
  swapCancel();
  const p = cur(), root = focusEl() || document;
  if (document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const row = [...root.querySelectorAll('.ss-pick')].find(b => b.dataset.id === id), cn = root.querySelector('.ss-now h4'), sel = p && Pomo.entries(p)[Pomo.selected(p)];
  const rn = row && row.querySelector('.ell');
  if (!rn || !cn || !sel || sel.id === id) return null;
  const grab = n => { const r = n.getBoundingClientRect(), c = getComputedStyle(n); return { text: n.textContent, r, font: c.font, color: c.color, fs: parseFloat(c.fontSize) }; };
  return { to: id, back: sel.id, row: grab(rn), cur: grab(cn) };
}
/** After the redraw: both names travel at once, each from where the other started. */
function swapPlay(f) {
  const root = focusEl() || document;
  const nowEl = root.querySelector('.ss-now h4'), backRow = [...root.querySelectorAll('.ss-pick')].find(b => b.dataset.id === f.back), backEl = backRow && backRow.querySelector('.ell');
  if (!nowEl || !backEl) return;
  const layer = document.createElement('div');
  layer.className = 'ss-fly-layer';
  swap = { layer, anims: [], hid: [nowEl, backEl] };
  // rects are screen pixels and the page is drawn at a CSS zoom (0.9 on a computer), so positions are divided by it
  const z = fx.zoom();
  const fly = (from, el) => {
    const t = el.getBoundingClientRect(), s = parseFloat(getComputedStyle(el).fontSize) / from.fs, c = document.createElement('span');
    c.textContent = from.text;
    Object.assign(c.style, { left: from.r.left / z + 'px', top: from.r.top / z + 'px', width: from.r.width / z + 'px', font: from.font, color: from.color });
    layer.append(c);
    swap.anims.push(c.animate([{ transform: 'none' }, { transform: `translate(${(t.left - from.r.left) / z}px, ${(t.top - from.r.top) / z}px) scale(${s})` }],
      { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }));
  };
  fly(f.row, nowEl); fly(f.cur, backEl);
  nowEl.classList.add('ss-fly'); backEl.classList.add('ss-fly');
  document.body.append(layer);
  Promise.all(swap.anims.map(a => a.finished)).then(() => { if (swap && swap.layer === layer) swapCancel(); }, () => {});
}

/* ── Screen Wake Lock: held while a focus block is open (Settings > Keep the screen on) ── */
let wake = null, asked = false;
const wantAwake = () => {
  const p = cur(), c = p && phaseClock(p, Date.now()), ph = c && p.phases[c.index];
  return !!ph && ph.k === 'f' && S().settings.focus.keepScreenOn === true && document.visibilityState === 'visible';
};
async function syncWake() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (!wantAwake()) { if (wake) { const w = wake; wake = null; await w.release(); } return; }
    if (wake || asked) return;
    asked = true;
    const w = await navigator.wakeLock.request('screen');
    asked = false;
    if (!wantAwake()) { await w.release(); return; }
    wake = w;   // the browser drops it when the page hides; visibilitychange asks again
    w.addEventListener('release', () => { if (wake === w) wake = null; });
  } catch { wake = null; asked = false; }   // refused (low battery, no support): the screen sleeps as normal
}
document.addEventListener('visibilitychange', syncWake);
setInterval(syncWake, 3000);   // sees a break begin, Stop, a setting change or a session ended elsewhere
