/* QUICK NOTES: a pad under the Level bar and a window in Review. Notes are { id, t, at, ed?, del? } in S().notes. */
import { S, save } from '../store.js';
import { registerActions, openModal } from '../ui.js';
import { icon } from '../icons.js';
import { esc, uid, today, dateOf, fmtDate, fmtClock } from '../util.js';
import { ui, refresh, go } from '../bus.js';
import * as fx from '../fx.js';

const MAX = 2000;
const live = () => (S().notes || []).filter(n => !n.del).sort((a, b) => b.at - a.at);
const h24 = () => S().settings.clock24 !== false;
const dayOf = n => dateOf(n.at);
const stamp = n => (dayOf(n) === today() ? fmtClock(n.at, h24()) : fmtDate(dayOf(n), { weekday: 'short', day: 'numeric', month: 'short' }));
const row = (n, at) => `<div class="nt-row" data-id="${esc(n.id)}"><span class="nt-t">${esc(n.t)}</span><span class="nt-at">${esc(at)}</span>
  <button type="button" class="nt-x" data-act="notes.del" data-id="${esc(n.id)}" aria-label="Delete this note">${icon('x')}</button></div>`;

let pad = null, modal = null;   // the open popover, or the phone sheet

/** The chip: hangs under the top bar on a computer (#ntab), and sits under the Level bar on a phone. */
export function chipHtml() {
  const c = live().length;
  return `<button type="button" class="nt-chip" data-act="notes.toggle" aria-label="Quick notes" title="Quick notes (J)" aria-expanded="${!!(pad || modal)}">${icon('edit')}<span>Quick notes</span>${c ? `<b class="nt-n">${c}</b>` : ''}</button>`;
}
/** The chip the reader can see (one copy is hidden by CSS at each width). */
const visibleChip = () => [...document.querySelectorAll('.nt-chip')].find(c => c.offsetParent) || null;
function padInner() {
  const l = live().slice(0, 6);
  return `<textarea class="nt-in" rows="2" maxlength="${MAX}" placeholder="Jot it down." aria-label="New note"></textarea>
    ${l.length ? `<div class="nt-list">${l.map(n => row(n, stamp(n))).join('')}</div>` : ''}
    <button type="button" class="nt-all" data-act="notes.all">All notes in Review</button>`;
}

/** The Review window: all notes by day, newest first (the day is the heading, rows show the time). */
export function renderNotes() {
  const l = live(), days = [...new Set(l.map(dayOf))];
  return `<section class="card nt-card" id="review-notes"><div class="card-h"><span class="eyebrow">Quick notes</span></div>
    ${days.length ? days.map(d => `<div class="nt-day"><h4>${esc(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</h4>${l.filter(n => dayOf(n) === d).map(n => row(n, fmtClock(n.at, h24()))).join('')}</div>`).join('') : '<div class="empty">No notes yet. Press J to jot one down.</div>'}</section>`;
}

/* ── the pad ── */
const root = () => pad || (modal && modal.pad);
const isPhone = () => matchMedia('(max-width: 760px)').matches;

function addNote(text) {
  const t = text.trim().slice(0, MAX);
  if (!t) return false;
  const st = S(); (st.notes || (st.notes = [])).push({ id: uid(), t, at: Date.now() });   // written into the live state, then saved
  save(); return true;
}
/** Redraw whatever shows notes: the chip count, the open pad's list, the Review window. */
function sync() {
  const c = live().length;
  for (const chip of document.querySelectorAll('.nt-chip')) { let b = chip.querySelector('.nt-n'); if (!c) b?.remove(); else { if (!b) { b = document.createElement('b'); b.className = 'nt-n'; chip.append(b); } b.textContent = c; } }
  const r = root();
  if (r) { const inp = r.querySelector('.nt-in'), v = inp.value, f = document.activeElement === inp; r.innerHTML = padInner(); const n = r.querySelector('.nt-in'); n.value = v; wire(r); if (f) n.focus(); place(); }
  if (ui.tab === 'review') refresh();
}
function wire(r) {
  const inp = r.querySelector('.nt-in');
  const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 150) + 'px'; };
  inp.addEventListener('input', grow);
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (addNote(inp.value)) { inp.value = ''; sync(); } }
  });
  grow();
}
function place() {
  const chip = visibleChip();
  if (!pad || !chip) return;
  const z = fx.zoom(), r = chip.getBoundingClientRect();
  pad.style.left = Math.max(8, Math.min(r.left / z, innerWidth / z - 348)) + 'px';
  pad.style.top = (r.bottom / z + 8) + 'px';
}
/** Lines the hanging tab's left edge up with the Level bar (the bar moves when the sidebar menu button shows). */
export function align() {
  const tab = document.getElementById('ntab'), lv = document.querySelector('.top-lv'), stack = document.getElementById('topstack');
  if (!tab || !lv || !stack) return;
  tab.style.paddingLeft = ((lv.getBoundingClientRect().left - stack.getBoundingClientRect().left) / fx.zoom()).toFixed(1) + 'px';
}
const setExp = v => document.querySelectorAll('.nt-chip').forEach(c => c.setAttribute('aria-expanded', String(v)));
const onDown = e => { if (pad && !pad.contains(e.target) && !e.target.closest('.nt-chip')) close(); };
const onKey = e => { if (e.key === 'Escape' && pad) { e.preventDefault(); close(); } };

export const isOpen = () => !!(pad || modal);
export function open() {
  if (isOpen()) return;
  if (isPhone()) {   // the house bottom sheet
    const m = openModal({ title: 'Quick notes', cancel: '', orb: false, footer: '', body: `<div class="nt-pad nt-sheet">${padInner()}</div>`,
      onMount: f => wire(f.querySelector('.nt-pad')), onClose: () => { modal = null; setExp(false); } });
    modal = { close: m.close, pad: m.el.querySelector('.nt-pad') }; setExp(true); return;
  }
  pad = document.createElement('div');
  pad.className = 'nt-pad'; pad.setAttribute('role', 'dialog'); pad.setAttribute('aria-label', 'Quick notes');
  pad.innerHTML = padInner(); document.body.appendChild(pad);
  wire(pad); place(); setExp(true);
  document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
  pad.querySelector('.nt-in').focus();
  requestAnimationFrame(() => requestAnimationFrame(() => pad && pad.classList.add('on')));
}
export function close() {
  if (modal) { const m = modal; modal = null; m.close(); return; }
  if (!pad) return;
  const p = pad; pad = null; setExp(false);
  document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey);
  p.classList.remove('on'); p.classList.add('off');
  setTimeout(() => p.remove(), fx.motion() === 'off' ? 0 : 130);
}
export const toggle = () => (isOpen() ? close() : open());
window.addEventListener('resize', () => { align(); place(); });

registerActions({
  'notes.toggle': toggle,
  'notes.all': () => { close(); ui.reviewFold = 'notes'; ui.reviewScroll = 'review-notes'; go('review'); },
  'notes.del': d => {
    const el = document.querySelector(`.nt-row[data-id="${CSS.escape(d.id)}"]`);
    if (el) el.classList.add('gone');
    setTimeout(() => {
      const n = (S().notes || []).find(x => x.id === d.id);          // found by id now, never held across the fade
      if (n) { n.del = Date.now(); n.t = ''; save(); }
      sync();
    }, el && fx.motion() !== 'off' ? 160 : 0);
  }
});
