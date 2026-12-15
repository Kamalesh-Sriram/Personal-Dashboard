/* TRACK: start and stop activity timers, see the day as a 24-hour ring,
   and correct or rate any session. */
import { S, save, touch, tombstone } from '../store.js';
import * as E from '../engine.js';
import { registerActions, openModal, closeModal, confirmDialog, segHtml, toast } from '../ui.js';
import { swHtml } from '../segslide.js';
import { icon } from '../icons.js';
import { esc, today, addDays, fmtDur, fmtTimer, fmtClock, fmtMinOfDay, fmtDate, safeColor, parseYmd, pad, minOfDay, dayOffsetMin, dayEndTs, hmToMin } from '../util.js';
import { ui, refresh } from '../bus.js';
import { dayRing } from '../charts.js';
import { makeSortable } from '../drag.js';
import * as fx from '../fx.js';
import { fieldHtml, setField, wakeField } from '../focusfield.js';
import { RIM_MS } from './home.js';

/* Nineteen to choose from, red to grey around the wheel. Any other colour
   can be picked with the last swatch. */
const COLORS = ['#FF453A', '#F26D63', '#FF6B3D', '#F2793A', '#F5A623', '#E0B25A', '#FFD93D', '#A3C94F', '#5FCB8B', '#2BF0A0', '#56CFB2', '#2BC4E0', '#6FB1F0', '#3D7BFF', '#8B7CF6', '#C58AF9', '#EE5D8C', '#C9A27A', '#9AA0A8'];
const viewDate = () => ui.trackDate || today();
const h24 = () => S().settings.clock24 !== false;
/** Minutes into the day a session belongs to. A late day runs past 1440. */
const minOf = (ts, date) => minOfDay(ts, date);
const dayLen = () => 1440 + dayOffsetMin();
/** The ring draws itself in when the day shown changes; other redraws leave it still. */
let ringDay = null;
let ringDrawnAt = 0;
const drawRing = () => { const d = viewDate(), go = ringDay !== d || ui.entering; ringDay = d; if (go) ringDrawnAt = Date.now(); return go; };

function tileHtml(a) {
  const t = today(), ms = E.actMsOn(a, t), run = a.isRunning;
  return `<div class="tile tint ${run ? 'run' : ''}" data-id="${esc(a.id)}" data-flip="a-${esc(a.id)}" style="--c:${safeColor(a.color)}${run ? `;--ph:-${Date.now() % RIM_MS}ms` : ''}">
    ${run ? '<span class="run-glow" aria-hidden="true"></span>' : ''}
    <button class="tile-main" data-act="activity.toggle" data-id="${esc(a.id)}" aria-pressed="${run}" title="${run ? 'Stop' : 'Start'} ${esc(a.name)}">
      ${a.emoji ? `<span class="tile-e">${esc(a.emoji)}</span>` : ''}
      <span class="tile-n ell">${esc(a.name)}</span>
      <span class="tile-t" ${run ? `data-live-act="${esc(a.id)}"` : ''}>${ms > 0 ? (run ? fmtTimer(ms) : fmtDur(ms)) : '-'}</span>
      <span class="tile-s">${icon(run ? 'stop' : 'play')}</span>
    </button>
    <button class="icon-btn sm tile-edit" data-act="activity.edit" data-id="${esc(a.id)}" aria-label="Edit ${esc(a.name)}">${icon('edit')}</button>
  </div>`;
}
function tilesHtml() {
  const acts = S().activities;
  if (!acts.length) return `<div class="empty">No activities yet. An activity is anything you want to time: work, study, the gym, a meal.<br><button class="btn primary sm" data-act="activity.new">${icon('plus')} Add your first activity</button></div>`;
  return Object.keys(E.TIERS).map(k => {
    const list = E.activitiesIn(acts, k);
    const rate = Math.round(S().settings.xp.perHour * E.TIERS[k].mult * 10) / 10;
    return `<div class="tier${list.length ? '' : ' is-empty'}" data-kind="${k}"><div class="tier-h"><span class="eyebrow">${E.TIERS[k].label}</span><span class="tiny dim">${rate} XP per hour</span></div>
      <div class="tiles">${list.map(tileHtml).join('')}</div></div>`;
  }).join('') + (acts.length > 1 ? `<div class="tiny dim" style="margin-top:12px">${matchMedia('(hover: none)').matches ? 'Press and hold a block, then drag to move it.' : 'Drag a block to move it.'}</div>` : '');
}

