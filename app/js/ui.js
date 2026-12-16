/* ══════════════════════════════════════════════════════════════════════
   UI PLUMBING: action delegation, modals, toasts.

   No inline event handlers anywhere: markup carries data-act="name" and
   one listener on <document> dispatches it. That is what lets the site
   run under a Content-Security-Policy with no 'unsafe-inline' scripts.
   ══════════════════════════════════════════════════════════════════════ */
import { esc } from './util.js';
import { icon } from './icons.js';
import * as fx from './fx.js';
import * as Orb from './orb.js';
import { wireSegs, settleSegs } from './segslide.js';

const actions = {};
/** Register handlers: { 'habit.toggle': (dataset, event, element) => … } */
export function registerActions(map) { Object.assign(actions, map); }
export function runAction(name, data = {}) { if (actions[name]) return actions[name](data, null, null); }

export function initDelegation() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'A') e.preventDefault();
    fx.onAction(el);                 // a box being ticked gets its flourish, whatever the action is
    fn(el.dataset, e, el);
  });
  const onField = attr => e => {
    const el = e.target.closest(`[data-${attr}]`);
    if (!el) return;
    const fn = actions[el.dataset[attr]];
    if (fn) fn(el.dataset, e, el);
  };
  document.addEventListener('change', onField('change'));
  document.addEventListener('input', onField('input'));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && stack.length) { e.preventDefault(); closeModal(); }
  });
}

