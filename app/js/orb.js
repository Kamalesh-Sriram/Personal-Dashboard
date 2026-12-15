/* ORB: the assistant's canvas orb, and the spring behind the window that grows out of the island.
   No dependencies. Nothing here touches the page at import, so the maths is tested in Node.

   The orb is a 2D canvas that fakes depth: rings on a turning sphere, a lit core so it is never hollow,
   flowing curves and warm specks inside, and a thin ring of points orbiting it (the back half is drawn dimmer first).
   Its colours follow the theme: the ring hues are the accent turned round the colour wheel. */

/* ── the spring: stiffness 380, damping 60, mass 1 (overdamped, no bounce) sampled into a CSS linear() easing ── */
const rawSpring = (t, k = 380, c = 60) => {
  const w0 = Math.sqrt(k), z = c / (2 * w0), wd = w0 * Math.sqrt(z * z - 1);
  return 1 - Math.exp(-z * w0 * t) * (Math.cosh(wd * t) + z * w0 / wd * Math.sinh(wd * t));
};
/** How far along the move is at `ms`, 0 to 1 over the whole `T` seconds. */
export const springAt = (ms, T = 0.7, k = 380, c = 60) => rawSpring(Math.min(ms / 1000, T), k, c) / rawSpring(T, k, c);
/** `{ ease, ms, pts }`: `ease` is a CSS linear() easing that runs for `ms`. A stiffer `k` over a shorter `T` is a faster spring (the island's hide: 700, .38). */
export function springEase(T = 0.7, n = 48, k = 380, c = 60) {
  const pts = Array.from({ length: n + 1 }, (_, i) => +(rawSpring(T * i / n, k, c) / rawSpring(T, k, c)).toFixed(4));
  return { ease: `linear(${pts.join(', ')})`, ms: Math.round(T * 1000), pts };
}

/* ── colour ── */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map(v => Math.round((v + m) * 255));
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** The orb's colours from one accent colour as [r, g, b]. The first five are the rings, then the core and the halo. */
export function paletteFrom(rgb) {
  const [h, s0, l0] = toHsl(rgb), s = clamp(s0, 0.55, 1), l = clamp(l0, 0.58, 0.7);
  const at = (dh, dl = 0) => fromHsl(h + dh, s, clamp(l + dl, 0.3, 0.85));
  const ring = [at(0), at(-35), at(70), at(-15, 0.08), at(25)];
  return { ring, core: at(0, 0.05), mid: at(25, -0.14), deep: at(45, -0.28), halo: at(0, -0.05), halo2: at(40, -0.1), pink: ring[2], cool: ring[3], dots: mix(rgb, [255, 255, 255], 0.7) };
}
const DEFAULT = paletteFrom([43, 212, 240]);
let pal = DEFAULT, accentKey = '';

/** Any CSS colour (hex, rgb, oklch) to [r, g, b], read back from a pixel. */
function parseCss(css) {
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  g.canvas.width = g.canvas.height = 1;
  g.fillStyle = '#000'; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}
/** Follow the theme. Cheap to call often: the palette is only rebuilt when the accent text changed. Returns true when it changed. */
export function setAccent(css) {
  css = String(css || '').trim();
  if (!css || css === accentKey) return false;
  accentKey = css;
  try { pal = paletteFrom(parseCss(css)); } catch { pal = DEFAULT; }
  return true;
}

/* ── the renderer ── */
const SIZE = 96;
const rings = [[.25, 0, .42, 3, 0], [.6, 1.6, -.34, 2, 1], [.95, 3.1, .38, 4, 2], [1.3, 4.4, -.46, 3, 4]];
let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
const specks = Array.from({ length: 28 }, () => { const u = rnd() * 2 - 1, th = rnd() * 6.283, r = .25 + rnd() * .62, s = Math.sqrt(1 - u * u); return [r * s * Math.cos(th), r * s * Math.sin(th), r * u, rnd() * 6.283, .5 + rnd() * .9]; });
const rot = (p, ax, ay) => { const [x, y, z] = p, cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy; return [x1, y * cx - z1 * sx, y * sx + z1 * cx]; };

