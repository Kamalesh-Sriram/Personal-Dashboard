/* HABITS: streaks and XP made impossible to miss, plus the habit map. */
import { S, save, touch, tombstone } from '../store.js';
import * as E from '../engine.js';
import { registerActions, openModal, closeModal, confirmDialog, toast, segHtml } from '../ui.js';
import { swHtml, redrawSegs } from '../segslide.js';
import { icon } from '../icons.js';
import { esc, today, addDays, uid, fmtDate, safeColor, parseYmd, clamp } from '../util.js';
import { ui, refresh } from '../bus.js';
import { makeSortable, reorderWithin } from '../drag.js';

const COLORS = ['#F0A44B', '#F26D63', '#EE5D8C', '#8B7CF6', '#6FB1F0', '#2BC4E0', '#56CFB2', '#5FCB8B', '#E0B25A', '#9AA0A8'];
const WEEKS = 18;
let ringWas = null;
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
/** A streak changes colour as it grows, from a first spark to a violet flame
 *  at 66 days, and its ring fills toward the next streak bonus. */
const STREAK_TIERS = [
  { min: 66, name: 'Mastered', c: '#A68BFA' },
  { min: 30, name: 'Blue flame', c: '#6FB1F0' },
  { min: 14, name: 'Blazing', c: '#EE5D8C' },
  { min: 7, name: 'Burning', c: '#F26D4B' },
  { min: 3, name: 'Kindled', c: '#F29A3E' },
  { min: 1, name: 'Spark', c: '#E9B44C' }
];
const FREEZE_WHY = ['Sick', 'Emergency', 'Travel', 'Injury'];

const pulsed = new Set();   // "habit:streak" keys whose new-best pulse has played this session
function streakHtml(s, id) {
  const tier = STREAK_TIERS.find(x => s.streak >= x.min), i = tier ? STREAK_TIERS.length - STREAK_TIERS.indexOf(tier) : 0;
  const next = s.milestone, pct = next ? s.streak / next : 1;
  const R = 25, C = 2 * Math.PI * R;
  const color = s.frozen ? 'var(--info)' : tier ? tier.c : 'var(--text-3)';
  const tip = s.frozen ? 'Streak frozen' : tier ? `${tier.name}: ${s.streak} day${s.streak === 1 ? '' : 's'}${next ? `. ${next}-day bonus in ${next - s.streak}` : ''}` : 'No streak yet';
  const best = s.streak > 0 && s.streak >= s.longest, key = `${id}:${s.streak}`, pulse = best && !pulsed.has(key);
  if (pulse) pulsed.add(key);
  return `<div class="hab-streak ${s.frozen ? 'frozen' : ''} ${s.streak ? '' : 'zero'} ${best ? 'best' : ''}" style="--sc:${color};--heat:${(i / STREAK_TIERS.length).toFixed(2)}" title="${esc(tip)}">
      ${best ? '<span class="hs-new">New best</span>' : ''}
      <div class="hs-ring ${pulse ? 'pulse' : ''}"><svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="${R}" class="hs-trk"/>
        <circle cx="29" cy="29" r="${R}" class="hs-arc" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - (s.streak ? pct : 0))).toFixed(2)}" transform="rotate(-90 29 29)"/></svg>
        <div class="hs-in">${icon(s.frozen ? 'snow' : 'flame')}<b class="num">${s.streak}</b></div></div>
      <span class="hs-l">${s.frozen ? 'frozen' : `day${s.streak === 1 ? '' : 's'}`}</span>
    </div>`;
}

function scheduleLabel(sch) {
  if (!sch || sch.type === 'daily') return 'Every day';
  if (sch.type === 'interval') return sch.every === 2 ? 'Every other day' : `Every ${sch.every} days`;
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return (sch.days || []).slice().sort().map(d => names[d]).join(' · ') || 'No days set';
}