/* ── toasts ── */
export function toast(title, body = '', { ms = 7000, kind = '', buttons = [], sound = '', stay = false, now = false } = {}) {
  if (sound) fx.sound(sound);
  // a notification is said by the island (island.js answers 'notice'); `stay` keeps it here, beside the action it came from
  if (!stay) {
    const e = new CustomEvent('notice', { cancelable: true, detail: { title, body, kind, buttons, now } });
    document.dispatchEvent(e);
    if (e.defaultPrevented) return () => {};
  }
  const host = document.getElementById('toasts');
  if (!host) return () => {};
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = `<div class="toast-t">${esc(title)}</div>${body ? `<div class="toast-b">${esc(body)}</div>` : ''}` +
    (buttons.length ? `<div class="toast-a">${buttons.map((b, i) => `<button class="btn sm" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>` : '');
  // leaves the way it came in, then goes
  const kill = () => { if (!el.isConnected || el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), fx.motion() === 'off' ? 0 : 160); };
  el.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]');
    if (b) buttons[+b.dataset.i].run();
    kill();
  });
  host.appendChild(el);
  while (host.children.length > 4) host.firstChild.remove();
  if (ms) setTimeout(kill, ms);
  return kill;
}

/* ── modals ── */
const stack = [];
export const modalOpen = () => stack.length > 0;

/**
 * openModal({ title, body, submit, left, wide, onSubmit(data, form), onMount(el), onClose })
 * `body` is an HTML string. If onSubmit is given the modal is a <form> and
 * gets Cancel / submit buttons; returning false from onSubmit keeps it open.
 */
export function openModal({ title, body, submit = 'Save', cancel = 'Cancel', left = '', wide = false, onSubmit, onMount, onClose, footer, say = '', orb = true }) {
  document.dispatchEvent(new Event('window:open'));   // the island (if open off Home) shuts before the orb flies from the bar
  const back = document.createElement('div');
  back.className = 'modal-back';
  const foot = footer !== undefined ? footer
    : `<div class="left">${left}</div>${cancel ? `<button type="button" class="btn ghost" data-act="modal.close">${esc(cancel)}</button>` : ''}` +
      (onSubmit ? `<button type="submit" class="btn primary">${esc(submit)}</button>` : '');
  back.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" novalidate role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-h">${orb ? '<span class="m-orb" aria-hidden="true"><canvas class="orb-cv"></canvas></span>' : ''}<div class="m-say"><h3 class="wt">${esc(title)}</h3>${say ? `<p class="m-line">${esc(say)}</p>` : ''}</div><button type="button" class="icon-btn sm" data-act="modal.close" aria-label="Close">${icon('x')}</button></div>
      <div class="modal-b">${body}</div>
      ${foot ? `<div class="modal-f">${foot}</div>` : ''}
    </form>`;
  const form = back.firstElementChild;
  const entry = { back, onClose, restore: document.activeElement, travel: false };
  const firstWin = !stack.length;
  const mo = form.querySelector('.m-orb');
  if (mo) Orb.draw(mo.querySelector('canvas'), 2);      // a still frame at once; the loop takes over when it runs
  const motionOn = fx.motion() !== 'off';
  if (mo && motionOn) {
    const t = typeIn(form);
    Orb.speak(t.words, t.ms / Math.max(1, t.words));    // the orb speaks while the title and line arrive
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!onSubmit) return;
    if (onSubmit(readForm(form), form) !== false) closeModal(entry);
  });
  let downOnBack = false;
  back.addEventListener('mousedown', e => { downOnBack = e.target === back; });
  back.addEventListener('click', e => { if (e.target === back && downOnBack) closeModal(entry); });
  document.getElementById('modal-root').appendChild(back);
  stack.push(entry);
  wireSegs(form); settleSegs(form, true);   // the window's sliding switches (segslide.js)
  if (onMount) onMount(form);
  // after onMount: it adds the window's classes (lvm, effm, wt) that change its size and header, so the flight lands on the settled orb
  if (mo && firstWin && motionOn && orbRect() && !matchMedia('(max-width: 760px)').matches) flyIn(entry, mo);
  else if (mo) mo.classList.add('in');
  const first = form.querySelector('[autofocus]') || form.querySelector('input:not([type=hidden]):not([type=color]), textarea, select');
  if (first && !matchMedia('(pointer: coarse)').matches) { first.focus(); if (first.select && first.type === 'text') first.select(); }
  return { el: form, close: () => closeModal(entry) };
}
/* a flyer: the orb drawn at body level, above the backdrop, so the window's own animations cannot move it */
function flyer(r) {
  const fl = document.createElement('span');
  fl.className = 'orb-flyer';
  fl.style.width = fl.style.height = `${r.width / fx.zoom()}px`;     // the root zoom scales CSS px, so rects are divided by it
  fl.innerHTML = '<canvas class="orb-cv" aria-hidden="true"></canvas>';
  document.getElementById('modal-root').appendChild(fl);
  Orb.draw(fl.querySelector('canvas'), 2);
  return fl;
}
/* the flyer moves from rect `from` to rect `to` (both viewport rects); `done` runs when it lands */
function fly(fl, from, to, T, done) {
  const k = to.width / from.width, z = fx.zoom();
  const anim = fl.animate([{ transform: `translate(${from.left / z}px, ${from.top / z}px) scale(1)` }, { transform: `translate(${to.left / z}px, ${to.top / z}px) scale(${k})` }],
    { duration: T * 1000, easing: Orb.springEase(T).ease, fill: 'forwards' });
  anim.onfinish = () => { fl.remove(); done(); };
  return anim;
}
/* the top bar's orb flies into the first window. Its header rect is measured with the window's pop-in set aside */
function flyIn(e, mo) {
  const src = orbRect(), form = mo.closest('.modal'), was = form.style.animation;
  form.style.animation = 'none';
  const dst = mo.getBoundingClientRect();
  form.style.animation = was;
  document.getElementById('orb').classList.add('orb-away');
  e.travel = true; e.mo = mo;
  mo.style.visibility = 'hidden';
  e.flyer = flyer(src);
  e.flight = fly(e.flyer, src, dst, .46, () => { e.flyer = e.flight = null; mo.style.visibility = ''; });
}

export function closeModal(entry) {
  const e = entry && stack.includes(entry) ? entry : stack[stack.length - 1];
  if (!e || e.closing) return;
  e.closing = true;
  stack.splice(stack.indexOf(e), 1);
  const dst = orbRect();
  if (e.travel && dst && fx.motion() !== 'off') {
    // the orb flies back from wherever it is (in the header, or mid-flight) to the top bar; the window fades meanwhile
    let src;
    if (e.flyer) { src = e.flyer.getBoundingClientRect(); e.flight.cancel(); e.flyer.remove(); }
    else src = e.mo.getBoundingClientRect();
    e.flyer = e.flight = null;
    if (e.mo) e.mo.style.visibility = 'hidden';
    e.back.classList.add('out'); e.back.style.pointerEvents = 'none';
    setTimeout(() => e.back.remove(), 300);
    fly(flyer(src), src, dst, .3, () => document.getElementById('orb')?.classList.remove('orb-away'));
  } else {
    if (e.flight) { e.flight.cancel(); e.flyer.remove(); e.flyer = e.flight = null; if (e.mo) e.mo.style.visibility = ''; }
    if (!stack.some(x => x.travel)) document.getElementById('orb')?.classList.remove('orb-away');
    if (fx.motion() === 'off') e.back.remove();
    else { e.back.classList.add('out'); e.back.style.pointerEvents = 'none'; setTimeout(() => e.back.remove(), 140); }
  }
  if (e.onClose) e.onClose();
  if (e.restore && e.restore.focus && document.contains(e.restore)) e.restore.focus();
}
registerActions({ 'modal.close': () => closeModal() });