export function draw(cv, t, k = 0, ph = t) {   // k: how hard it is speaking (0..1); ph: the ring phase, which runs faster while it speaks
  const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1), S = SIZE;
  if (cv.width !== S * dpr) cv.width = cv.height = S * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S);
  const c = S / 2, R = 16, gy = t * .25, gx = .35, f = R * 4, P = pal;
  const proj = p => { const k = f / (f - p[2]); return [c + p[0] * k, c + p[1] * k, p[2] / R]; };
  g.globalCompositeOperation = 'lighter';
  // halo
  let gr = g.createRadialGradient(c, c + 3, 0, c, c + 3, R * 2.6);
  gr.addColorStop(0, rgba(P.halo, .42 * (1 + .4 * k))); gr.addColorStop(.45, rgba(P.halo2, .16 * (1 + .4 * k))); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  // the orbit of points: a tilted ring turning around the orb
  const orbit = Array.from({ length: 44 }, (_, i) => { const a = i / 44 * 6.283 + t * .55; return proj(rot([Math.cos(a) * R * 1.5, 0, Math.sin(a) * R * 1.5], -.32 + Math.sin(t * .3) * .05, gy * .4)); });
  const pts = side => orbit.forEach(([x, y, q]) => { if ((q >= 0) !== side) return; const a = .1 + .55 * (q + 1) / 2;
    g.fillStyle = rgba(P.dots, a.toFixed(3)); g.beginPath(); g.arc(x, y, .45 + .75 * (q + 1) / 2, 0, 6.283); g.fill(); });
  pts(false);
  // the core: lit from below, so it reads as a solid glowing body
  gr = g.createRadialGradient(c, c + R * .55, 1, c, c, R * 1.08);
  gr.addColorStop(0, rgba(P.core, Math.min(1, .7 * (1 + .4 * k)))); gr.addColorStop(.45, rgba(P.mid, .34 * (1 + .4 * k))); gr.addColorStop(.85, rgba(P.deep, .18)); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(c, c, R * 1.08, 0, 6.283); g.fill();
  // flowing curves inside
  for (let k = 0; k < 2; k++) {
    g.lineWidth = .9; g.beginPath();
    for (let i = 0; i <= 90; i++) { const th = i / 90 * 6.283;
      const p = proj(rot([Math.sin(th * 2 + t * (.8 + k * .3)) * R * .62, Math.sin(th * 3 - t * .7 + k) * R * .5, Math.cos(th * 2 + t * .5) * R * .62], gx, gy + k * 1.6));
      i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
    g.strokeStyle = k ? rgba(P.pink, .13) : rgba(P.cool, .14); g.stroke();
  }
  // specks of light inside, warm
  specks.forEach(([x, y, z, ph, s]) => { const [px, py, q] = proj(rot([x * R, y * R, z * R], gx, gy * 1.3));
    const a = (.15 + .55 * (q + 1) / 2) * (.6 + .4 * Math.sin(t * 2 + ph));
    g.fillStyle = `rgba(255,176,130,${a.toFixed(3)})`; g.beginPath(); g.arc(px, py, s * .6, 0, 6.283); g.fill(); });
  // the rings: each wobbles and turns on its own axis; a glow pass then a fine bright pass, back half dim
  rings.forEach(([ax, ay, sp, w, ci]) => {
    const col = P.ring[ci], N = 72, pp = [];
    for (let i = 0; i <= N; i++) { const th = i / N * 6.283, rr = R * (1 + .06 * Math.sin(w * th + t * 1.3 + ci));
      pp.push(proj(rot(rot([Math.cos(th) * rr, Math.sin(th) * rr, 0], ax + .35 * Math.sin(ph * sp * .8 + ci), ay + ph * sp), gx, gy))); }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) {
      const [x0, y0, q0] = pp[i], [x1, y1] = pp[i + 1], d = (q0 + 1) / 2, hot = pass ? .2 * d : 0;
      g.strokeStyle = rgba(mix(col, [255, 255, 255], hot), (pass ? .14 + .6 * d : .06 + .16 * d).toFixed(3)); g.lineWidth = pass ? .6 + .9 * d : 5;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  });
  pts(true);
  g.globalCompositeOperation = 'source-over';
}

