/* ISLAND: the assistant orb and the thin bar under the top bar, on every tab, and the timer window that grows out of it.

   One orb, mounted once in index.html (outside the re-rendered view and the re-rendered top bar). It rests on the empty
   `.orb-slot` the top bar leaves for it, and travels into the island's left end when the island opens. The island has two
   modes: the assistant speaking (a sentence, "Start it" when it names a task) and a timer running (what and for how long).
   The focus window (#focus) is clipped to the island's rectangle and grows to full size; hiding it springs back.

   The island is Home only. On every other tab the orb stays in the top bar, and while a timer runs a small time readout sits
   beside it (`.orb-time`); the timer window grows from that readout instead. */
import { S, saveQuiet } from './store.js';
import * as E from './engine.js';
import { esc, fmtTimer, fmtClock, safeColor, today } from './util.js';
import { icon } from './icons.js';
import { registerActions, runAction, modalOpen } from './ui.js';
import * as fx from './fx.js';
import * as Orb from './orb.js';
import { messages, msgLifeMs, quiet } from './assistant.js';
import { markOffered, reviewOffer } from './reviewcalc.js';
import { ui } from './bus.js';

const $ = id => document.getElementById(id);
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';      // the island opening, and the timer window growing out of it
const SPR = Orb.springEase();                       // shared with the Home switch (--spring)
const HIDE = Orb.springEase(0.38, 48, 700, 60);     // the timer window going back: stiffer, still overdamped, settles in 380ms
const MIN_W = 280, MAX_W = 720, WIDE_MAX = 960;
const ORB_SCALE = 0.78;           // on the island, so its glow clears the rounded border
const WORD_MS = 40, WORD_IN = 220;

let msg = null, said = 0, msgId = 0, hideT = 0;
/* scrolled past SCROLL_PAST: the island folds to its small floating window (`hid`, the compact look) for every mode; back up above SCROLL_BACK it opens fully again */
const SCROLL_PAST = 24, SCROLL_BACK = 16;
let hid = false;
/* off Home: the island opens only on the orb's click (`opened`); a message that would pop up by itself waits in `held` */
let opened = false, held = null;
/* a notification (ui.js toast): said by the island on every tab, one after another; `noteQ` waits while a window covers the island */
let note = null, noteQ = [], noteN = 0, noteT = 0, noteLeft = 0, noteAt = 0, notePaused = false;

const running = () => E.runningActivity();
/* while a timer runs, messages and notices queue (newest few) and wait for the orb or island; `play` is set when he asks to see them, one after another */
const MAX_Q = 3;
let msgQ = [], play = false;
const hold = () => !!running() && !play;
const queued = () => !!(held || msgQ.length || noteQ.length);
const onHome = () => ui.tab === 'home';
const onTrack = () => ui.tab === 'track';   // Track: the running activity opens the island by itself (no ribbon); messages still wait for the orb
const mode = () => (note ? 'note' : onHome() ? (msg ? 'msg' : running() ? 'run' : '') : opened && msg ? 'msg' : onTrack() && running() ? 'run' : '');
/* on Track the island shows the running timer only while no message is dropped down: then the top-bar time is hidden, otherwise it shows */
const timerInIsland = () => onTrack() && mode() === 'run';
const words = t => t.split(' ').map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' ');

/** What the island shows is a function of: the message, or the running timer. */
function box(m, a) {
  if (m === 'note') return `<span class="sr">${esc(note.title)}. ${esc(note.body)}</span><div class="isl-note" aria-hidden="true"><b class="isl-nt ${note.kind}">${esc(note.title)}</b>${note.body ? `<p class="isl-txt">${words(note.body)}</p>` : ''}</div>${note.buttons.map((b, i) => `<button class="isl-go" data-nb="${i}">${esc(b.label)}</button>`).join('')}`;
  if (m === 'msg') {
    return `<span class="sr">${esc(msg.text)}</span><p class="isl-txt" aria-hidden="true">${words(msg.text)}</p>
      ${msg.card || msg.review ? `<button class="isl-go" data-act="island.go">Start it</button>` : ''}
      <button class="isl-x" data-act="island.dismiss" aria-label="Dismiss the message">${icon('x')}</button>`;
  }
  if (onTrack()) return `<span class="isl-n" aria-hidden="true" style="--c:${safeColor(a.color)}"><b>${esc(a.name)}</b></span><b class="isl-c" aria-hidden="true">${fmtTimer(Date.now() - a.lastStart)}</b><button class="isl-go" data-act="track.stop">Stop</button>`;
  const task = E.runningTaskName(a);
  return `<span class="isl-n" aria-hidden="true" style="--c:${safeColor(a.color)}"><b>${esc(task || a.name)}</b></span><b class="isl-c" aria-hidden="true">${fmtTimer(Date.now() - a.lastStart)}</b>`;      // the task (or activity) at the top of the page, then the time; Stop is in the timer window
}

