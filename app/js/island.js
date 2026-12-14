/* ISLAND: the assistant orb and the thin bar under the top bar, on every tab, and the timer window that grows out of it.

   One orb, mounted once in index.html (outside the re-rendered view and the re-rendered top bar). It rests on the empty
   `.orb-slot` the top bar leaves for it, and travels into the island's left end when the island opens. The island has two
   modes: the assistant speaking (a sentence, "Start it" when it names a task) and a timer running (what and for how long).
   The focus window (#focus) is clipped to the island's rectangle and grows to full size; hiding it springs back. */
import { S } from './store.js';
import * as E from './engine.js';
import { esc, fmtTimer } from './util.js';
import { icon } from './icons.js';
import { registerActions, runAction, modalOpen } from './ui.js';
import * as fx from './fx.js';
import * as Orb from './orb.js';
import { messages } from './assistant.js';

const $ = id => document.getElementById(id);
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SPR = Orb.springEase();
const ORB_SCALE = 0.82;           // on the island, so its glow clears the rounded border
const WORD_MS = 40, WORD_IN = 220;

let msg = null, said = 0, msgId = 0, calm = 0, hideT = 0;

const running = () => E.runningActivity();
const mode = () => (msg ? 'msg' : running() ? 'run' : '');
const wave = state => `<span class="wave" data-s="${state}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`;
const words = t => t.split(' ').map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' ');

/** What the island shows is a function of: the message, or the running timer. */
function box(m, a) {
  if (m === 'msg') {
    return `<span class="sr">${esc(msg.text)}</span>${wave('talk')}<p class="isl-txt" aria-hidden="true">${words(msg.text)}</p>
      ${msg.card ? `<button class="isl-go" data-act="island.go">Start it</button>` : ''}
      <button class="isl-x" data-act="island.dismiss" aria-label="Dismiss the message">${icon('x')}</button>`;
  }
  const task = E.runningTaskName(a);
  return `${wave('run')}<span class="isl-t"><b>${esc(a.name)}</b>${task ? ` · ${esc(task)}` : ''}</span>
    <b class="isl-c" aria-hidden="true">${fmtTimer(Date.now() - a.lastStart)}</b>
    <button class="isl-x stop" data-act="island.stop" aria-label="Stop the timer">${icon('x')}</button>`;
}

/** Bring the island in line with the state: call after anything that could change what is running or said. */
export function sync() {
  const w = $('islw'), isl = $('isl');
  if (!w || !isl) return;
  if (Orb.setAccent(getComputedStyle(document.documentElement).getPropertyValue('--accent'))) Orb.setAnimated(animates());
  const m = mode(), a = running();
  const key = m === 'msg' ? 'm' + msg.id : m === 'run' ? `r${a.id}|${a.runCardId || ''}|${a.runTaskId || ''}|${a.runBlk || ''}` : '';
  if (key !== w.dataset.key) {
    w.dataset.key = key;
    clearTimeout(calm);
    isl.querySelector('.isl-in')?.remove();
    if (m) {
      const el = document.createElement('div');
      el.className = 'isl-in';
      el.innerHTML = box(m, a);
      isl.append(el);
      // the waveform moves like speech while the words arrive, then settles to a slow breath
      if (m === 'msg') calm = setTimeout(() => { const wv = el.querySelector('.wave'); if (wv) wv.dataset.s = 'idle'; }, msg.text.split(' ').length * WORD_MS + WORD_IN);
    }
  }
  w.dataset.mode = m;
  const run = m === 'run', was = w.classList.contains('open');
  isl.classList.toggle('run', run);
  if (run) { isl.dataset.act = 'focus.show'; isl.tabIndex = 0; isl.setAttribute('aria-label', `Timer running: ${a.name}. Open the timer window`); }
  else { delete isl.dataset.act; isl.tabIndex = -1; isl.setAttribute('aria-label', 'Assistant'); }
  w.classList.toggle('open', !!m);
  if (was !== !!m) place(m ? 'open' : 'spring'); else place('keep');
}
/** Once a second: only the running time moves. */
export function tick() {
  const a = running(), c = document.querySelector('#isl .isl-c');
  if (c && a) c.textContent = fmtTimer(Date.now() - a.lastStart);
  if (mode() !== ($('islw')?.dataset.mode || '')) sync();                 // a timer started or stopped without a redraw
}
const animates = () => fx.motion() !== 'off';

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
  orb.classList.toggle('spring', how === 'spring');
  orb.classList.toggle('snap', snap);
  orb.style.transform = tf; orb.dataset.tf = tf;
  if (snap) { void orb.offsetHeight; orb.classList.remove('snap'); }
}

