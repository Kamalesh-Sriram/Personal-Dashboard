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
export function toast(title, body = '', { ms = 7000, kind = '', buttons = [], sound = '' } = {}) {
  const host = document.getElementById('toasts');
  if (!host) return () => {};
  if (sound) fx.sound(sound);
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
  if (mo && firstWin && motionOn && orbRect() && !matchMedia('(max-width: 760px)').matches) {
    // the top bar's orb flies into the window: from its rect to the header's
    entry.travel = true;
    document.getElementById('orb').classList.add('orb-away');
    const a = centreOf(orbRect()), b = centreOf(mo.getBoundingClientRect());
    mo.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.s / b.s})` }, { transform: 'none' }], { duration: 460, easing: Orb.springEase(.46).ease });
  } else if (mo) mo.classList.add('in');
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
  if (onMount) onMount(form);
  const first = form.querySelector('[autofocus]') || form.querySelector('input:not([type=hidden]):not([type=color]), textarea, select');
  if (first && !matchMedia('(pointer: coarse)').matches) { first.focus(); if (first.select && first.type === 'text') first.select(); }
  return { el: form, close: () => closeModal(entry) };
}
export function closeModal(entry) {
  const e = entry && stack.includes(entry) ? entry : stack[stack.length - 1];
  if (!e) return;
  stack.splice(stack.indexOf(e), 1);
  const mo = e.back.querySelector('.m-orb'), dst = orbRect();
  if (e.travel && mo && dst && fx.motion() !== 'off') {
    // the orb flies back to the top bar; the window dissolves while it goes, and the backdrop goes when it lands
    const a = centreOf(mo.getBoundingClientRect()), b = centreOf(dst);
    e.back.classList.add('out-slow'); e.back.style.pointerEvents = 'none';
    mo.animate([{ transform: 'none' }, { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${b.s / a.s})` }], { duration: 300, easing: Orb.springEase(.3).ease, fill: 'forwards' });
    setTimeout(() => { e.back.remove(); document.getElementById('orb')?.classList.remove('orb-away'); }, 300);
  } else {
    document.getElementById('orb')?.classList.remove('orb-away');
    if (fx.motion() === 'off') e.back.remove();
    else { e.back.classList.add('out'); e.back.style.pointerEvents = 'none'; setTimeout(() => e.back.remove(), 140); }
  }
  if (e.onClose) e.onClose();
  if (e.restore && e.restore.focus && document.contains(e.restore)) e.restore.focus();
}
registerActions({ 'modal.close': () => closeModal() });

/* the top bar's orb, where it rests (null when hidden) */
const orbRect = () => { const r = document.querySelector('#orb canvas')?.getBoundingClientRect(); return r && r.width > 0 ? r : null; };
const centreOf = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, s: r.width });
/* the title and the line type in, one character at a time, on the window's orb. Each line takes at most 700ms; the text stays whole in the DOM for screen readers */
function typeIn(form) {
  let t = 0, words = 0;
  form.querySelectorAll('.m-say > h3, .m-say > .m-line').forEach(el => {
    const txt = el.textContent, chars = [...txt], gap = Math.min(18, 700 / Math.max(1, chars.length));
    words += txt.split(/\s+/).filter(Boolean).length;
    el.textContent = '';
    chars.forEach(c => { const s = document.createElement('span'); s.className = 'ch'; s.textContent = c; el.append(s); setTimeout(() => s.classList.add('on'), t); t += gap; });
  });
  return { words, ms: t };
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