/** Bring the island in line with the state: call after anything that could change what is running or said. */
export function sync() {
  const w = $('islw'), isl = $('isl');
  if (!w || !isl) return;
  if (onHome()) opened = false;
  if (running()) {   // a timer started with a task message up or queued: that message is dismissed, quietly
    if (msg?.card) msg = null;
    if (held?.card) held = null;
    msgQ = quiet(msgQ, true);
  }
  if (msg && msg.review && mode() === 'msg' && !msg.offered) { msg.offered = true; markOffered(msg.review, msg.rkey); saveQuiet(); }   // stamped once it is actually shown
  readout();
  Orb.setAccent(getComputedStyle(document.documentElement).getPropertyValue('--accent'));
  Orb.setAnimated(animates());   // motion can change without the accent changing
  const m = mode(), a = running();
  const key = m === 'note' ? 'n' + note.id : m === 'msg' ? 'm' + msg.id : m === 'run' ? `r${a.id}|${a.runCardId || ''}|${a.runTaskId || ''}|${a.runBlk || ''}|${onTrack()}` : '';
  if (key !== w.dataset.key) {
    w.dataset.key = key;
    Orb.setMood('');
    isl.querySelector('.isl-in')?.remove();
    if (m) {
      const el = document.createElement('div');
      el.className = 'isl-in';
      el.innerHTML = box(m, a);
      isl.append(el);
      if (m === 'run') Orb.setMood('run');
      if (m === 'msg') { const n = msg.text.split(' ').length; Orb.speak(n, WORD_MS, WORD_IN); arm((n - 1) * WORD_MS + WORD_IN); }   // the orb speaks while the words arrive
      if (m === 'note') Orb.speak((note.body || note.title).split(' ').length, WORD_MS, WORD_IN);
    }
  }
  if (!onHome()) Orb.setMood(a ? 'run' : '');                                  // the time sits in the top bar: the orb breathes beside it
  w.dataset.mode = m;
  const run = m === 'run', was = w.classList.contains('open'), shown = !!m;
  isl.classList.toggle('run', run);
  isl.classList.toggle('note', m === 'note');
  if (run) { const task = E.runningTaskName(a); isl.dataset.act = 'focus.show'; isl.tabIndex = 0; isl.setAttribute('aria-label', `Timer running: ${a.name}${task ? `, ${task}` : ''}. Open the timer window`); }
  else { delete isl.dataset.act; isl.tabIndex = -1; isl.setAttribute('aria-label', 'Assistant'); }
  w.classList.toggle('open', shown);
  w.classList.toggle('over', !onHome() && !run);                               // off Home it overlays the page below the bar, except the running timer on Track, which pushes the page down
  $('orb')?.setAttribute('aria-expanded', String(shown));
  fit(was !== shown || !was);
  if (was !== shown) place(shown ? 'open' : 'close'); else place('keep');
}
/* ── the island's width: it fits what it holds (280 to 720px) and grows or shrinks to it; scrolled down, any open island is its small window ──
   Measured with the width left to the content, then set as a number so CSS can transition it. */
