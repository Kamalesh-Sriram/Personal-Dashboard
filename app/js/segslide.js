/* SEGMENTED SWITCHES THAT SLIDE: one pill (.ind) moves from the current option to the chosen one, left or right, on the
   island's spring (--spring, from orb.js). The click itself starts the slide in the same frame, from wherever the pill is
   now (so a second click mid-slide retargets), and the switch node is kept across redraws (adoptSegs) so it survives them.
   Used by Home's Lock in / Pomodoro switch and its Pomodoro preset row. */
import * as fx from './fx.js';

/** Turn segHtml's output into a sliding switch named `key`. Options named in `later` (space separated, by data-v) open a
 *  dialog first, so the pill waits for the saved choice instead of moving on the click. */
export const swHtml = (html, key, { label = '', later = '' } = {}) =>
  html.replace('class="seg" role="group">', `class="seg" data-sw="${key}" role="group"${label ? ` aria-label="${label}"` : ''}${later ? ` data-later="${later}"` : ''}><span class="ind" aria-hidden="true"></span>`);

/* Layout values (offsetLeft/offsetWidth, the seg is its own offsetParent), not getBoundingClientRect: a window's pop-in scale and
   the page zoom would otherwise leave the pill off by a few pixels until the next click. */
const pillAt = seg => { const b = seg.querySelector('button.on'); if (!b) return null; return { x: b.offsetLeft, w: b.offsetWidth }; };
/* Sizes can change after a switch is drawn (fonts arriving, a label or a window's width): re-place without a slide. */
const sizes = new ResizeObserver(entries => entries.forEach(e => {
  if (!e.target.isConnected) { sizes.unobserve(e.target); return; }   // a switch swapped out whole: stop holding it
  placePill(e.target, false);
}));
const watch = seg => { sizes.observe(seg); seg.querySelectorAll('button').forEach(b => sizes.observe(b)); };
document.fonts && document.fonts.ready.then(() => document.querySelectorAll('[data-sw]').forEach(seg => placePill(seg, false)));

/** Put the pill under the option that is on; `animate` slides it there from where it is now. */
export function placePill(seg, animate) {
  const ind = seg.querySelector('.ind'), to = pillAt(seg);
  if (!ind || !to) return;
  watch(seg);
  const cs = getComputedStyle(ind), from = { transform: cs.transform === 'none' ? `translateX(${to.x}px)` : cs.transform, width: cs.width };   // the live value, so a second click retargets from where the pill is
  const end = { transform: `translateX(${to.x.toFixed(2)}px)`, width: `${to.w.toFixed(2)}px` };
  ind.getAnimations().forEach(a => a.cancel());
  Object.assign(ind.style, end);
  ind.dataset.at = [...seg.children].findIndex(b => b.classList.contains('on'));
  ind._slide = null;
  if (animate && fx.motion() !== 'off') {
    ind._slide = { from, end, t0: performance.now() };
    ind.animate([from, end], { duration: MS, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out' });
  }
}
const MS = 420;
/** A redraw takes the node out of the page and puts it back, which cancels a slide in flight: carry on from where it was. */
function resume(ind) {
  const s = ind._slide, t = s && performance.now() - s.t0;
  if (!s || t >= MS) return false;
  if (ind.getAnimations().length) return true;
  ind.animate([s.from, s.end], { duration: MS, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring').trim() || 'ease-out' }).currentTime = t;
  return true;
}

/** On the node that holds the switches (mounted once): a press moves the pill at once. */
export function wireSegs(el) {
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-sw] button'), seg = b && b.parentElement;
    if (!b || b.classList.contains('on') || (seg.dataset.later || '').split(' ').includes(b.dataset.v)) return;
    seg.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    placePill(seg, true);
  });
}

/** Redraw `root` with `html`, keeping its switches by key so each pill (and any slide in flight) survives. A kept switch takes
 *  the fresh option states; one whose options changed is swapped in whole. Switches inside `.lock-mode` are Home's and it
 *  adopts them itself (home.js adoptMode). `still`: draw everything in place, no slide. */
export function redrawSegs(root, html, still = false) {
  const opts = s => [...s.querySelectorAll('button')].map(b => JSON.stringify(b.dataset)).join();
  const kept = new Map([...root.querySelectorAll('[data-sw]')].filter(s => !s.closest('.lock-mode')).map(s => [s.dataset.sw, s]));
  const ae = document.activeElement, focus = ae && [...kept.values()].some(s => s.contains(ae)) ? ae : null;
  root.innerHTML = html;
  root.querySelectorAll('[data-sw]').forEach(f => {
    const k = kept.get(f.dataset.sw);
    if (!k || f.closest('.lock-mode') || opts(k) !== opts(f)) return;
    const fb = [...f.querySelectorAll('button')];
    [...f.attributes].forEach(a => k.setAttribute(a.name, a.value));
    [...k.querySelectorAll('button')].forEach((b, i) => { [...fb[i].attributes].forEach(a => b.setAttribute(a.name, a.value)); b.textContent = fb[i].textContent; });
    f.replaceWith(k);
  });
  settleSegs(root, still);
  if (focus && root.contains(focus)) focus.focus({ preventScroll: true });
}

/** `fresh` is a redrawn copy of the node `kept`: patch what changed into the kept switches (which option is on, a label)
 *  so the pill element and its slide survive; a switch that is new, gone or has other options is swapped in whole. */
export function adoptSegs(kept, fresh) {
  const had = new Map([...kept.querySelectorAll('[data-sw]')].map(s => [s.dataset.sw, s]));
  fresh.querySelectorAll('[data-sw]').forEach(f => {
    const k = had.get(f.dataset.sw), fb = [...f.querySelectorAll('button')];
    had.delete(f.dataset.sw);
    if (!k) { kept.append(f); return; }
    const kb = [...k.querySelectorAll('button')];
    if (kb.length !== fb.length || kb.some((b, i) => b.dataset.v !== fb[i].dataset.v)) { k.replaceWith(f); return; }
    kb.forEach((b, i) => { b.className = fb[i].className; b.setAttribute('aria-pressed', fb[i].getAttribute('aria-pressed')); if (b.textContent !== fb[i].textContent) b.textContent = fb[i].textContent; });
  });
  had.forEach(s => s.remove());
}

/** After the node is in the page: new switches are drawn in place, a switch whose option changed some other way
 *  (Settings, sync, a dialog) slides there. `still`: draw them all in place. */
export function settleSegs(root, still = false) {
  root.querySelectorAll('[data-sw]').forEach(seg => {
    const ind = seg.querySelector('.ind'), at = [...seg.children].findIndex(b => b.classList.contains('on'));
    if (ind && ind.dataset.at === String(at) && resume(ind)) return;
    if (ind) placePill(seg, !still && ind.dataset.at !== undefined && ind.dataset.at !== String(at));
  });
}
addEventListener('resize', () => document.querySelectorAll('[data-sw]').forEach(seg => placePill(seg, false)));