/* ── drag a tile to move it between Deep / Upkeep / Tracked, or reorder it ── */
function wireSort(box) {
  makeSortable(box, {
    item: '.tile', container: '.tiles', zone: '.tier', group: true, grid: true, ignore: '.tile-edit',
    onDrop({ el, to }) {
      const st = S();                                   // read fresh on drop, never held across the drag
      const index = [...to.children].indexOf(el);
      E.moveActivity(st.activities, el.dataset.id, to.closest('.tier').dataset.kind, index).forEach(p => {
        const a = st.activities.find(x => String(x.id) === String(p.id));
        if (a && (a.weight !== p.weight || a.order !== p.order)) { a.weight = p.weight; a.order = p.order; touch(a); }
      });
      E.invalidate(); save();
    }
  });
}

function dayData(date) {
  const w = E.winMinutes(), rows = E.sessionsOn(date);
  return { w, rows };
}
function ringHtmlFor(date, draw = false) {
  const { w, rows } = dayData(date);
  const focus = E.focusMsOn(date), target = Math.max(0.5, Number(S().settings.targets.hours) || 6), pct = Math.min(1, focus / (target * 3600000));
  const sessions = rows.map(({ a, s }) => {
    const m0 = minOf(s.start, date), m1 = Math.min(dayLen(), m0 + s.dur / 60000), tier = E.tierOf(a);
    const range = `${fmtMinOfDay(m0, h24())} to ${s.live ? 'now' : fmtMinOfDay(m1, h24())}`;
    return { startMin: m0, endMin: m1, color: a.color, opacity: tier === 'deep' ? 1 : tier === 'upkeep' ? 0.8 : 0.5, live: !!s.live,
      name: E.label(a), range, dur: fmtDur(s.dur), title: `${a.name} · ${range} · ${fmtDur(s.dur)}`, id: a.id, start: s.start };
  });
  const tracked = fmtDur(E.trackedMsOn(date));
  const sel = sessions.find(x => String(x.start) === String(ui.ringSel)) || null;
  return `<div class="ring-wrap ${draw ? 'draw' : ''}" data-total="${esc(tracked)}">${dayRing({ sessions, win: w, nowMin: date === today() ? E.nowMinutes() : null, h24: h24(), sel: sel ? sel.start : null })}
      <div class="ring-mid" id="ring-mid">${ringMid(sel && { ...sel, color: safeColor(sel.color), picked: true }, tracked)}</div></div>
    <div class="focus-lead">
      <span class="fl-k">Focus${date === today() ? ' today' : ''}</span>
      <b class="fl-v" id="track-focus-v">${fmtDur(focus)}<small>/ ${target}h</small></b>
      ${fieldHtml(pct, target, date === today() && !!E.runningActivity(), `${fmtDur(focus)} of your ${target} hour focus goal`)}
    </div>`;
}
/** The middle of the ring: the day's total, or the block pointed at or
 *  picked. A picked block that has ended also gets an Edit button. */
