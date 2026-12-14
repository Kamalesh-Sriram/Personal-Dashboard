/* The top bar's glowing bottom line, continued round the campaign strip: along the bar, down the strip's left side, round its
   rounded bottom and back up its right side, then on along the bar. One SVG path, redrawn from the live rects, so it follows
   the strip as it tucks up into the bar (the path flattens into the bar's straight line) and comes back down with it. */
const $ = id => document.getElementById(id);
const n = v => +v.toFixed(2);

/** The path for a bar `W` wide whose line is at `y0`, with the strip from `x0` to `x1` hanging down to `yb`; corner radius `r`.
 *  With no strip showing (no height or no width) it is the bar's straight line. */
export function outlinePath(W, y0, x0, x1, yb, r = 10) {
  const h = yb - y0;
  if (!(h >= .5) || !(x1 - x0 >= 2)) return `M0 ${n(y0)}H${n(W)}`;
  r = Math.min(r, h, (x1 - x0) / 2);
  return `M0 ${n(y0)}H${n(x0)}V${n(yb - r)}A${n(r)} ${n(r)} 0 0 0 ${n(x0 + r)} ${n(yb)}H${n(x1 - r)}A${n(r)} ${n(r)} 0 0 0 ${n(x1)} ${n(yb - r)}V${n(y0)}H${n(W)}`;
}

const COMPACT_AT = 40;   // the same scroll point the island compacts at
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Redraw the line from where the bar and strip are on screen right now. */
export function draw() {
  const svg = $('stripline'), st = document.querySelector('#strip .strip'), ts = $('topstack'), top = $('top');
  if (!svg || !ts || !top) return;
  svg.style.display = st ? '' : 'none';   // on Settings the bar's own line is unchanged
  if (!st) return;
  const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1, t = ts.getBoundingClientRect(), s = st.getBoundingClientRect();
  const W = t.width / z, y0 = (top.getBoundingClientRect().bottom - t.top) / z - .5;
  // reduced motion fades the strip without sliding it, so the line goes by the state instead of the strip's rect
  const yb = reduced() && $('strip').classList.contains('tucked') ? y0 : Math.max(y0, (s.bottom - t.top) / z - .5);
  svg.firstElementChild.firstElementChild.setAttribute('x2', n(W));
  svg.lastElementChild.setAttribute('d', outlinePath(W, y0, (s.left - t.left) / z + .5, (s.right - t.left) / z - .5, yb));
}

/** Tuck or lower the strip for the scroll position, then redraw. Called after each render of the strip and on scroll. */
export function sync() {
  const w = $('strip'); if (w) w.classList.toggle('tucked', scrollY > COMPACT_AT);
  draw();
}

/** Once, after boot: the line follows the bar's size (which changes in step while the strip tucks) and the scroll. */
export function mount() {
  new ResizeObserver(draw).observe($('topstack'));
  addEventListener('resize', draw);
  addEventListener('scroll', () => { const w = $('strip'); if (w && w.classList.contains('tucked') !== scrollY > COMPACT_AT) sync(); }, { passive: true });
  sync();
}