/* the top bar's orb, where it rests (null when hidden) */
const orbRect = () => { const r = document.querySelector('#orb canvas')?.getBoundingClientRect(); return r && r.width > 0 ? r : null; };
/* the title and the line type in, one character at a time, on the window's orb. Each line takes at most 700ms; the text stays whole in the DOM for screen readers */
function typeIn(form, sel = '.m-say > h3, .m-say > .m-line') {
  let t = 0, words = 0;
  form.querySelectorAll(sel).forEach(el => {
    const txt = el.textContent, chars = [...txt], gap = Math.min(18, 700 / Math.max(1, chars.length));
    words += txt.split(/\s+/).filter(Boolean).length;
    el.textContent = '';
    const sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = txt; el.append(sr);   // screen readers get the sentence once; the letters are aria-hidden (as island.js does)
    const vis = document.createElement('span'); vis.setAttribute('aria-hidden', 'true'); el.append(vis);
    chars.forEach(c => { const s = document.createElement('span'); s.className = 'ch'; s.textContent = c; vis.append(s); setTimeout(() => s.classList.add('on'), t); t += gap; });
  });
  form._typeUntil = performance.now() + t;     // retype waits for this, so a new line never types over the title
  return { words, ms: t };
}
/** Sets a window's orb line and question (empty hides it), typing them in on the orb when motion is on. A newer call cancels an older one. */
export function retype(form, { line = '', ask = '' }) {
  const say = form.querySelector('.m-say'); if (!say) return;
  const tok = form._typeTok = (form._typeTok || 0) + 1;
  const ensure = (cls, after) => { let el = say.querySelector('.' + cls); if (!el) { el = document.createElement('p'); el.className = cls; if (after) after.after(el); else say.append(el); } return el; };
  const lineEl = ensure('m-line', say.querySelector('h3')), askEl = ensure('m-ask', lineEl);
  const typed = fx.motion() !== 'off' && form.querySelector('.m-orb');
  const put = () => {
    if (tok !== form._typeTok) return;
    [[lineEl, line], [askEl, ask]].forEach(([el, txt]) => { el.hidden = !txt; el.textContent = txt; });
    if (!typed) return;
    const t = typeIn(form, '.m-say > .m-line:not([hidden]), .m-say > .m-ask:not([hidden])');
    if (t.words) Orb.speak(t.words, t.ms / t.words);
  };
  const wait = Math.max(0, (form._typeUntil || 0) - performance.now());
  if (wait > 0 && typed) setTimeout(put, wait); else put();
}

/** Named form fields → plain object. Checkboxes become booleans. */
export function readForm(form) {
  const out = {};
  form.querySelectorAll('[name]').forEach(el => {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  });
  return out;
}

export function confirmDialog({ title, body = '', ok = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    let answered = false;
    const m = openModal({
      title, body: `<p class="muted">${esc(body)}</p>`, footer:
        `<button type="button" class="btn ghost" data-act="modal.close">Cancel</button>
         <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-confirm autofocus>${esc(ok)}</button>`,
      onMount: el => el.querySelector('[data-confirm]').addEventListener('click', () => { answered = true; m.close(); resolve(true); }),
      onClose: () => { if (!answered) resolve(false); }
    });
  });
}

/* ── small render helpers shared by views ── */
export const switchHtml = (act, on, data = '') =>
  `<button type="button" class="switch" role="switch" aria-checked="${on ? 'true' : 'false'}" data-act="${act}" ${data}></button>`;

export const segHtml = (act, options, current, key = 'v') =>
  `<div class="seg" role="group">${options.map(([v, label]) =>
    `<button type="button" class="${v === current ? 'on' : ''}" data-act="${act}" data-${key}="${esc(v)}" aria-pressed="${v === current}">${esc(label)}</button>`).join('')}</div>`;

/** SVG ring gauge. pct 0..100. */
export function ringHtml(pct, { size = 64, stroke = 6, color = 'var(--accent)', label = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label || p + '%')}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-track" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}