/** Week-column grid ending this week, Monday on top. `cell(date)` → {cls, style, title, attrs}. */
function heatmap(cell, weeks = WEEKS) {
  const t = today(), dow = (parseYmd(t).getDay() + 6) % 7;            // 0 = Monday
  const start = addDays(t, -(dow + (weeks - 1) * 7));
  let cols = '', months = '', lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    let col = '';
    const first = addDays(start, w * 7), m = parseYmd(first).getMonth();
    months += `<span>${m !== lastMonth ? parseYmd(first).toLocaleDateString(undefined, { month: 'short' }) : ''}</span>`;
    lastMonth = m;
    for (let d = 0; d < 7; d++) {
      const date = addDays(start, w * 7 + d);
      if (date > t) { col += '<i class="hc future"></i>'; continue; }
      const c = cell(date);
      col += `<i class="hc ${c.cls || ''}" ${c.style ? `style="${c.style}"` : ''} title="${esc(fmtDate(date) + ': ' + c.title)}" ${c.attrs || ''}></i>`;
    }
    cols += `<div class="hcol">${col}</div>`;
  }
  return `<div class="heat"><div class="heat-m">${months}</div><div class="heat-g"><div class="heat-d"><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span></span></div>${cols}</div></div>`;
}
function overallMap() {
  return heatmap(date => {
    if (E.isRest(date)) return { cls: 'rest', title: 'rest day' };
    const due = E.habitsDue(date);
    if (!due.length) return { cls: 'nd', title: 'nothing due' };
    const done = due.filter(h => h.history[date] === 'done').length, r = done / due.length;
    return { cls: r === 1 ? 'full' : '', style: r > 0 ? `background:color-mix(in srgb, var(--accent) ${Math.round(18 + r * 82)}%, var(--card-3))` : '', title: `${done}/${due.length} done${r === 1 ? ' · clean sweep' : ''}` };
  });
}
function habitMap(h) {
  const t = today();
  return heatmap(date => {
    const v = h.history[date], due = E.isHabitDueOn(h, date);
    const attrs = due || v === 'done' || date === t ? `data-act="habit.toggle" data-id="${esc(h.id)}" data-date="${date}" role="button"` : '';
    if (v === 'done') return { cls: 'on', style: `background:${safeColor(h.color)}`, title: 'done: click to undo', attrs };
    if (v === 'rest') return { cls: 'rest', title: 'rest day (streak frozen)', attrs };
    if (v === 'missed') return { cls: 'miss', title: 'missed: click to correct', attrs };
    if (!due) return { cls: 'nd', title: 'not due' };
    return { cls: date === t ? 'today' : '', title: date === t ? 'due today' : 'no record', attrs };
  });
}