/* ── what the assistant says ── */
function say() {
  const list = messages();
  const m = list.length ? list[said++ % list.length] : { text: 'You are all caught up. Nothing needs you right now.', card: null };
  msg = { ...m, id: ++msgId };
  sync();
}
const dismiss = () => { msg = null; sync(); };

/* ── the timer window: grows out of the island, springs back into it ── */
const FULL = 'inset(0px 0px 0px 0px round 0px)';
/** The island's rectangle as a clip-path on the layer (which covers the screen). Screen pixels divided by the zoom. */
function islInset(L) {
  const r = $('isl').getBoundingClientRect(), b = L.getBoundingClientRect(), z = fx.zoom(), p = v => (v / z).toFixed(1) + 'px';
  return `inset(${p(r.top - b.top)} ${p(b.right - r.right)} ${p(b.bottom - r.bottom)} ${p(r.left - b.left)} round 26px)`;
}
const islandOn = () => { const r = $('isl')?.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && !!running(); };
export function openWindow(L) {
  sync();                                                     // the island is in timer mode before the window is measured
  clearTimeout(hideT);
  const fresh = !L.classList.contains('open');
  L.classList.add('open');                                    // shown at its resting state, content still invisible
  L.style.opacity = '';
  if (fx.motion() === 'off' || !islandOn()) { L.style.transition = 'none'; L.style.clipPath = FULL; L.classList.add('shown'); return; }
  if (fresh) { L.style.transition = 'none'; L.style.clipPath = islInset(L); void L.offsetHeight; }
  L.style.transition = `clip-path 280ms ${EASE}`;             // from wherever it is (a hide may be half way): transitions, so it can be interrupted
  L.style.clipPath = FULL;
  L.classList.add('shown');
}
export function hideWindow(L, fade = false) {
  const shown = L.classList.contains('shown');
  if (!shown && !(fade && L.classList.contains('open'))) return;
  L.classList.remove('shown');
  clearTimeout(hideT);
  const end = () => { L.classList.remove('open'); L.style.clipPath = ''; L.style.opacity = ''; L.style.transition = ''; };
  if (fx.motion() === 'off') { end(); return; }
  if (fade || !islandOn()) { L.style.transition = 'opacity 160ms ease-out'; L.style.opacity = '0'; hideT = setTimeout(end, 170); return; }
  L.style.transition = `clip-path ${SPR.ms}ms ${SPR.ease}`;
  L.style.clipPath = islInset(L);
  hideT = setTimeout(end, SPR.ms + 40);
  $('isl').focus({ preventScroll: true });
}

registerActions({
  'orb.press': () => say(),
  'island.dismiss': dismiss,
  'island.go': () => {
    const id = msg && msg.card, f = id && E.findCard(id);
    msg = null;
    if (f && f.col !== 'done') runAction('lock.in', { card: id });
    sync();
  }
});

/** Once, after boot. */
export function mount() {
  const root = document.documentElement;
  root.style.setProperty('--spring', SPR.ease);
  root.style.setProperty('--spring-ms', SPR.ms + 'ms');
  Orb.start(animates());
  sync();
  place('snap');
  new ResizeObserver(() => place('keep')).observe($('topstack'));
  addEventListener('resize', () => place('keep'));
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;                           // a dialog took the Escape
    if (e.key === 'Escape' && $('focus').classList.contains('shown') && !modalOpen()) { e.preventDefault(); runAction('focus.hide'); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === $('isl') && e.target.classList.contains('run')) { e.preventDefault(); e.target.click(); }
  });
  // one message, a moment after the app opens
  setTimeout(() => { if (!msg && !$('focus').classList.contains('shown') && S().profile.onboarded && messages().length) say(); }, 1500);
}