/* One loop for every canvas.orb-cv. It stops while the page is hidden, and draws a single still frame when motion is off. */
let raf = 0, animated = true, started = false;
const all = () => document.querySelectorAll('canvas.orb-cv');
const stillFrame = () => { lvl = breath = 0; sp = null; document.querySelectorAll('#orb .orb-fx').forEach(e => { e.style.transform = ''; }); all().forEach(cv => draw(cv, 2)); };
const t0 = typeof performance === 'object' ? performance.now() : 0;
/* ── speaking: the orb itself swells and bobs while a message's words arrive ── */
let lvl = 0, breath = 0, mood = '', sp = null, lastP = 0, lastNow = 0, ph = 2;
/** A smooth, irregular syllable rhythm, 0..1: two quick sines and a slow swell. */
export const env = t => clamp(.45 + .22 * Math.sin(6.283 * 4 * t) + .18 * Math.sin(6.283 * 6.5 * t + 1) + .25 * Math.sin(6.283 * .8 * t), 0, 1);
/** `words` arrive `wordMs` apart from now: the orb speaks (a pulse ring on each word, at most every 120ms). Nothing when motion is off. */
export function speak(words, wordMs, tail = 220) {
  if (!animated) return;
  const now = performance.now();
  sp = { start: now, end: now + words * wordMs + tail, words, wordMs, last: -1 };
}
/** `'run'` while a timer runs with nothing said: a slow breath. */
export const setMood = m => { mood = m; };
export const pulse = () => { if (!animated) return; const fx = document.querySelector('#orb .orb-fx'); if (!fx) return;
  const r = document.createElement('i'); r.className = 'orb-pulse'; fx.append(r); r.addEventListener('animationend', () => r.remove(), { once: true }); };
/* shortcut: phones draw at 30 fps, not the display's 60 to 120 (battery), desktop unchanged; lastNow moves only on drawn frames */
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
function frame(now) {
  raf = requestAnimationFrame(frame);
  if (coarse && now - lastNow < 33) return;
  const t =(now - t0) / 1000 + 2, dt = Math.min(100, now - lastNow || 16); lastNow = now;
  const talking = !!sp && now < sp.end, ease = (v, to, up, down) => v + Math.sign(to - v) * Math.min(Math.abs(to - v), dt / (to > v ? up : down));
  lvl = ease(lvl, talking ? 1 : 0, 150, 500); breath = ease(breath, mood === 'run' && !talking ? 1 : 0, 500, 500);
  ph += dt / 1000 * (1 + 1.5 * lvl);
  if (talking) { const i = Math.floor((now - sp.start) / sp.wordMs);
    if (i !== sp.last && i < sp.words) { sp.last = i; if (now - lastP >= 120) { lastP = now; pulse(); } } }
  const fx = document.querySelector('#orb .orb-fx');
  if (fx) fx.style.transform = lvl || breath ? `translateY(${(1.5 * lvl * Math.sin(6.283 * 1.1 * t)).toFixed(2)}px) scale(${(1 + .07 * lvl * env(t) + .02 * breath * Math.sin(6.283 * t / 4)).toFixed(4)})` : '';
  all().forEach(cv => draw(cv, t, lvl, ph));
}
/** Also stops while the full-screen timer window covers the orb; the island calls this when that window opens or closes. */
export function apply() {
  cancelAnimationFrame(raf); raf = 0;
  if (!started) return;
  if (animated && !document.hidden && !document.getElementById('focus')?.classList.contains('shown')) raf = requestAnimationFrame(frame); else stillFrame();
}
/** Start drawing. `on` false (motion off, or the device asks for less) draws one still frame instead. */
export function start(on = true) {
  animated = on;
  if (!started) { started = true; document.addEventListener('visibilitychange', apply); }
  apply();
}
/** Motion was switched on or off in Settings. */
export const setAnimated = on => { if (on !== animated) { animated = on; apply(); } else if (!on) stillFrame(); };
