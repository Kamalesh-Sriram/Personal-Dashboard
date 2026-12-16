/* The focus field: today's focus as a wave of points across the whole window, one wave per two hours of the goal.
   16 depth layers of points ride the wave; the done part is lit in the accent (towards its partner hue), the rest is
   grey dust. At rest the lit part ends in a spray of sparks; while a timer runs it ends in a light front and the
   field wiggles harder, the two crossfading as the timer starts or stops. Points never move sideways.
   One loop draws every canvas.ff-cv on the page at ~30fps; it stops itself when none is on screen, and draws one
   still frame when motion is off or the page is hidden. */
import { motion } from './fx.js';
import { esc } from './util.js';

/** Markup for one field. `pct` 0..1 of the goal, `goal` in hours, `live` while a timer runs on the day shown. */
export function fieldHtml(pct, goal, live, label, { ambient = false, tone = '' } = {}) {
  if (ambient) return `<div class="ff rvw-ff" data-pct="${Math.max(0, Math.min(1, pct)).toFixed(4)}" data-goal="${goal}" data-live="0" data-ambient="1" aria-hidden="true"><canvas class="ff-cv" aria-hidden="true"></canvas></div>`;
  return `<div class="ff"${tone === 'night' ? ' data-tone="night"' : ''} data-pct="${Math.max(0, Math.min(1, pct)).toFixed(4)}" data-goal="${goal}" data-live="${live ? 1 : 0}" role="img" aria-label="${esc(label)}"><canvas class="ff-cv" aria-hidden="true"></canvas></div>`;
}
/** Updates a field in place (no redraw of the markup, so the motion carries on). */
export function setField(el, pct, goal, live) {
  if (!el) return;
  el.dataset.pct = Math.max(0, Math.min(1, pct)).toFixed(4); el.dataset.goal = goal; el.dataset.live = live ? 1 : 0;
  wakeField();
}