function habitHtml(h, dueToday) {
  const s = E.habitStats(h), t = today(), diff = E.HABIT_DIFF[h.difficulty] || E.HABIT_DIFF.easy;
  const iced = h.history[t] === 'rest' && !E.isRest(t), why = E.frozenReason(h, t);
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(t, -i), v = h.history[d], due = E.isHabitDueOn(h, d);
    week.push(`<span class="wk ${v === 'done' ? 'on' : v === 'missed' ? 'miss' : v === 'rest' ? 'rest' : !due ? 'nd' : ''} ${i === 0 ? 'now' : ''}" title="${fmtDate(d)}"><i></i><b>${DOW[parseYmd(d).getDay()]}</b></span>`);
  }
  const gained = s.doneToday ? Math.round(diff.gain * s.bonus) : 0;
  const toNext = s.milestone ? s.milestone - s.streak : null;
  const openMap = ui.habOpen.has(h.id), openNotes = ui.habNotes.has(h.id), hasNotes = !!(h.notes || '').trim(), more = ui.habMore.has(h.id);
  return `<article class="hab ${s.doneToday ? 'done' : 'tint'} ${dueToday && !iced ? '' : 'off'} ${iced ? 'iced' : ''}" data-id="${esc(h.id)}" data-flip="h-${esc(h.id)}" style="--c:${safeColor(h.color)}">
    <button class="check lg ${s.doneToday ? 'on' : ''}" data-act="habit.toggle" data-id="${esc(h.id)}" ${dueToday ? '' : 'title="Not due today, but doing it still earns XP"'} aria-pressed="${s.doneToday}" aria-label="${esc(h.name)}">${icon('check')}</button>
    <div class="hab-main">
      <div class="hab-n-row"><div class="hab-n">${esc(E.label(h))}</div>${hasNotes && !openNotes ? `<button class="hab-note-peek ell" data-act="habit.notes" data-id="${esc(h.id)}" title="${esc(h.notes.trim())}">${icon('note')}<span class="ell">${esc(h.notes.trim().split('\n')[0])}</span></button>` : ''}</div>
      <div class="tiny dim hab-meta"><span>${esc(scheduleLabel(h.schedule))} · ${diff.label}${h.lvXp > 0 ? ` · <span class="tone-accent">+${Math.round(h.lvXp * E.levelState().gain)} level XP</span>` : ''}${iced ? ` · <span class="hab-why">Frozen today${why ? `: ${esc(why)}` : ''}</span>` : dueToday ? '' : s.doneToday ? ' · done on a day off' : ' · not due today'}</span><span class="hab-best">Best ${s.longest}${s.bonus > 1 ? ` · ${s.bonus}x` : ''}</span></div>
      <div class="hab-week">${week.join('')}</div>
    </div>
    ${streakHtml(s, h.id)}
    <div class="hab-xp">
      <div class="row between"><span><b>${s.lv.name}</b> <span class="dim">Lv ${s.lv.level}</span></span>
        <span class="${gained ? 'xp-gain' : 'dim'}">${gained ? `+${gained} XP today` : `+${s.nextGain} XP when done`}</span></div>
      <div class="bar"><i style="width:${s.pct}%"></i></div>
      <div class="row between tiny dim"><span><b style="color:var(--text)">${s.xp}</b>${s.next ? ` / ${s.next.min} XP` : ' XP · mastered'}</span>
        <span>${toNext ? `${s.milestone}-day bonus in ${toNext} day${toNext === 1 ? '' : 's'}` : 'all streak bonuses unlocked'}</span></div>
    </div>
    <div class="hab-act">
      <button class="icon-btn sm ${more ? 'on' : ''}" data-act="habit.more" data-id="${esc(h.id)}" title="More" aria-expanded="${more}" aria-label="More for ${esc(h.name)}">${icon('menu')}</button>
    </div>
    ${more ? `<div class="hab-more">
      <button class="btn sm ghost ${openNotes ? 'on' : ''} ${hasNotes ? 'has' : ''}" data-act="habit.notes" data-id="${esc(h.id)}" title="${hasNotes ? 'Notes' : 'Add notes'}" aria-expanded="${openNotes}">${icon('note')} Notes</button>
      ${iced || (dueToday && !s.doneToday && !E.isRest(t)) ? `<button class="btn sm ghost ${iced ? 'on frz' : ''}" data-act="habit.freeze" data-id="${esc(h.id)}" title="${iced ? 'Unfreeze' : 'Freeze for today'}" aria-pressed="${iced}">${icon('snow')} ${iced ? 'Unfreeze' : 'Freeze today'}</button>` : ''}
      <button class="btn sm ghost ${openMap ? 'on' : ''}" data-act="habit.map" data-id="${esc(h.id)}" title="Habit map" aria-expanded="${openMap}">${icon('calendar')} Habit map</button>
      <button class="btn sm ghost" data-act="habit.edit" data-id="${esc(h.id)}" title="Edit" aria-label="Edit habit">${icon('edit')} Edit</button>
    </div>` : ''}
    ${openNotes ? `<div class="hab-notes"><div class="hab-note-row"><input class="input" type="text" value="${esc((h.notes || '').replace(/\s*\n\s*/g, ' '))}" maxlength="4000" placeholder="Why this habit matters, how you do it…" data-change="habit.noteSave" data-id="${esc(h.id)}" data-fk="hn-${esc(h.id)}" aria-label="Notes for ${esc(h.name)}">
        <button type="button" class="icon-btn sm" data-act="habit.noteDone" data-id="${esc(h.id)}" title="Save note" aria-label="Save note">${icon('check')}</button></div></div>`
      : ''}
    ${openMap ? `<div class="hab-map">${habitMap(h)}<button type="button" class="icon-btn sm hab-map-x" data-act="habit.map" data-id="${esc(h.id)}" title="Hide map" aria-label="Hide map">${icon('x')}</button><div class="tiny dim">Click any due day to correct it. ${s.rate !== null ? `${s.rate}% kept overall · ${s.done} done, ${s.missed} missed.` : ''}</div></div>` : ''}
  </article>`;
}