let compact = false;
const wantCompact = () => hid && !!$('islw')?.classList.contains('open');
const COMPACT_MAX = 400;          // a folded message or notice: one line, at most this wide
const NAME_MS = 120;              // the name fades out before the island narrows, and in after it has grown back
let nameT = 0, faded = false;
function fit(instant) {
  const isl = $('isl'); if (!isl) return;
  const c = wantCompact(), anim = !instant && animates(), folded = c && ['msg', 'note'].includes($('islw').dataset.mode);
  clearTimeout(nameT);
  if (c && c !== compact && anim && !faded) {                         // compacting: the name goes first, then the width
    faded = true; isl.classList.add('name-off'); nameT = setTimeout(() => fit(false), NAME_MS); return;
  }
  faded = false;
  const flip = c !== compact; compact = c;
  isl.classList.toggle('compact', c);
  if (c || !flip || !anim) isl.classList.toggle('name-off', c);
  else nameT = setTimeout(() => isl.classList.remove('name-off'), 260);   // growing: the name returns once the width is there
  const prev = isl.dataset.w, z = fx.zoom();
  isl.classList.remove('nogo');
  const cap = folded ? COMPACT_MAX : Math.min(WIDE_MAX, Math.max(MAX_W, isl.parentElement.getBoundingClientRect().width / z));   // a long line widens the island first, up to WIDE_MAX or the room the page has
  // a cap lower than the island's current width would clamp it at once (max-width is not transitioned): keep the old width's room while it animates
  isl.style.setProperty('--isl-cap', (anim && prev ? Math.max(cap, +prev) : cap) + 'px');
  isl.style.transition = 'none'; isl.style.width = 'max-content';
  let natural = isl.getBoundingClientRect().width / z;
  if (folded && natural > COMPACT_MAX && isl.querySelector('.isl-go')) {   // the action stays only if the whole line fits
    isl.classList.add('nogo'); natural = isl.getBoundingClientRect().width / z;
  }
  const w = Math.round(Math.min(cap, Math.max(c ? 0 : MIN_W, natural)));
  isl.style.width = (instant || !prev || !animates() ? w : +prev) + 'px';   // start from where it is, unless it is just appearing
  void isl.offsetWidth; isl.style.transition = '';
  isl.style.width = w + 'px'; isl.dataset.w = w;
  if (!instant && animates() && (flip || +prev !== w)) follow(300);
}
/** The orb rides the island's left end while the island changes width (it is drawn from the live slot, so no transition of its own). */
let followT = 0;
export function follow(ms) {
  followT = performance.now() + ms;
  const step = () => { place('snap'); if (performance.now() < followT) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
/** Once a second: only the running time moves. */
/** A review that falls due while the app is open (the boot check only sees what was due at load): offered once, checked every 20 s. */
let rvAt = 0;
function offerReview() {
  if (Date.now() - rvAt < 20000) return;
  rvAt = Date.now();
  if (msg || held || msgQ.some(m => m.review) || !S().profile.onboarded) return;
  if (reviewOffer({ date: today(), min: E.nowMinutes() }, '')) say(true);
}
export function tick() {
  offerReview();
  if (!running() && !play && !msg && !note && msgQ.length) { if (onHome()) startPlay(); else { held = msgQ.pop(); msgQ.length = 0; Orb.pulse(); } }   // the timer stopped: queued messages show as normal
  pump();                                                                  // a notice waiting on a window goes up once the window is shut
  const a = running();
  document.querySelectorAll('#isl .isl-c, #top .orb-time b').forEach(c => { if (a) c.textContent = fmtTimer(Date.now() - a.lastStart); });
  if ((!!a && !onHome() && !timerInIsland()) !== !!document.querySelector('#top .orb-time')) readout();
  if (mode() !== ($('islw')?.dataset.mode || '')) sync();                 // a timer started or stopped without a redraw
}
const animates = () => fx.motion() !== 'off';

/** The time beside the orb in the top bar: there while a timer runs on any tab but Home. The bar is redrawn from scratch, so this puts it back. */
export function readout() {
  const slot = document.querySelector('#top .orb-slot'); if (!slot) return;
  const a = running(), t = slot.querySelector('.orb-time');
  if (!a || onHome() || timerInIsland()) { t?.remove(); return; }   // on Track the island carries the time, but only while it shows the running timer
  const task = E.runningTaskName(a), label = `Timer running: ${a.name}${task ? `, ${task}` : ''}. Open the timer window`;
  if (!t) slot.insertAdjacentHTML('beforeend', `<button type="button" class="orb-time" data-act="focus.show" aria-label="${esc(label)}"><b>${fmtTimer(Date.now() - a.lastStart)}</b></button>`);
  else if (t.getAttribute('aria-label') !== label) t.setAttribute('aria-label', label);
}

/* ── placing the one orb: the top bar's slot when quiet, the island's left end when it speaks ──
   Both rects are measured in screen pixels, and the page is drawn at a CSS zoom, so the offset is divided by it. */
export function place(how = 'keep') {
  const orb = $('orb'), stack = $('topstack'), open = $('islw')?.classList.contains('open');
  const slot = open ? document.querySelector('#isl .isl-orb') : document.querySelector('#top .orb-slot');
  if (!orb || !stack || !slot) return;
  const r = slot.getBoundingClientRect(), m = stack.getBoundingClientRect(), z = fx.zoom();
  const tf = `translate(${((r.left - m.left + r.width / 2) / z).toFixed(1)}px, ${((r.top - m.top + r.height / 2) / z).toFixed(1)}px) scale(${open ? ORB_SCALE : 1})`;
  if (how === 'keep' && tf === orb.dataset.tf) return;
  const snap = how === 'keep' || how === 'snap';
  orb.classList.toggle('close', how === 'close');
  orb.classList.toggle('snap', snap);
  orb.style.transform = tf; orb.dataset.tf = tf;
  if (snap) { void orb.offsetHeight; orb.classList.remove('snap'); }
}

/* ── what the assistant says ── */
/** Null when nothing may be said now (every message offers a task while a timer runs). */
function fresh() {
  const all = messages();
  if (!all.length) return { text: 'You are all caught up. Nothing needs you right now.', card: null, id: ++msgId };
  const list = quiet(all, !!running());
  if (!list.length) return null;
  const rv = list.find(m => m.review);
  if (rv) return { ...rv, id: ++msgId };           // a due review is said first, whatever the rotation is at
  return { ...list[said++ % list.length], id: ++msgId };
}
/** `auto`: the message would pop up by itself. Off Home it waits for the orb's click, and the orb pulses once. */
function say(auto = false) {
  const next = fresh();
  if (!next) return;
  if (next.review && (msgQ.some(m => m.review === next.review && m.rkey === next.rkey) || (held && held.rkey === next.rkey))) return;
  put(next, auto);
}
/** Show or queue one message: queued while a timer runs, held off Home with an orb pulse, shown on Home. */
function put(next, auto) {
  if (auto && hold()) { msgQ.push(next); if (msgQ.length > MAX_Q) msgQ.shift(); Orb.pulse(); return; }
  if (auto && !onHome()) { held = next; Orb.pulse(); return; }
  msg = next; held = null;
  sync();
}
/** A line the app says by itself at a set time (a campaign deadline closing): the same path as an automatic message, with the words given. */
export function speak({ text, card = null }) { put({ text, card, id: ++msgId }, true); }
/* ── notifications: the island says them on every tab; each lasts about 5s (3s and 40ms a character, 9s at most); hover holds it, a click ends it ── */
const covered = () => modalOpen() || !!$('focus')?.classList.contains('shown');
/** A notice from ui.js toast(): queued behind the one showing. */
function notice(d) { noteQ.push({ ...d, id: ++noteN }); if (noteQ.length > MAX_Q) noteQ.shift(); if (hold() && !d.now) Orb.pulse(); pump(); }
/** Shows the next notice when none is up and nothing covers the island. Returns whether it did. */
function pump() {
  if (note || !noteQ.length || covered()) return false;
  const i = hold() ? noteQ.findIndex(x => x.now) : 0;   // a timer runs: only a Pomodoro reminder (now) breaks through
  if (i < 0) return false;
  note = noteQ.splice(i, 1)[0]; noteLeft = Math.min(9000, 3000 + 40 * (note.title + note.body).length); notePaused = false;
  startNoteT(); if (hid) pauseNote(); sync(); return true;
}
function startNoteT() { clearTimeout(noteT); noteAt = Date.now(); noteT = setTimeout(endNote, noteLeft); }
function pauseNote() { if (!note || notePaused) return; notePaused = true; clearTimeout(noteT); noteLeft -= Date.now() - noteAt; }
function resumeNote() { if (!note || !notePaused || hid) return; notePaused = false; startNoteT(); }   // folded: the countdown stays paused
/** The island goes back to what it was (closed, the timer, or Home's message): mode() works that out, so nothing is kept. */
function endNote() { if (!note) return; clearTimeout(noteT); note = null; if (!pump()) advance(); sync(); }
/** Shows the next queued item while he has asked to see them; the play ends when none is left, and the timer comes back. */
function advance() {
  if (!play || note || msg) return;
  if (pump()) return;
  if (msgQ.length) { msg = msgQ.shift(); opened = !onHome(); return sync(); }
  play = false; opened = false; sync();
}
/** The orb or island is clicked while items wait: they show one after another, then the timer. */
function startPlay() {
  play = true;
  if (held) { msgQ.unshift(held); held = null; }
  if (msg && !onHome() && !opened) { msgQ.unshift(msg); msg = null; }   // a message kept out of sight off Home joins the queue
  advance();
}

/** Off Home: the island shuts and the orb goes back to the bar. `snap` moves the orb at once, so a window's flight starts from the bar. */
function collapse(snap = false) {
  if (!opened) return;
  if (play) { play = false; if (msg) { msgQ.unshift(msg); msg = null; } }   // shut mid-play: what was not read waits again
  opened = false; sync();
  if (snap) place('snap');
}
const dismiss = () => { clearTimeout(lifeT); msg = null; opened = false; advance(); sync(); };
/** Folds the island to its small window (true) or opens it fully again (false), keeping its message or notice; a message's life and a notice's countdown stop while folded. */
function setHid(v) {
  if (hid === v) return;
  hid = v;
  if (v) { pauseNote(); if (mode() === 'msg') clearTimeout(lifeT); }
  else { resumeNote(); if (mode() === 'msg') arm(); }
  sync();
}
/** A message with no Start it button fades after msgLifeMs once its last word is in; hovering or focusing it holds it. Holds no state reference: only the message id. */
let lifeT = 0;
function arm(lead = 0) {
  clearTimeout(lifeT);
  if (hid) return;                                            // folded: the life waits until it opens
  const life = msgLifeMs(msg), id = msg && msg.id;
  if (life != null) lifeT = setTimeout(() => { if (msg && msg.id === id) dismiss(); }, lead + life);
}

/* ── the timer window: grows out of the island, springs back into it ── */
const FULL = 'inset(0px 0px 0px 0px round 0px)';
/** The island's rectangle as a clip-path on the layer (which covers the screen). Screen pixels divided by the zoom. */
function islInset(L) {
  const o = origin(), r = o.getBoundingClientRect(), b = L.getBoundingClientRect(), z = fx.zoom(), p = v => (v / z).toFixed(1) + 'px';
  return `inset(${p(r.top - b.top)} ${p(b.right - r.right)} ${p(b.bottom - r.bottom)} ${p(r.left - b.left)} round ${o.id === 'isl' ? 26 : 14}px)`;
}
/** What the timer window grows from: the island on Home, else the time beside the orb in the top bar. */
const origin = () => { const i = $('isl'), r = i?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 && $('islw').classList.contains('open') ? i : document.querySelector('#top .orb-time'); };
const islandOn = () => { const r = origin()?.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && !!running(); };
export function openWindow(L) {
  collapse(true);
  sync();                                                     // the island is in timer mode before the window is measured
  clearTimeout(hideT);
  const fresh = !L.classList.contains('open');
  L.classList.add('open');                                    // shown at its resting state, content still invisible
  L.style.opacity = '';
  if (fx.motion() === 'off' || !islandOn()) { L.style.transition = 'none'; L.style.clipPath = FULL; L.classList.add('shown'); Orb.apply(); return; }
  if (fresh) { L.style.transition = 'none'; L.style.clipPath = islInset(L); void L.offsetHeight; }
  L.style.transition = `clip-path 380ms ${EASE}`;             // from wherever it is (a hide may be half way): transitions, so it can be interrupted
  L.style.clipPath = FULL;
  L.classList.add('shown');
  Orb.apply();
}
export function hideWindow(L, fade = false) {
  const shown = L.classList.contains('shown');
  if (!shown && !(fade && L.classList.contains('open'))) return;
  L.classList.remove('shown');
  Orb.apply();
  clearTimeout(hideT);
  const end = () => { L.classList.remove('open'); L.style.clipPath = ''; L.style.opacity = ''; L.style.transition = ''; };
  if (fx.motion() === 'off') { origin()?.focus({ preventScroll: true }); end(); return; }
  if (fade || !islandOn()) { L.style.transition = 'opacity 160ms ease-out'; L.style.opacity = '0'; hideT = setTimeout(end, 170); $('view')?.focus({ preventScroll: true }); return; }
  L.style.transition = `clip-path ${HIDE.ms}ms ${HIDE.ease}`;
  L.style.clipPath = islInset(L);                             // measured now, wherever the page is scrolled
  hideT = setTimeout(end, HIDE.ms + 40);
  origin()?.focus({ preventScroll: true });
}

registerActions({
  'orb.press': () => {
    if (hid) { const shown = !!mode(); setHid(false); if (shown && !(hold() && queued())) return; }   // folded: the orb opens it where it was
    if (hold() && queued()) return startPlay();   // a timer runs and items wait: they show first
    if (onHome()) return say();
    if (opened) return collapse();
    const next = held || msg || fresh(); if (!next) return;
    msg = next; held = null; opened = true; sync();   // off Home: the latest message drops down
  },
  'island.dismiss': dismiss,
  'island.go': () => {
    const id = msg && msg.card, f = id && E.findCard(id), rv = msg && msg.review ? { scale: msg.review, key: msg.rkey } : null;
    msg = null; opened = false;
    if (rv) runAction('review.start', rv);
    else if (f && f.col !== 'done') runAction('lock.in', { card: id });
    advance(); sync();
  }
});

/** Once, after boot. */
export function mount() {
  const root = document.documentElement;
  root.style.setProperty('--spring', SPR.ease);
  root.style.setProperty('--spring-ms', SPR.ms + 'ms');
  Orb.start(animates());
  hid = scrollY > SCROLL_PAST;
  sync();
  place('snap');
  // the bar's height, for anything that sticks below it (shared by every view)
  // --cx: how far the bar's middle sits right of the window's middle (the sidebar), so the orb, island and campaign strip can sit on the window's own centre
  const measure = () => { const r = $('topstack').getBoundingClientRect();
    root.style.setProperty('--cx', (((r.left + r.width / 2) - innerWidth / 2) / fx.zoom()).toFixed(2) + 'px');
    root.style.setProperty('--topstack-h', $('topstack').offsetHeight + 'px'); place('keep'); };
  new ResizeObserver(measure).observe($('topstack'));
  addEventListener('resize', () => { fit(true); place('keep'); });
  let scrollRaf = 0;   // scroll folds the island to its small window (once a frame); back near the top it opens fully again
  addEventListener('scroll', () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; const v = scrollY > (hid ? SCROLL_BACK : SCROLL_PAST); if (v !== hid) setHid(v); });
  }, { passive: true });
  document.addEventListener('pointerdown', e => { if (opened && !e.target.closest('#islw, #orb')) collapse(); });   // a click outside shuts it
  document.addEventListener('window:open', () => collapse(true));      // a window opens from the bar: the island shuts first
  const isl = $('isl');
  isl.addEventListener('pointerenter', () => { clearTimeout(lifeT); pauseNote(); });
  isl.addEventListener('focusin', () => clearTimeout(lifeT));
  isl.addEventListener('pointerleave', () => { resumeNote(); if (!isl.matches(':focus-within')) arm(); });
  isl.addEventListener('click', e => {
    if (hold() && queued() && !e.target.closest('button')) { e.stopPropagation(); return startPlay(); }   // the island's timer click waits while items are queued
    if (hid && mode() !== 'run' && !e.target.closest('button')) return setHid(false);   // folded: a click on the small window opens it fully
    if (!note) return;                                        // a notice: its button runs, then it ends; a click anywhere ends it
    const b = e.target.closest('[data-nb]');
    if (b) note.buttons[+b.dataset.nb].run();
    endNote();
  });
  document.addEventListener('notice', e => {   // ui.js toast() hands notifications over; an error while a timer runs stays a plain toast, shown at once
    if (e.detail.kind === 'bad' && running()) return;
    e.preventDefault(); notice(e.detail);
  });
  isl.addEventListener('focusout', () => { if (!isl.matches(':hover')) arm(); });
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;                           // a dialog took the Escape
    if (e.key === 'Escape' && $('focus').classList.contains('shown') && !modalOpen()) { e.preventDefault(); runAction('focus.hide'); }
    else if (e.key === 'Escape' && opened) collapse();
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === $('isl') && e.target.classList.contains('run')) { e.preventDefault(); e.target.click(); }
  });
  // one message, a moment after the app opens
  setTimeout(() => { if (!msg && !$('focus').classList.contains('shown') && S().profile.onboarded && messages().length) say(true); }, 1500);
}