function ringMid(s, total) {
  if (!s) return `<b class="ring-big">${esc(total)}</b><span class="ring-sub">tracked</span>`;
  return `<span class="ring-name ell" style="color:${esc(s.color)}">${esc(s.name)}</span><b class="ring-big">${esc(s.dur)}</b><span class="ring-sub">${esc(s.range)}</span>
    ${s.picked && !s.live ? `<button class="btn sm ghost ring-edit" data-act="session.edit" data-id="${esc(s.id)}" data-start="${esc(s.start)}">${icon('edit')} Edit</button>` : ''}`;
}
const segInfo = (seg, picked) => ({ id: seg.dataset.id, start: seg.dataset.start, live: !!seg.dataset.live, name: seg.dataset.name, dur: seg.dataset.dur, range: seg.dataset.range, color: seg.getAttribute('stroke'), picked });
/** Point at a block to name it in the middle; press it to keep it named. The
 *  box survives the ring being redrawn every few seconds, so this is wired once. */
function wireRing(box) {
  if (!box || box.dataset.wired) return;
  box.dataset.wired = '1';
  const show = seg => {
    const m = box.querySelector('#ring-mid'), wrap = box.querySelector('.ring-wrap'), p = box.querySelector('.ring-seg.on');
    if (!m || !wrap) return;
    const t = seg || p;
    m.innerHTML = t ? ringMid(segInfo(t, t === p), '') : ringMid(null, wrap.dataset.total);
  };
  box.addEventListener('pointerover', e => {
    const seg = e.target.closest('.ring-seg');
    if (!seg) return;
    box.querySelectorAll('.ring-seg.hot').forEach(x => { if (x !== seg) x.classList.remove('hot'); });
    seg.classList.add('hot'); show(seg);
  });
  box.addEventListener('pointerout', e => {
    const seg = e.target.closest('.ring-seg');
    if (seg && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.ring-seg') === seg)) { seg.classList.remove('hot'); show(null); }
  });
  const pick = seg => {
    const was = seg.classList.contains('on');
    box.querySelectorAll('.ring-seg.on').forEach(x => x.classList.remove('on'));
    if (!was) seg.classList.add('on');
    ui.ringSel = was ? null : seg.dataset.start;
    const svg = box.querySelector('.ring24'); if (svg) svg.classList.toggle('picking', !was);
    show(was ? null : seg);
  };
  box.addEventListener('click', e => { const seg = e.target.closest('.ring-seg'); if (seg) pick(seg); });
  box.addEventListener('keydown', e => { const seg = e.target.closest('.ring-seg'); if (seg && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(seg); } });
}

function sessionsHtml(date) {
  const rows = E.sessionsOn(date);
  if (!rows.length) return `<div class="empty">${date === today() ? "You haven't tracked anything yet today." : 'Nothing was tracked on this day.'}</div>`;
  if (ui.sessView === 'timeline') return timelineHtml(date, rows);
  return `<div class="sess-list">${rows.map(({ a, s }) => {
    const tier = E.tierOf(a), fc = s.cardId ? E.findCard(s.cardId) : null, gt = fc ? null : E.findGoalTask(s.taskId);
    const what = fc ? fc.card.text : gt ? gt.t.name : '';
    const rate = s.live ? '<span class="tiny dim">running</span>' : tier !== 'deep' ? '' : `<span class="rate" role="group" aria-label="Focus rating">${[1, 2, 3, 4, 5].map(n =>
      `<button class="${s.eff != null && s.eff * 5 >= n - 0.01 ? 'on' : ''}" data-act="session.rate" data-id="${esc(a.id)}" data-start="${s.start}" data-v="${n}" title="Focus ${n}/5" aria-label="Rate ${n} of 5"></button>`).join('')}</span>`;
    return `<div class="sess${s.live ? ' live' : ''}" style="--c:${safeColor(a.color)}">
      <div class="sess-main"><div class="ell sess-n">${a.emoji ? `<span class="sess-e">${esc(a.emoji)}</span>` : ''}<b>${esc(a.name)}</b>${what ? ` <span class="dim">· ${esc(what)}</span>` : ''}</div>
        <div class="sess-r">${fmtClock(s.start, h24())} to ${s.live ? 'now' : fmtClock(s.end, h24())}${s.manual ? ' · logged by hand' : ''}</div></div>
      <span class="sess-tier">${E.TIERS[tier].label}</span>
      <span class="sess-eff">${s.eff != null ? `${Math.round(s.eff * 5)}/5` : ''}</span>
      <span class="sess-rate">${rate}</span>
      <b class="sess-d">${fmtDur(s.dur)}</b>
      <span class="sess-act">${s.live ? `<button class="icon-btn sm" data-act="track.stop" title="Stop" aria-label="Stop">${icon('stop')}</button>`
        : `<button class="icon-btn sm" data-act="session.edit" data-id="${esc(a.id)}" data-start="${s.start}" title="Edit" aria-label="Edit session">${icon('edit')}</button>`}</span>
    </div>`;
  }).join('')}</div>`;
}
/** Linear strip, one lane per tier, zoomed to the hours that matter. Blocks wear the shared task tint with their
 *  name and length; a running one reaches now with a breathing edge; idle gaps are faint dashes; each lane ends in
 *  its total. The working day is a thin accent line on the hour axis. */
function timelineHtml(date, rows) {
  const w = E.winMinutes(), H = h24(), now = date === today() ? E.nowMinutes() : null;
  const span0 = r => Math.floor(minOf(r.s.start, date)), end0 = r => Math.min(dayLen(), span0(r) + r.s.dur / 60000);
  const lo = Math.floor(Math.min(w.start, ...rows.map(span0)) / 60) * 60;
  const hi = Math.min(dayLen(), Math.ceil(Math.max(w.end, now ?? 0, ...rows.map(end0)) / 60) * 60);
  const span = Math.max(60, hi - lo), pct = m => ((m - lo) / span * 100).toFixed(3) + '%';
  const sum = list => list.reduce((t, r) => t + r.s.dur, 0), deepMs = sum(rows.filter(r => E.tierOf(r.a) === 'deep'));
  const head = `<div class="tl-head"><span><b>${fmtDur(sum(rows))}</b>tracked</span><span><b>${fmtDur(deepMs)}</b>deep</span>
      <span><b>${fmtMinOfDay(Math.min(...rows.map(span0)), H)}</b>first start</span><span><b>${rows.length}</b>${rows.length === 1 ? 'session' : 'sessions'}</span></div>`;
  let grid = '', axis = '';
  const labelEvery = span > 10 * 60 ? 120 : 60;
  for (let m = lo; m <= lo + span; m += 30) {
    const major = m % 60 === 0;
    axis += `<i class="${major ? '' : 'minor'}" style="left:${pct(m)}"></i>${major && (m - lo) % labelEvery === 0 ? `<span style="left:${pct(m)}">${fmtMinOfDay(m, H)}</span>` : ''}`;
    if (major) grid += `<i style="left:${pct(m)}"></i>`;
  }
  const lane = k => {
    const list = rows.filter(r => E.tierOf(r.a) === k).sort((x, y) => span0(x) - span0(y));
    const blocks = list.map((r, i) => {
      const { a, s } = r, m0 = span0(r), m1 = end0(r), frac = (m1 - m0) / span, size = frac < .035 ? ' slim' : frac < .085 ? ' mid' : '';
      const nx = list[i + 1], gap = nx && span0(nx) - m1 >= 10 ? `<i class="tl-gap" style="left:${pct(m1)};width:${((span0(nx) - m1) / span * 100).toFixed(3)}%"></i>` : '';
      const fc = s.cardId ? E.findCard(s.cardId) : null, gt = fc ? null : E.findGoalTask(s.taskId), what = fc ? fc.card.text : gt ? gt.t.name : '';
      const tip = `${a.name}${what ? ' · ' + what : ''} · ${fmtMinOfDay(m0, H)} to ${s.live ? 'now' : fmtMinOfDay(m1, H)} · ${fmtDur(s.dur)}${s.eff != null ? ` · focus ${Math.round(s.eff * 5)}/5` : ''}`;
      return `<button class="tl-b${size}${s.live ? ' live' : ''}" style="--c:${safeColor(a.color)};left:${pct(m0)};width:${(Math.max(.4, frac * 100)).toFixed(3)}%" data-tip="${esc(tip)}" aria-label="${esc(tip)}"
          ${s.live ? '' : `data-act="session.edit" data-id="${esc(a.id)}" data-start="${s.start}"`}><span class="n">${esc(E.label(a))}</span><span class="d">${fmtDur(s.dur)}</span></button>${gap}`;
    }).join('');
    return `<div class="tl-lane"><div class="tl-l">${E.TIERS[k].label}<small>${list.length ? `${list.length} ${list.length === 1 ? 'session' : 'sessions'}` : 'none yet'}</small></div>
      <div class="tl-track">${blocks}</div><div class="tl-t">${list.length ? fmtDur(sum(list)) : ''}</div></div>`;
  };
  const dayL = Math.max(lo, w.start), dayR = Math.min(lo + span, w.end);
  return `<div class="tl">${head}<div class="tl-lanes"><div class="tl-grid">${grid}${now !== null && now >= lo && now <= lo + span ? `<div class="tl-now" style="left:${pct(now)}"></div>` : ''}</div>
      ${Object.keys(E.TIERS).map(lane).join('')}</div>
    <div class="tl-axis">${dayR > dayL ? `<div class="tl-day" style="left:${pct(dayL)};width:${((dayR - dayL) / span * 100).toFixed(3)}%"></div>` : ''}${axis}</div>
    <div class="tl-tip" role="tooltip" hidden></div></div>`;
}
/** The timeline's hover card: one per timeline, placed above the block pointed at. */
function wireTimeline(root) {
  if (root.dataset.tlWired) return;   // root is #view, which outlives every render: wire it once
  root.dataset.tlWired = '1';
  root.addEventListener('pointerover', e => {
    const b = e.target.closest('.tl-b'), tl = b && b.closest('.tl'), tip = tl && tl.querySelector('.tl-tip');
    if (!tip) return;
    const [name, ...rest] = b.dataset.tip.split(' · ');
    tip.innerHTML = `<b>${esc(name)}</b> · ${rest.map(esc).join(' · ')}`;
    tip.hidden = false;
    const z = fx.zoom(), r = b.getBoundingClientRect(), t = tl.getBoundingClientRect();
    tip.style.left = `${Math.max(0, Math.min((t.width - tip.offsetWidth * z) / z, (r.left - t.left) / z))}px`;
    tip.style.top = `${(r.top - t.top) / z - tip.offsetHeight - 8}px`;
  });
  root.addEventListener('pointerout', e => { const b = e.target.closest('.tl-b'); if (b && !b.contains(e.relatedTarget)) { const tip = b.closest('.tl')?.querySelector('.tl-tip'); if (tip) tip.hidden = true; } });
}

/* ── editors ── */
function openActivity(a) {
  const isNew = !a;
  const cur = a || { name: '', emoji: '', color: COLORS[S().activities.length % COLORS.length], weight: 'upkeep', isEscape: false };
  let weight = cur.weight, color = cur.color;
  const tierUi = () => swHtml(segHtml('act.weight', Object.keys(E.TIERS).map(k => [k, E.TIERS[k].label]), weight, 'w'), 'act-w');
  openModal({
    title: isNew ? 'New activity' : 'Edit activity', submit: isNew ? 'Add activity' : 'Save',
    left: isNew ? '' : `<button type="button" class="btn danger" data-act="activity.delete" data-id="${esc(a.id)}">${icon('trash')} Delete</button>`,
    body: `<div class="act-ed">
      <div class="act-id">
        <div class="field"><label>Icon</label><input class="input" name="emoji" value="${esc(cur.emoji || '')}" maxlength="4" style="text-align:center;font-size:20px"></div>
        <div class="field"><label>Name</label><input class="input" name="name" value="${esc(cur.name)}" maxlength="40" required autofocus></div></div>
      <div class="field"><label>XP weight</label>${tierUi()}<div class="hint" id="act-w-note"></div></div>
      <div class="field"><label>Colour</label><div class="swatches" id="act-c">${COLORS.map(c => `<button type="button" class="swatch sm ${c.toLowerCase() === (color || '').toLowerCase() ? 'on' : ''}" style="background:${c};color:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}
          <label class="swatch sm custom ${COLORS.some(c => c.toLowerCase() === (color || '').toLowerCase()) ? '' : 'on'}" title="Any colour" style="--cc:${safeColor(color)};color:${safeColor(color)}"><input type="color" value="${safeColor(color)}" id="act-cc" aria-label="Pick any colour"></label></div></div>
      <div class="act-esc"><label class="row"><input type="checkbox" name="isEscape" ${cur.isEscape ? 'checked' : ''}> <span>This is a break: a meal, a nap, scrolling</span></label>
        <div class="hint">A break never counts as work and resets the combo. Starting one early asks you to work 15 minutes first, but never blocks you (Settings > Game > Breaks).</div></div>
    </div>`,
    onMount: el => {
      const note = el.querySelector('#act-w-note'), seg = el.querySelector('[data-sw="act-w"]'), sw = el.querySelector('#act-c');
      const paint = () => { note.textContent = `${Math.round(S().settings.xp.perHour * E.TIERS[weight].mult * 10) / 10} XP per hour. ${E.TIERS[weight].note}`; };
      seg.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) { weight = b.dataset.w; paint(); } });
      sw.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { color = b.dataset.c; sw.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x === b)); } });
      const cc = el.querySelector('#act-cc');
      cc.addEventListener('input', () => { color = cc.value; const l = cc.closest('.swatch'); l.style.setProperty('--cc', color); sw.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x === l)); });
      paint();
    },
    onSubmit: d => {
      const name = d.name.trim(); if (!name) return false;
      const fields = { name, emoji: d.emoji.trim(), color, weight: d.isEscape ? 'tracked' : weight, isEscape: !!d.isEscape };
      if (E.saveActivity(isNew ? null : a.id, fields) === null) toast('That activity was deleted on another device', '', { kind: 'bad' });
    }
  });
}
function openSession(a, s) {
  const st = S(), isNew = !s, date = s ? s.date : viewDate();
  const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const now = Date.now();
  if (!st.activities.length) { toast('Add an activity first'); return; }
  // a new entry usually fills the gap since the last thing you tracked
  const lastEnd = isNew ? Math.max(0, ...E.sessionsOn(date, false).map(x => x.s.end)) : 0;
  const from = lastEnd && lastEnd < now ? lastEnd : now - 30 * 60000;
  const until = date === today() ? now : from + 30 * 60000;
  openModal({
    title: isNew ? 'Log time by hand' : 'Edit session', submit: isNew ? 'Log it' : 'Save',
    left: isNew ? '' : `<button type="button" class="btn danger" data-act="session.delete" data-id="${esc(a.id)}" data-start="${s.start}">${icon('trash')} Delete</button>`,
    body: `<div class="field"><label>Activity</label><select class="input" name="act">${st.activities.map(x => `<option value="${esc(x.id)}" ${a && x.id === a.id ? 'selected' : ''}>${esc(E.label(x))}</option>`).join('')}</select></div>
      <div class="form-row">
        <div class="field"><label>Date</label><input class="input" type="date" name="date" value="${date}" max="${today()}" required></div>
        <div class="field"><label>Start</label><input class="input" type="time" name="start" value="${s ? hm(s.start) : hm(from)}" required></div>
        <div class="field"><label>End</label><input class="input" type="time" name="end" value="${s ? hm(s.end) : hm(until)}" required></div>
        <div class="field"><label>Focus (1-5)</label><input class="input" type="number" name="eff" min="1" max="5" value="${s && s.eff != null ? Math.round(s.eff * 5) : ''}" placeholder="-"></div>
      </div><div class="hint">If the end is earlier than the start, the session is taken to run to the end of that day.${dayOffsetMin() ? ` Your days run until ${fmtMinOfDay(dayOffsetMin(), h24())}, so a time before that belongs to the night of the date you pick.` : ''}</div>`,
    onSubmit: d => {
      // by id in the state as it is now: sync or another tab may have replaced it while this was open
      const st = S(), owner = s && st.activities.find(x => x.id === a.id), cur = owner && owner.sessions.find(x => x.start === s.start);
      if (s && !cur) { toast('That session was deleted on another device', '', { kind: 'bad' }); return; }
      const target = st.activities.find(x => x.id === d.act);
      if (!target || !d.date || !d.start || !d.end) return false;
      // on a late day, a time after midnight belongs to the night of the date picked
      const at = hm => new Date(`${hmToMin(hm) < dayOffsetMin() ? addDays(d.date, 1) : d.date}T${hm}:00`).getTime();
      let start = at(d.start);
      let end = at(d.end);
      if (end <= start) end = dayEndTs(d.date);
      end = Math.min(end, Date.now());
      if (end - start < E.MIN_SESSION_MS) { toast('That session is in the future or has no length', '', { kind: 'bad', ms: 4000 }); return false; }
      // The time fields hold minutes only, so a session filled in to start where the last one
      // ended begins up to 59 seconds before it. Within a minute of a neighbour's edge, a start
      // or end is moved onto that edge instead of being refused as an overlap.
      const others = E.sessionsOn(d.date, false).filter(x => x.s !== cur).map(x => x.s);
      others.forEach(o => {
        if (start < o.end && o.end - start < 60000) start = o.end;
        if (end > o.start && end - o.start < 60000) end = o.start;
      });
      if (end - start < E.MIN_SESSION_MS) { toast('That session is in the future or has no length', '', { kind: 'bad', ms: 4000 }); return false; }
      const overlap = others.some(o => start < o.end && end > o.start);
      if (overlap) { toast('That overlaps another session', 'Adjust the times, or edit the other one first.', { kind: 'bad', ms: 5000 }); return false; }
      if (cur) { owner.sessions = owner.sessions.filter(x => x !== cur); tombstone('s:' + cur.start); touch(owner); }
      const eff = d.eff === '' ? (s ? s.eff : null) : Math.max(1, Math.min(5, parseInt(d.eff))) / 5;
      target.sessions.push({ date: d.date, start, end, dur: end - start, eff, manual: isNew || !!(s && s.manual), ...(s && s.cardId ? { cardId: s.cardId } : {}), ...(s && s.taskId ? { taskId: s.taskId } : {}) });
      target.sessions.sort((x, y) => x.start - y.start);
      delete S().tomb['s:' + start];
      touch(target); E.invalidate(); save();
    }
  });
}
const findSession = d => {
  const a = S().activities.find(x => x.id === d.id);
  return { a, s: a && (a.sessions || []).find(x => String(x.start) === String(d.start)) };
};

export default {
  render() {
    const date = viewDate(), isToday = date === today();
    return `<div class="view-h"><h2>Track</h2></div>
      <div class="track">
        <section class="card" id="track-tiles"><div class="card-h"><span class="eyebrow">Activities</span><div style="display:flex;gap:8px"><button class="btn sm ghost" data-act="session.new">${icon('clock')} Log time by hand</button><button class="btn sm primary" data-act="activity.new">${icon('plus')} Activity</button></div></div>${tilesHtml()}</section>
        <section class="card"><div class="card-h"><span class="eyebrow">${isToday ? 'Today' : fmtDate(date)} · 24 hours</span>
            <button class="icon-btn sm" data-act="track.day" data-d="-1" aria-label="Previous day">${icon('left')}</button>
            <button class="btn sm ghost" data-act="track.day" data-d="0" ${isToday ? 'disabled' : ''}>Today</button>
            <button class="icon-btn sm" data-act="track.day" data-d="1" ${isToday ? 'disabled' : ''} aria-label="Next day">${icon('right')}</button></div>
          <div id="track-ring">${ringHtmlFor(date, drawRing())}</div></section>
      </div>
      <section class="card" style="margin-top:var(--gap)"><div class="card-h"><span class="eyebrow">Sessions · ${isToday ? 'today' : fmtDate(date)}</span>
          ${swHtml(segHtml('track.view', [['list', 'List'], ['timeline', 'Timeline']], ui.sessView), 'track-view')}</div>
        ${sessionsHtml(date)}</section>`;
  },
  mount(root) {
    const box = root.querySelector('#track-tiles');
    if (box) wireSort(box);
    wireRing(root.querySelector('#track-ring'));
    wireTimeline(root);
    wakeField();
  },
  tick(root) {
    const run = E.runningActivity();
    // the focus field wiggles harder only while a timer runs and today is shown; its figure keeps counting
    if (viewDate() === today()) {
      const focus = E.focusMsOn(today()), target = Math.max(0.5, Number(S().settings.targets.hours) || 6);
      setField(root.querySelector('#track-ring .ff'), focus / (target * 3600000), target, !!run);
      const v = root.querySelector('#track-focus-v'); if (v) v.innerHTML = `${fmtDur(focus)}<small>/ ${target}h</small>`;
    }
    root.querySelectorAll('[data-live-act]').forEach(el => { const a = S().activities.find(x => x.id === el.dataset.liveAct); if (a) el.textContent = fmtTimer(E.actMsOn(a, today())); });
    // the ring is refreshed every 20 seconds, but never while it is still drawing itself in
    if (viewDate() === today() && new Date().getSeconds() % 20 === 0 && Date.now() - ringDrawnAt > 4000) { const r = root.querySelector('#track-ring'); if (r && !r.matches(':hover')) r.innerHTML = ringHtmlFor(today()); }
    wakeField();   // after any redraw of the ring above, so a new field is drawn at once
  }
};

registerActions({
  'activity.new': () => openActivity(null),
  'activity.edit': d => { const a = S().activities.find(x => x.id === d.id); if (a) openActivity(a); },
  'activity.delete': async d => {
    const a = S().activities.find(x => x.id === d.id); if (!a) return;
    const n = (a.sessions || []).length;
    if (!(await confirmDialog({ title: `Delete ${a.name}?`, body: n ? `Its ${n} logged session${n > 1 ? 's' : ''} go with it. Days already scored keep their numbers.` : 'It has no logged time.', ok: 'Delete', danger: true }))) return;
    const st = S();                          // the state may have been replaced while the dialog was open
    st.activities = st.activities.filter(x => x.id !== a.id); tombstone(a.id);
    st.tags.forEach(t => { if (t.activityId === a.id) t.activityId = null; });
    closeModal(); E.invalidate(); save();
  },
  'session.new': () => openSession(null, null),
  'session.edit': d => { const { a, s } = findSession(d); if (a && s) openSession(a, s); },
  'session.delete': d => {
    const { a, s } = findSession(d); if (!a || !s) return;
    a.sessions = a.sessions.filter(x => x !== s); tombstone('s:' + s.start); touch(a);
    closeModal(); E.invalidate(); save();
  },
  'track.view': d => { ui.sessView = d.v; refresh(); },
  'track.day': d => {
    const n = +d.d;
    ui.trackDate = n === 0 ? null : addDays(viewDate(), n);
    if (ui.trackDate && ui.trackDate >= today()) ui.trackDate = null;
    refresh();
  }
});