/* ── colour: the accent and its partner hue (+85deg), like the XP ring ── */
let palAt = 0, palKey = '', P = { h: 190, s: .8, l: .58, h2: 275 }, monoFont = 'monospace';
const probe = typeof document === 'object' ? document.createElement('canvas').getContext('2d') : null;
function rgbHsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
function palette(now) {
  if (now - palAt < 1000) return P;
  palAt = now;
  monoFont = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  if (v === palKey || !probe) return P;
  palKey = v; probe.fillStyle = '#000'; probe.fillStyle = v;
  const c = probe.fillStyle, m = c.startsWith('#') ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : (c.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
  const [h, s, l] = rgbHsl(...m);
  P = { h, s: Math.max(s, .75), l: Math.min(Math.max(l, .55), .62), h2: (h + 85) % 360 };
  return P;
}
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${(s * 100).toFixed(1)}%,${(l * 100).toFixed(1)}%,${a.toFixed(3)})`;
const mixH = (a, b, t) => { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };
const env = x => Math.pow(Math.max(0, Math.sin(Math.PI * x)), .55);
const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/* paced clocks: a change of speed never races or rewinds time, so switching rest/running only settles */
const clk = { sweep: 0, spark: 0, load: 0 };
const LAY = 16, STEP = 4.2, FADE = 34;

function draw(cv, t, now) {
  const box = cv.parentElement, amb = box.dataset.ambient === '1';
  const night = box.dataset.tone === 'night', k = night ? .35 : 1;   // the Sleep window's backdrop: slow, dim, blue, no hour marks
  if (amb) t *= .4;                       // the Review window's field runs slow and faint
  if (night) t *= k;
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  if (night) { cv._wig = 0; g.globalAlpha = .45; }
  const goal = Math.max(.5, Number(box.dataset.goal) || 6), p = Number(box.dataset.pct) || 0, live = box.dataset.live === '1';
  if (cv._wig == null) cv._wig = live ? 1 : 0;
  cv._wig += ((live ? 1 : 0) - cv._wig) * Math.min(1, (now - (cv._at || now)) / 1000 * 1.6);
  cv._at = now;
  const wig = cv._wig;
  const C = night ? { h: 228, s: .55, l: .5, h2: 258 } : palette(now), axisY = h - 16, mid = (axisY - 4) * .5 + 2, A = (axisY - 4) * .36, L = 6, R = w - 6, cyc = goal / 2, xp = L + (R - L) * p;
  const yOf = (u, d, j) => {
    const ph = d * 1.1 + Math.sin(t * .55 + d * 3) * .32 + Math.sin(t * .23 + u * 4) * .12 + wig * Math.sin(t * 2.3 + u * 10 + d * 4) * .5;
    const amp = A * (.45 + d * .55) * env(u) * (1 + .06 * Math.sin(t * .7 + j * .6) + wig * .12 * Math.sin(t * 1.7 + j));
    return mid + (d - .5) * (26 + 6 * Math.sin(t * .4 + u * 5)) - amp * Math.sin(2 * Math.PI * cyc * u + ph);
  };
  const sweep = ((clk.sweep * k) % 1.4) - .2;     // a slow pulse of light runs along the lit part
  g.globalCompositeOperation = 'lighter';
  for (let j = 0; j < LAY; j++) {
    const d = j / (LAY - 1), core = Math.pow(1 - Math.abs(d - .5) * 2, 1.5), depth = .45 + d * .55;
    for (let k = 0, x = L; x <= R; k++, x += STEP) {
      const u = (x - L) / (R - L), y = yOf(u, d, j), seed = hash(j * 97 + k);
      const base = (.25 + .75 * core) * (.75 + .25 * Math.sin(t * (1.2 + seed * 2.4) + seed * 40));   // each point twinkles on its own clock
      const into = xp - x;
      const litK = p <= 0 ? 0 : Math.max(0, Math.min(1, (into + 4) / 8 * wig + (into + FADE * seed) / FADE * (1 - wig)));
      if (litK < 1) { g.fillStyle = `rgba(190,200,220,${(base * .14 * (1 - litK)).toFixed(3)})`; g.beginPath(); g.arc(x, y, 1, 0, 6.2832); g.fill(); }
      if (litK > 0) {
        const lp = Math.max(0, 1 - Math.abs(u / Math.max(p, .01) - sweep) * 6), head = Math.max(0, 1 - into / 26);
        g.fillStyle = hsl(mixH(C.h, C.h2, u * .6 + d * .4), C.s, Math.min(.9, .62 + head * .22 + lp * .1), base * litK * (.85 + lp * .3 + head * .3));
        g.beginPath(); g.arc(x, y, 1.2 + depth * .55 + head * .7, 0, 6.2832); g.fill();
      }
    }
  }
  if (p > 0 && p < 1) {
    if (wig > .01) {   // running: a column of light through the wave's thickness at the front
      const ys = [yOf(p, 0, 0), yOf(p, 1, 15)], top = Math.min(...ys) - 14, bot = Math.max(...ys) + 14;
      g.globalAlpha = wig;
      const bg = g.createLinearGradient(0, top, 0, bot); bg.addColorStop(0, hsl(C.h2, C.s, .7, 0)); bg.addColorStop(.5, hsl(C.h2, C.s, .78, .9)); bg.addColorStop(1, hsl(C.h2, C.s, .7, 0));
      g.fillStyle = bg; g.fillRect(xp - .75, top, 1.5, bot - top);
      const hg = g.createRadialGradient(xp, (top + bot) / 2, 0, xp, (top + bot) / 2, 28); hg.addColorStop(0, hsl(C.h2, C.s, .7, .34)); hg.addColorStop(1, hsl(C.h2, C.s, .7, 0));
      g.fillStyle = hg; g.fillRect(xp - 30, top, 60, bot - top);
      g.globalAlpha = 1;
      // and a slow, quiet spray creeping ahead of it, like a bar still loading
      for (let i = 0; i < 14; i++) {
        const life = (clk.load * k + hash(i * 3.9)) % 1, d = hash(i * 7.1);
        const x = xp + 2 + life * (10 + 18 * hash(i * 4.4)), y = yOf(Math.min(1, p + (x - xp) / (R - L)), d, Math.round(d * 15)) + (hash(i * 6.2) - .5) * 4 * life;
        g.fillStyle = hsl(mixH(C.h, C.h2, .5 + d * .5), C.s, .76, Math.sin(Math.PI * life) * .55 * wig);
        g.beginPath(); g.arc(x, y, 1.3 * (1 - life * .5), 0, 6.2832); g.fill();
      }
    }
    if (wig < .99) {   // at rest: sparks peel off the front and drift ahead, fading
      for (let i = 0; i < 26; i++) {
        const life = (clk.spark * k + hash(i * 13.7)) % 1, d = hash(i * 5.3);
        const x = xp + life * (16 + 40 * hash(i * 2.1)), y = yOf(p, d, Math.round(d * 15)) + (hash(i * 8.8) - .5) * 10 * life;
        g.fillStyle = hsl(mixH(C.h, C.h2, .5 + d * .5), C.s, .78, (1 - life) * .85 * (1 - wig));
        g.beginPath(); g.arc(x, y, 1.6 * (1 - life * .6), 0, 6.2832); g.fill();
      }
    }
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  if (amb || night) return;                       // no hour marks
  // hour marks along the base
  g.font = `10px ${monoFont}`; g.fillStyle = 'rgba(163,172,189,.45)'; g.textAlign = 'center';
  const every = goal > 8 ? 3 : goal > 6 ? 2 : 1;
  for (let i = 0; i <= Math.floor(goal); i++) { const x = L + (R - L) * i / goal; g.fillRect(x - .5, axisY, 1, 3); if (i % every === 0) g.fillText(i + 'h', Math.min(R - 6, Math.max(L + 6, x)), axisY + 13); }
}

let raf = 0, last = 0, drawnAt = 0;
const all = () => document.querySelectorAll('canvas.ff-cv');
function frame(now) {
  raf = 0;
  const list = all();
  if (!list.length) return;
  const still = motion() === 'off' || document.hidden;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (still) { list.forEach(cv => { cv._wig = cv.parentElement.dataset.live === '1' ? 1 : 0; draw(cv, 0, now); }); return; }
  if (now - drawnAt >= 33) {
    const dt = Math.min(.1, (now - (last || now)) / 1000); last = now; drawnAt = now;
    const wig = list[0]._wig || 0;
    clk.sweep += dt * (.22 + wig * .18); clk.spark += dt * .35; clk.load += dt * .16;
    list.forEach(cv => {
      if (coarse && cv.parentElement.dataset.ambient === '1') { if (!cv._still) { cv._still = true; draw(cv, 0, now); } return; }   // a still frame on touch screens
      draw(cv, now / 1000, now);
    });
  }
  raf = requestAnimationFrame(frame);
}
/** Start (or keep) drawing. Safe to call often: views call it on mount and every tick. */
export function wakeField() { if (!raf && typeof requestAnimationFrame === 'function') { last = 0; raf = requestAnimationFrame(frame); } }
if (typeof document === 'object') {
  document.addEventListener('visibilitychange', wakeField);
  addEventListener('resize', wakeField);
}