const saveNote = (id, text) => {
  const h = S().habits.find(x => x.id === id); if (!h) return;
  const v = text.replace(/\s*\n\s*/g, ' ').trim();                       // a one-line field: keep the note's lines as spaces
  if ((h.notes || '') !== v) { h.notes = v; touch(h); save(); }
};
/** Close one card's options in place: no re-render, so a click that lands under the pointer still reaches its target. */
function closeMore(id) {
  ui.habMore.delete(id);
  const card = [...document.querySelectorAll('.hab[data-id]')].find(c => c.dataset.id === id); if (!card) return;
  card.querySelector('.hab-more')?.remove();
  const b = card.querySelector('[data-act="habit.more"]'); if (b) { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); }
}
// one listener each for the whole tab: a press outside an open card closes its options; Escape closes them
// (capture phase, so it runs before the modal stack's own Escape; not while a note field or a window is open)
addEventListener('pointerdown', e => {
  for (const id of [...ui.habMore]) {
    const card = [...document.querySelectorAll('.hab[data-id]')].find(c => c.dataset.id === id);
    if (!card || !card.contains(e.target)) closeMore(id);
  }
}, true);
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !ui.habMore.size || e.target.closest?.('.hab-notes') || document.getElementById('modal-root')?.children.length) return;
  [...ui.habMore].forEach(closeMore);
}, true);

/** Today's habits as a ring: done against what is due (a frozen habit is not due). */
function todayRing() {
  const t = today(), due = E.habitsDue(t), done = due.filter(h => h.history[t] === 'done').length, left = due.length - done;
  const all = due.length > 0 && !left, rest = E.isRest(t), p = due.length ? done / due.length : 0;
  // drawn from where it last stood (or from empty as the tab comes in), then run to today's share in mount()
  const from = ui.entering || ringWas == null ? 0 : ringWas;
  return `<div class="hab-ring ${all ? 'all' : ''}" role="img" aria-label="${done} of ${due.length} habits done today">
      <svg viewBox="0 0 128 128" aria-hidden="true"><defs><linearGradient id="hrg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="oklch(from var(--accent) .68 .24 calc(h + 85))"/><stop offset=".45" stop-color="var(--accent)"/><stop offset="1" stop-color="oklch(from var(--accent) calc(l + .05) c h)"/></linearGradient></defs><circle cx="64" cy="64" r="58" class="ring-track" stroke-width="8"/>
        <circle cx="64" cy="64" r="58" class="hr-arc ${!p && !from ? 'empty' : ''}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="${(1 - from).toFixed(4)}" data-to="${(1 - p).toFixed(4)}" data-p="${p}" transform="rotate(-90 64 64)"/></svg>
      <div class="hab-ring-in"><b class="num">${done}<small>/${due.length}</small></b><span>${rest ? 'rest day' : !due.length ? 'none due' : all ? 'all done' : `${left} left`}</span></div>
    </div>`;
}

