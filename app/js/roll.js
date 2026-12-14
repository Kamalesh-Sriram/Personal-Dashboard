/* Rolling numbers: a figure whose digits turn like a counter to a new value.
   rollHtml() writes the figure as plain text; rollIn() animates every one that changed. */
import { esc } from './util.js';
import { motion } from './fx.js';

const seen = {};   // last value shown per key, kept across redraws so a rebuilt figure still rolls from the old one

export const rollHtml = (key, value) => `<span class="roll" data-k="${esc(key)}" data-v="${esc(String(value))}">${esc(String(value))}</span>`;

/** Roll the figures under `root` that changed since last seen. `fromZero`: a figure seen for the first time rolls up from 0 (Home's entrance). */
export function rollIn(root, { fromZero = false } = {}) {
  const still = motion() === 'off';
  root.querySelectorAll('.roll').forEach(el => {
    const k = el.dataset.k, v = el.dataset.v, was = seen[k];
    seen[k] = v;
    if (was === v || still || (was === undefined && !fromZero)) return;
    const from = (was ?? '').padStart(v.length, '0').slice(-v.length);
    el.innerHTML = `<span class="sr">${esc(v)}</span>` + [...v].map(c => /\d/.test(c)
      ? `<span class="dg" aria-hidden="true"><span class="col">${[...'0123456789'].map(n => `<span>${n}</span>`).join('')}</span></span>`
      : `<span aria-hidden="true">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
    const cols = [...el.querySelectorAll('.col')], digits = [...v].map((c, i) => [c, from[i]]).filter(([c]) => /\d/.test(c));
    const at = d => `translateY(calc(var(--lh) * -${/\d/.test(d) ? +d : 0}))`;   // whole-pixel steps, never a percentage
    cols.forEach((col, j) => { col.style.transition = 'none'; col.style.transform = at(digits[j][1]); col.style.transitionDelay = `${j * 70}ms`; });
    void el.offsetHeight;
    cols.forEach((col, j) => { col.style.transition = ''; col.style.transform = at(digits[j][0]); });
  });
}