function openHabit(h) {
  const isNew = !h;
  const cur = h || { name: '', emoji: '', difficulty: 'easy', schedule: { type: 'daily' }, color: COLORS[S().habits.length % COLORS.length], startDate: today() };
  let group = E.groupOf(cur), diff = cur.difficulty, sch = JSON.parse(JSON.stringify(cur.schedule || { type: 'daily' })), color = cur.color;
  const body = () => `
    <div class="field"><label>When</label><div data-g="grp">${swHtml(segHtml('habit.grp', E.HABIT_GROUPS, group), 'habit-grp')}</div></div>
    <div class="field"><label>Difficulty</label><div data-g="diff">${swHtml(segHtml('habit.diff', Object.keys(E.HABIT_DIFF).map(k => [k, E.HABIT_DIFF[k].label]), diff), 'habit-diff')}</div>
      <div class="hint">${E.HABIT_DIFF[diff].label}: +${E.HABIT_DIFF[diff].gain} XP per check-off, -${E.HABIT_DIFF[diff].loss} for a miss. ${E.HABIT_DIFF[diff].days} days to master this habit</div></div>
    <div class="field"><label>Schedule</label><div data-g="sch">${swHtml(segHtml('habit.sch', [['daily', 'Every day'], ['interval', 'Every N days'], ['weekdays', 'Chosen weekdays']], sch.type), 'habit-sch')}</div>
      ${sch.type === 'interval' ? `<div class="row" style="margin-top:8px"><span>Every</span><input class="input" type="number" min="2" max="60" id="hab-every" value="${sch.every || 2}" style="width:84px"><span>days, counted from the start date</span></div>` : ''}
      ${sch.type === 'weekdays' ? `<div class="dow" data-g="dow" style="--hc:${safeColor(color)}">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" class="${(sch.days || []).includes(d) ? 'on' : ''}" data-v="${d}" aria-pressed="${(sch.days || []).includes(d)}">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][d]}</button>`).join('')}</div>` : ''}</div>
    <div class="field"><label>Colour</label><div class="swatches" data-g="color">${COLORS.map(c => `<button type="button" class="swatch sm ${c === color ? 'on' : ''}" style="background:${c};color:${c}" data-v="${c}" aria-label="${c}"></button>`).join('')}</div></div>`;
  openModal({
    title: isNew ? 'New habit' : 'Edit habit', submit: isNew ? 'Add habit' : 'Save',
    left: isNew ? '' : `<button type="button" class="btn danger" data-act="habit.delete" data-id="${esc(h.id)}">${icon('trash')} Delete</button>`,
    body: `<div class="act-ed">
      <div class="act-id">
        <div class="field"><label>Icon</label><input class="input" name="emoji" value="${esc(cur.emoji || '')}" maxlength="4" style="text-align:center;font-size:20px"></div>
        <div class="field"><label>Habit</label><input class="input" name="name" value="${esc(cur.name)}" maxlength="60" required autofocus placeholder="e.g. Read 10 pages"></div></div>
      <div id="hab-dyn" class="col" style="gap:16px">${body()}</div>
      <div class="form-row"><div class="field"><label>Counts from</label><input class="input" type="date" name="startDate" value="${esc(cur.startDate || today())}" max="${today()}"></div>
        <div class="field"><label>Level XP when done (at level 1)</label><input class="input" type="number" name="lvXp" min="0" max="500" step="5" value="${cur.lvXp || 0}">
          <div class="hint">At 0, this habit still earns day XP but adds no level XP. Set a number and it adds that much level XP every time you complete it, on top of the day XP.</div></div></div></div>`,
    onMount: el => {
      const dyn = el.querySelector('#hab-dyn');
      dyn.addEventListener('click', e => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        const g = b.closest('[data-g]').dataset.g, v = b.dataset.v;
        if (g === 'grp') group = v;
        if (g === 'diff') diff = v;
        if (g === 'color') color = v;
        if (g === 'sch') sch = v === 'interval' ? { type: v, every: sch.every || 2 } : v === 'weekdays' ? { type: v, days: sch.days || [1, 2, 3, 4, 5] } : { type: 'daily' };
        if (g === 'dow') { const d = +v, set = new Set(sch.days || []); set.has(d) ? set.delete(d) : set.add(d); sch.days = [...set]; }
        redrawSegs(dyn, body());
      });
      dyn.addEventListener('input', e => { if (e.target.id === 'hab-every') sch.every = clamp(parseInt(e.target.value) || 2, 2, 60); });
    },
    onSubmit: d => {
      const name = d.name.trim(); if (!name) return false;
      const fields = { name, emoji: d.emoji.trim(), difficulty: diff, group, schedule: sch, color, startDate: d.startDate || today(), lvXp: clamp(parseInt(d.lvXp) || 0, 0, 500) };
      if (isNew) S().habits.push(touch({ id: uid(), ...fields, history: {} }));
      else {
        const cur = S().habits.find(x => x.id === h.id);
        if (!cur) { toast('That habit was deleted on another device', '', { kind: 'bad' }); return; }
        Object.assign(cur, fields); touch(cur);
      }
      E.invalidate(); save();
    }
  });
}

export default {
  // the newest weeks are on the right: start there when the map has to scroll
  mount(root) {
    root.querySelectorAll('.heat').forEach(el => { el.scrollLeft = el.scrollWidth; });
    // the ring runs from where it stood to today's share; in from empty as the tab comes in
    const arc = root.querySelector('.hr-arc');
    if (arc) {
      ringWas = +arc.dataset.p;
      if (arc.getAttribute('stroke-dashoffset') !== arc.dataset.to) {
        void getComputedStyle(arc).strokeDashoffset;          // settle the start, so the change below is a transition
        arc.classList.remove('empty'); arc.style.strokeDashoffset = arc.dataset.to;
      }
    }
    // drag a habit to reorder it inside its own section
    const lists = root.querySelector('#hab-lists');
    if (lists) lists.addEventListener('click', e => {
      // a press on the card (not a button, field, link or the map or notes) opens its options
      const card = e.target.closest('.hab[data-id]');
      if (!card || e.target.closest('button, input, textarea, select, a, label, [data-act], .hab-notes, .hab-map') || ui.habMore.has(card.dataset.id)) return;
      ui.habMore.add(card.dataset.id); refresh();
    });
    if (lists) lists.addEventListener('keydown', e => {
      const inp = e.target.closest?.('.hab-notes input'); if (!inp) return;
      const id = inp.dataset.id;
      if (e.key === 'Enter') { e.preventDefault(); saveNote(id, inp.value); ui.habNotes.delete(id); refresh(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); inp.value = S().habits.find(x => x.id === id)?.notes || ''; ui.habNotes.delete(id); refresh(); }
    });
    if (lists) makeSortable(lists, {
      item: '.hab', container: '.habs', zone: '.hab-grp', group: true,
      onDrop({ el, to }) {
        const st = S();                                   // read fresh on drop, never held across the drag
        const h = st.habits.find(x => x.id === el.dataset.id), key = to.closest('.hab-grp').dataset.group;
        if (h && E.groupOf(h) !== key) { h.group = key; touch(h); }
        st.habits = reorderWithin(st.habits, [...to.querySelectorAll(':scope > .hab')].map(x => x.dataset.id));
        E.invalidate(); save();
      }
    });
    if (ui.habScroll) {
      root.querySelector(`[data-group="${ui.habScroll}"]`)?.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.motion === 'off' ? 'auto' : 'smooth' });
      ui.habScroll = null;
    }
  },
  render() {
    const st = S(), t = today();
    const iced = E.isRest(t) ? [] : st.habits.filter(h => E.isHabitDueOn(h, t) && h.history[t] === 'rest');
    const isDone = h => h.history[t] === 'done';
    // inside a group: to do, frozen today, not due today, then done (a done habit sinks out of the way)
    const band = h => isDone(h) ? 3 : iced.includes(h) ? 1 : E.isHabitDueOn(h, t) ? 0 : 2;
    const group = key => st.habits.filter(h => E.groupOf(h) === key).map((h, i) => [h, i]).sort((x, y) => band(x[0]) - band(y[0]) || x[1] - y[1]).map(x => x[0]);
    const allDone = E.habitsDue(t).length > 0 && !E.habitsDue(t).some(h => !isDone(h));
    const section = ([key, label]) => {
      const hs = group(key), total = hs.filter(h => (E.isHabitDueOn(h, t) && h.history[t] !== 'rest') || isDone(h)).length;
      return `<section class="hab-grp${hs.length ? '' : ' is-empty'}" data-group="${key}"><div class="hab-sec-row"><span class="eyebrow hab-sec">${label}</span><span class="hab-cnt">${hs.filter(isDone).length}/${total}</span></div>
        <div class="habs">${hs.map(h => habitHtml(h, E.isHabitDueOn(h, t))).join('')}</div></section>`;
    };
    if (!st.habits.length) return `<div class="view-h"><h2>Habits</h2></div>
      <div class="card empty" style="padding:48px 16px">No habits yet. Start with one or two you can actually keep.<br><button class="btn primary" data-act="habit.new">${icon('plus')} Add a habit</button></div>`;
    return `<div class="view-h"><h2>Habits</h2><button class="btn sm primary" data-act="habit.new">${icon('plus')} Habit</button></div>
      <section class="card hab-top" style="margin:0 0 var(--gap)">
        <div class="card-h hab-top-h"><span class="eyebrow">Habit map · all habits · last ${WEEKS} weeks</span>
          <span class="heat-legend tiny dim">none <i class="hc"></i><i class="hc" style="background:color-mix(in srgb, var(--accent) 45%, var(--card-3))"></i><i class="hc full" style="background:var(--accent)"></i> all · <i class="hc rest"></i> rest</span></div>
        <div class="card-h hab-today-h"><span class="eyebrow">Today</span></div>
        <div class="hab-top-map">${overallMap()}</div>
        <div class="hab-today">${todayRing()}</div></section>
      <div id="hab-lists">
        ${allDone ? `<div class="card empty hab-clear">${icon('check')} Every habit due today is done.</div>` : ''}
        ${E.HABIT_GROUPS.map(section).join('')}
      </div>`;
  }
};

registerActions({
  'habit.new': () => openHabit(null),
  'habit.edit': d => { const h = S().habits.find(x => x.id === d.id); if (h) openHabit(h); },
  'habit.notes': d => { ui.habNotes.has(d.id) ? ui.habNotes.delete(d.id) : ui.habNotes.add(d.id); refresh(); },
  'habit.noteSave': (d, e, el) => saveNote(d.id, el.value),
  'habit.noteDone': (d, e, el) => { saveNote(d.id, el.closest('.hab-notes').querySelector('input').value); ui.habNotes.delete(d.id); refresh(); },
  'habit.freeze': d => {
    const h = S().habits.find(x => x.id === d.id); if (!h) return;
    if (h.history[today()] === 'rest') { E.unfreezeHabit(h.id); toast('Unfrozen', `${h.name} is due today again.`, { ms: 3000 }); return; }
    openModal({
      title: `Freeze ${E.label(h)} for today`, submit: 'Freeze today',
      body: `<div class="act-ed"><div class="field"><label for="frz-why">Reason</label>
          <input class="input" id="frz-why" name="reason" maxlength="200" required autofocus placeholder="e.g. Down with a cold"></div>
          <div class="row wrap frz-chips">${FREEZE_WHY.map(w => `<button type="button" class="pill" data-why="${esc(w)}">${esc(w)}</button>`).join('')}</div></div>`,
      onMount: el => el.querySelector('.frz-chips').addEventListener('click', e => {
        const b = e.target.closest('[data-why]'); if (!b) return;
        const inp = el.querySelector('#frz-why'); inp.value = b.dataset.why; inp.focus();
      }),
      onSubmit: f => {
        const why = (f.reason || '').trim(); if (!why) return false;
        E.freezeHabit(h.id, why);
        toast('Frozen for today', `${h.name}: your streak holds.`, { kind: 'good', ms: 3500 });
      }
    });
  },
  'habit.more': d => { ui.habMore.has(d.id) ? ui.habMore.delete(d.id) : ui.habMore.add(d.id); refresh(); },
  'habit.map': d => { ui.habOpen.has(d.id) ? ui.habOpen.delete(d.id) : ui.habOpen.add(d.id); refresh(); },
  'habit.delete': async d => {
    const h = S().habits.find(x => x.id === d.id); if (!h) return;
    if (!(await confirmDialog({ title: `Delete “${h.name}”?`, body: 'Its history, streak and XP go with it.', ok: 'Delete', danger: true }))) return;
    const st = S();                          // the state may have been replaced while the dialog was open
    st.habits = st.habits.filter(x => x.id !== h.id); tombstone(h.id);
    closeModal(); E.invalidate(); save();
  }
});
