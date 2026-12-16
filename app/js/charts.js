/* Hand-drawn SVG charts. No chart library: these three shapes are all the
   dashboard needs, and drawing them directly keeps them themeable through
   the same CSS variables as everything else. */
import { esc, clamp, safeColor, fmtDate, parseYmd, fmtMinOfDay } from './util.js';
import { nightClock } from './sleepcalc.js';

const polar = (cx, cy, r, deg) => { const a = deg * Math.PI / 180; return [+(cx + r * Math.cos(a)).toFixed(2), +(cy + r * Math.sin(a)).toFixed(2)]; };
export function arcPath(cx, cy, r, a0, a1) {
  if (a1 - a0 >= 359.99) a1 = a0 + 359.99;
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0} ${y0}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

const fin = v => (Number.isFinite(v) ? v : 0);
const stop = (o, c) => `<stop offset="${o}" style="stop-color:${c}"/>`;
/** The efficacy dial: a 180 degree half ring (viewBox 220 wide), the accent from its start into the shifted hue at the end (as the XP ring), a white tip, ticks every 10%.
 *  --v (0..1) is the set value and --h the hover preview; openEfficacy in flows.js moves them. */
export function effDial(value, id = 'e') {
  const cx = 110, cy = 110, r = 96, d = arcPath(cx, cy, r, 180, 360), v = clamp(fin(value), 0, 100) / 100;
  let ticks = '';
  for (let i = 0; i <= 10; i++) { const [x0, y0] = polar(cx, cy, 79, 180 + 18 * i), [x1, y1] = polar(cx, cy, 86, 180 + 18 * i); ticks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`; }
  return `<svg class="eff-svg" viewBox="0 0 220 118" aria-hidden="true">
    <defs>
      <filter id="g${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <linearGradient id="a${id}" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="206" y2="0">${stop('0', 'var(--accent)')}${stop('.65', 'var(--accent)')}${stop('1', 'oklch(from var(--accent) .68 .24 calc(h + 85))')}</linearGradient>
    </defs>
    <g stroke="var(--text-3)" stroke-width="1.5" stroke-linecap="round" opacity=".55">${ticks}</g>
    <path d="${d}" stroke="var(--card-2)" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path class="eff-ghost" pathLength="1" d="${d}" stroke="url(#a${id})" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path class="eff-fill" pathLength="1" d="${d}" stroke="url(#a${id})" stroke-width="12" fill="none" stroke-linecap="round" filter="url(#g${id})"/>
    <g class="eff-tip"><circle cx="${cx - r}" cy="${cy}" r="4.5" fill="#fff" filter="url(#g${id})"/></g>
  </svg>`;
}

/**
 * The Day Dial: a stroked gauge, 270°, with no text inside (the centre is HTML).
 *   outer bars    the productive window; lit bars are time already spent
 *   thick arc     your XP today (the theme gradient; solid blue on a rest day)
 *   thin arc      where the rival's pace is right now
 *   notch         the rival's bar for the whole day
 * A pure function of its inputs: particles are seeded, so a redraw does not jump.
 */
export function duelDial({ you, shadow, pace, dayFrac, showShadow = true, rest = false, id = 'd' }) {
  you = fin(you); shadow = fin(shadow); pace = fin(pace);
  const cx = 150, cy = 150, A0 = 135, SW = 270;
  const scale = Math.max(shadow * 1.18, you * 1.06, 1);
  const frac = v => clamp(v / scale, 0, 1);
  const N = 60, lit = Number.isFinite(dayFrac) && dayFrac >= 0 ? Math.round(N * clamp(dayFrac, 0, 1)) : -1;
  let on = '', off = '';
  for (let i = 0; i <= N; i++) {
    const a = A0 + SW * i / N, [x0, y0] = polar(cx, cy, i % 5 ? 136 : 129, a), [x1, y1] = polar(cx, cy, 149, a);
    const l = `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" style="--i:${i}"/>`;
    if (i <= lit) on += l; else off += l;
  }
  let seed = 7, parts = '';
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const litEnd = A0 + SW * Math.max(lit, 0) / N;
  for (let i = 0; lit > 0 && i < 70; i++) {   // nothing lit yet: no spoke to spread along
    const a = A0 + (litEnd - A0) * rnd(), r = 126 + 34 * rnd(), [x, y] = polar(cx, cy, r, a);
    parts += `<circle cx="${x}" cy="${y}" r="${(.5 + rnd() * .9).toFixed(2)}" style="--dx:${(rnd() * 6 - 3).toFixed(1)}px;--dy:${(rnd() * 6 - 3).toFixed(1)}px;animation-duration:${(2.5 + rnd() * 3).toFixed(1)}s;animation-delay:-${(rnd() * 5).toFixed(1)}s"/>`;
  }
  // The XP ring is the accent from its start; from 60% of the sweep an overlay (data-arc="xh") runs from the accent into the
  // shifted hue at the end. A gradient on the whole arc cannot do it: the arc folds back along any straight gradient line.
  const xpStroke = rest ? 'var(--info)' : 'var(--accent)', hi0 = polar(cx, cy, 108, A0 + SW * .6), hi1 = polar(cx, cy, 108, A0 + SW);
  const hiV = Math.max(0, +frac(you).toFixed(4) - .6).toFixed(4);
  // the gradient runs on a diagonal (up and right at 30 degrees) so it climbs steadily along the first 40% of the arc (the
  // first few degrees dip a hair back along the line, so the first colour holds to .045 and they stay that colour);
  // past that every point of the arc lies beyond the accent stop, so the rest is the accent getting brighter (charts.test.mjs checks it)   // the theme gradient, ahead or behind (the vs row says which)
  let rival = '';
  if (showShadow) {
    // The arcs are the full sweep with a dash of --v (0..1) and the notch is turned to --v, so a changed value
    // is a CSS transition from the old one (home.js sets the old value first), never a redraw from empty.
    const [nx0, ny0] = polar(cx, cy, 94, A0), [nx1, ny1] = polar(cx, cy, 122, A0);
    rival = `<path d="${arcPath(cx, cy, 90, A0, A0 + SW)}" stroke="var(--card-2)" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path class="rvarc${pace > 0 ? '' : ' z'}" data-arc="r" pathLength="1" d="${arcPath(cx, cy, 90, A0, A0 + SW)}" style="--v:${+frac(pace).toFixed(4)}" stroke="var(--dial-rival, var(--text-2))" stroke-width="3" fill="none" stroke-linecap="round" filter="url(#g${id})"/>
      <line class="notch" data-arc="n" x1="${nx0}" y1="${ny0}" x2="${nx1}" y2="${ny1}" style="--v:${+frac(shadow).toFixed(4)}" stroke="var(--dial-rival, var(--text-2))" stroke-width="2.5" stroke-linecap="round"/>`;
  }
  return `<svg class="dial" viewBox="0 0 300 250" role="img" aria-label="${esc(`${you} XP today` + (showShadow ? `, rival at ${pace} now and ${shadow} by close` : ''))}">
    <defs>
      <filter id="g${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <linearGradient id="b${id}" gradientUnits="userSpaceOnUse" x1="${hi0[0]}" y1="${hi0[1]}" x2="${hi1[0]}" y2="${hi1[1]}">${stop('0', 'var(--accent)')}${stop('1', 'oklch(from var(--accent) .68 .24 calc(h + 85))')}</linearGradient>
    </defs>
    <g stroke="var(--card-3)" stroke-width="4.5" stroke-linecap="round">${off}</g>
    <g class="gt" stroke="var(--dial-day, var(--accent))" stroke-width="4.5" stroke-linecap="round" filter="url(#g${id})">${on}</g>
    <g class="parts" fill="var(--dial-day, var(--accent))">${parts}</g>
    <path d="${arcPath(cx, cy, 108, A0, A0 + SW)}" stroke="var(--card-2)" stroke-width="12" fill="none" stroke-linecap="round"/>
    <path class="xparc${you > 0 ? '' : ' z'}" data-arc="x" pathLength="1" d="${arcPath(cx, cy, 108, A0, A0 + SW)}" style="--v:${+frac(you).toFixed(4)}" stroke="${xpStroke}" stroke-width="12" fill="none" stroke-linecap="round" filter="url(#g${id})"/>
    <path class="xparc${+hiV > 0 ? '' : ' z'}" data-arc="xh" pathLength="1" d="${arcPath(cx, cy, 108, A0, A0 + SW)}" style="--v:${hiV};stroke-dashoffset:-.6" stroke="${rest ? 'var(--info)' : `url(#b${id})`}" stroke-width="12" fill="none" stroke-linecap="round" filter="url(#g${id})"/>
    ${rival}
  </svg>`;
}

/** The radar behind the Home duel: measures (homeMeasures) as a closed curve. A share of 0 sits on a ring just outside the hub. */
export function radarChart(measures, { id = 'd' } = {}) {
  const n = measures.length;
  if (n < 3) return '';
  const cx = 150, cy = 136, R = 96, H = 32, f1 = v => v.toFixed(2);
  const ang = i => (-90 + 360 * i / n) * Math.PI / 180;
  const rad = v => H + (R - H) * clamp(fin(v), 0, 1);
  const pt = (i, r) => [cx + r * Math.cos(ang(i)), cy + r * Math.sin(ang(i))];
  const P = measures.map((m, i) => pt(i, rad(m.share)));
  let d = `M${f1(P[0][0])} ${f1(P[0][1])}`;
  for (let i = 0; i < n; i++) {   // closed Catmull-Rom as cubic Beziers
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  const spokes = measures.map((m, i) => {
    const [x, y] = pt(i, R), [lx, ly] = pt(i, R * 1.2), c = Math.cos(ang(i));
    return `<line x1="${cx}" y1="${cy}" x2="${f1(x)}" y2="${f1(y)}"/><text x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="${c > .3 ? 'start' : c < -.3 ? 'end' : 'middle'}">${esc(m.label.replace(/ today$/, ''))}</text>`;
  }).join('');
  const pct = m => Math.round(clamp(fin(m.share), 0, 1) * 100);
  const avg = Math.round(measures.reduce((a, m) => a + pct(m), 0) / n);
  return `<svg class="radar" viewBox="0 0 300 272" role="img" aria-label="${esc(`Today across ${n} measures: ` + measures.map(m => `${m.label} ${pct(m)}%`).join(', '))}">
    <defs>
      <radialGradient id="rf${id}" cx="${cx}" cy="${cy}" r="${R}" gradientUnits="userSpaceOnUse"><stop offset=".2" stop-color="var(--accent)" stop-opacity="0"/><stop offset="1" stop-color="var(--accent)" stop-opacity=".4"/></radialGradient>
      <filter id="rg${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <g class="rgrid">${[0, 1 / 3, 2 / 3, 1].map(v => `<circle cx="${cx}" cy="${cy}" r="${f1(rad(v))}"/>`).join('')}${spokes}</g>
    <g class="rad-breathe" style="--ph:-${RAD_PH}ms"><path class="rad-you" d="${d}Z" fill="url(#rf${id})" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" filter="url(#rg${id})"/></g>
    <circle cx="${cx}" cy="${cy}" r="27" fill="#000" stroke="color-mix(in srgb, var(--accent) 45%, transparent)"/>
    <text class="hub" x="${cx}" y="${cy + 6}" text-anchor="middle">${avg}%</text>
  </svg>`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A month as a Sunday-first grid of dots sized by XP (board = E.monthBoard). The weekday header is the caller's. */
export function monthDots(board, { xpOf, today }) {
  const [y, m] = board.month.split('-').map(Number), n = board.days.length;
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const prev = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const trail = (7 - (lead + n) % 7) % 7;
  const out = k => `<span class="cc out">${k}</span>`;
  const best = Math.max(1, ...board.days.map(d => (d.v === 'W' || d.v === 'L' ? Math.max(0, Math.round(fin(xpOf(d.date)))) : 0)));   // the month's best day is the biggest dot
  // Entrance: the days up to today light one after another (the gap shrinks so the last starts by 420ms), today's ring draws
  // 200ms after the day before it. Later days only fade in.
  const played = board.days.filter(d => d.date <= today).length, gap = played > 2 ? Math.min(22, 420 / (played - 2)) : 0;
  const cells = board.days.map((day, i) => {
    const k = day.v === 'W' || day.v === 'L' || day.v === 'R' || day.v === 'T' ? day.v : 'F';
    const xp = Math.round(fin(xpOf(day.date)));
    const sz = k === 'F' ? 4 : k === 'R' ? 10 : Math.round(7 + Math.max(xp, 0) / best * 13);
    const what = k === 'R' ? 'rest day' : k === 'T' || day.date === today ? 'today' : k === 'F' ? '' : `${k === 'W' ? 'won' : 'lost'}, ${xp} XP`;
    const t = day.date === today ? Math.round(Math.max(0, played - 2) * gap) + 200 : i < played ? Math.round(i * gap) : null;
    const ring = k === 'T' ? `<svg width="${sz}" height="${sz}" aria-hidden="true"><circle cx="${sz / 2}" cy="${sz / 2}" r="${sz / 2 - 1}" pathLength="1"/></svg>` : '';
    return `<span class="cc ${k}" style="--s:${sz}px${t == null ? '' : `;--t:${t}ms`}" title="${esc(`${i + 1} ${MON[m - 1]}${what ? ': ' + what : ''}`)}"><i>${ring}</i></span>`;
  });
  return Array.from({ length: lead }, (_, i) => out(prev - lead + 1 + i)).concat(cells, Array.from({ length: trail }, (_, i) => out(i + 1))).join('');
}

/** The last seven days as columns (rows: [{ d, x, s, v }]); the `.wkc` grid. A rest day is a word, not a bar. */
export function weekColumns(rows, { showShadow = true } = {}) {
  const max = Math.max(1, ...rows.map(r => Math.max(fin(r.x), showShadow ? fin(r.s) : 0)));
  const k = v => (v === 'W' || v === 'L' || v === 'T' ? v : '');
  return `<div class="wkc">${rows.map((r, i) => {
    const x = fin(r.x), s = showShadow ? fin(r.s) : 0, top = Math.max(x, s) / max * 100;
    const bar = r.v === 'R' ? '<b class="rest">Rest</b>'
      : `<i class="${k(r.v)}" style="height:${Math.max(2, x / max * 100)}%"></i>${s ? `<u style="bottom:${s / max * 100}%"></u>` : ''}<b class="${k(r.v)}" style="bottom:calc(${top}% + 6px)">${x || '·'}</b>`;
    return `<div class="wd ${r.v === 'T' ? 'today' : ''}" style="--i:${i}"><div class="wb">${bar}</div><span>${esc(fmtDate(r.d, { weekday: 'short' }))}</span></div>`;
  }).join('')}</div>`;
}

/** Bars for any span (7 days, 6 months): rows [{ label, value, text, now, future }]. Same markup as weekColumns. */
export function periodBars(rows) {
  const max = Math.max(1, ...rows.map(r => fin(r.value)));
  return `<div class="wkc" style="grid-template-columns:repeat(${rows.length},1fr)">${rows.map((r, i) => {
    const v = fin(r.value), h = Math.max(2, v / max * 100);
    const bar = r.future ? '' : `<i class="${r.now ? 'T' : ''}" style="height:${h}%"></i><b class="${r.now ? 'T' : ''}" style="bottom:calc(${h}% + 6px)">${esc(r.text || '·')}</b>`;
    return `<div class="wd ${r.now ? 'today' : ''}" style="--i:${i}"><div class="wb">${bar}</div><span>${esc(r.label)}</span></div>`;
  }).join('')}</div>`;
}

/** Thin trend lines for ratings (1 to 5): series [{ name, values: (n|null)[] }], one smooth path each. */
export function trendLines(series, { keys }) {
  if (!series.some(s => s.values.filter(v => v != null).length >= 2)) return '<div class="rvw-empty">Your trend appears after two weeks of ratings.</div>';
  const W = 600, H = 160, px = 14, top = 12, bot = 26, n = Math.max(2, keys.length);
  const X = i => px + (W - 2 * px) * i / (n - 1), Y = v => top + (H - top - bot) * (5 - v) / 4;
  const path = vals => { let d = '', pen = false, prev = null;
    vals.forEach((v, i) => { if (v == null) { pen = false; return; }
      if (!pen) d += `M${X(i).toFixed(1)} ${Y(v).toFixed(1)}`;
      else { const cx = (X(prev) + X(i)) / 2; d += `C${cx.toFixed(1)} ${Y(vals[prev]).toFixed(1)} ${cx.toFixed(1)} ${Y(v).toFixed(1)} ${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; }
      pen = true; prev = i; });
    return d; };
  const col = i => `oklch(from var(--accent) l c calc(h + ${i * 55}))`;
  return `<svg class="rvw-trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend over the last weeks">
    <defs>${series.map((_, i) => `<linearGradient id="rvwg${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col(i)}" stop-opacity=".22"/><stop offset="1" stop-color="${col(i)}" stop-opacity="0"/></linearGradient>`).join('')}</defs>
    ${[1, 2, 3, 4, 5].map(v => `<line x1="${px}" x2="${W - px}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="rgb(200 212 255 / .07)" stroke-width="1"/>`).join('')}
    ${series.map((s, i) => { const d = path(s.values), pts = s.values.map((v, j) => (v == null ? null : j)).filter(j => j !== null);
      return `<g data-n="${esc(s.name)}"><path d="${d}" fill="none" stroke="${col(i)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" data-n="${esc(s.name)}"/>${pts.length > 1 && !s.values.includes(null) ? `<path d="${d}L${X(s.values.length - 1).toFixed(1)} ${H - bot}L${X(0).toFixed(1)} ${H - bot}Z" fill="url(#rvwg${i})" stroke="none"/>` : ''}</g>`; }).join('')}
    ${keys.map((k, i) => `<text x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-family="var(--font-mono)" font-size="10" fill="var(--text-3)">${esc(String(k).slice(-3))}</text>`).join('')}
  </svg>`;
}

/** A bar with its free end rounded (r px) and the end on the baseline square; `down` for a bar that hangs below the baseline. */
export function roundTop(x, y, w, h, r, down = false) {
  r = Math.min(r, w / 2, h);
  const f = v => +v.toFixed(1);
  return down ? `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h - r)}Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}H${f(x + r)}Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)}Z`
    : `M${f(x)} ${f(y + h)}V${f(y + r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}H${f(x + w - r)}Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)}V${f(y + h)}Z`;
}
const RAD_PH = Math.round(performance.now() % 4500);   // one phase per page load, so an unchanged radar's markup stays the same between redraws
/** Degrees a round stroke cap reaches past the end of an arc. */
const capDeg = (sw, r) => (sw / 2) / r * 180 / Math.PI;
/** Trim an arc so its round caps land inside [a0, a1] with `gap` degrees
 *  spare; one too short for that becomes a dot at its middle. */
function capped(a0, a1, cap, gap) {
  let b0 = a0 + cap + gap / 2, b1 = a1 - cap - gap / 2;
  if (b1 - b0 < 0.02) { const m = (a0 + a1) / 2; b0 = m - 0.01; b1 = m + 0.01; }
  return [b0, b1];
}
/** The Pomodoro session ring (ringSegments in, SVG string out), in the donut's geometry.
 *  The current arc's time left is anchored at its start and its far end retreats anticlockwise. */
export function ladderRing(segs, { label = '' } = {}) {
  const cx = 120, cy = 120, r = 94, gap = 3.2, rad = a => a * Math.PI / 180;
  const paths = [];
  let tip = '';
  const sw = 16, cap = capDeg(sw, r);   // breaks as wide as blocks, like the session's cycle ring
  // a ladder's short breaks get a minimum share, so each stays an arc rather than a dot
  const sweeps = segs.length > 1 ? ringSweeps(segs.map(s => s.to - s.from), 2 * cap + gap + 3) : segs.map(s => (s.to - s.from) * 360);
  let at = segs.length ? segs[0].from * 360 - 90 : -90;
  segs.forEach((s, i) => {
    const [a0, a1] = capped(at, at + sweeps[i], cap, gap);
    at += sweeps[i];
    const col = s.state === 'over' ? 'var(--over)' : s.k === 'f' ? `var(--blk-${s.ci + 1})` : 'var(--brk)';
    const w = sw + (s.state === 'over' ? 2 : 0);
    const arc = (b1, extra) => `<path d="${arcPath(cx, cy, r, a0, b1)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" ${extra}/>`;
    if (s.state === 'cur') {
      const b1 = a0 + (a1 - a0) * s.left;
      paths.push(arc(a1, 'stroke-opacity=".13"'), arc(b1, 'class="cur"'));
      const t = rad(b1 + cap);
      tip = `<circle class="tip" cx="${(cx + (r + 16) * Math.cos(t)).toFixed(2)}" cy="${(cy + (r + 16) * Math.sin(t)).toFixed(2)}" r="3.2" fill="var(--text)"/>`;
    } else if (s.state === 'over' && s.open) {
      paths.push(arc(a1, 'class="cur"'));   // an overrun in progress stays bright, tip at its end
      const t = rad(a1 + cap);
      tip = `<circle class="tip" cx="${(cx + (r + 16) * Math.cos(t)).toFixed(2)}" cy="${(cy + (r + 16) * Math.sin(t)).toFixed(2)}" r="3.2" fill="var(--text)"/>`;
    } else paths.push(arc(a1, `stroke-opacity="${s.state === 'done' || s.state === 'over' ? .45 : s.k === 'f' ? .2 : .22}"`));
  });
  return `<svg viewBox="0 0 240 240" role="img" aria-label="${esc(label)}">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--card-3)" stroke-width="16" opacity=".3"/>
    <circle cx="${cx}" cy="${cy}" r="${r - 22}" fill="none" stroke="var(--line)" stroke-width="1"/>
    <circle cx="${cx}" cy="${cy}" r="${r + 16}" fill="none" stroke="var(--line)" stroke-width="1" opacity=".7"/>
    ${paths.join('')}${tip}
  </svg>`;
}

/** Draw-in timing for parts laid end to end: each starts as the one before
 *  it is nearly done, so the ring grows from one point, piece by piece. */
function drawTimes(sweeps, total = 1100, most = 1600) {
  let t = 0;
  const out = sweeps.map(sw => { const dur = Math.max(150, Math.min(520, sw / 360 * total)); const d = t; t += dur * 0.82; return { d, dur }; });
  // many parts would make it crawl: the whole draw-in is kept to `most` ms, at an even pace to the very last part
  const end = out.length ? out[out.length - 1].d + out[out.length - 1].dur : 0, k = end > most ? most / end : 1;
  return out.map(x => ({ d: Math.round(x.d * k), dur: Math.round(Math.max(90, x.dur * k)) }));
}

/** A band of a ring from angle a0 to a1 (degrees) between radii ri and ro,
 *  with its four corners rounded. Unlike a round stroke cap this stays
 *  exactly inside its angles, so a 20-minute block on a clock face still
 *  covers 20 minutes. */
export function sectorPath(cx, cy, ro, ri, a0, a1, rmax = 4.5) {
  const D = Math.PI / 180, span = Math.max(0.05, a1 - a0);
  const half = Math.sin(Math.min(span * D / 2, Math.PI / 2));
  const rc = Math.max(0, Math.min(rmax, (ro - ri) / 2 - 0.01, ri * half / (1 - half) * 0.95, ro * half / (1 + half) * 0.95));
  const to = Math.asin(rc / (ro - rc)) / D, ti = Math.asin(rc / (ri + rc)) / D;
  const eo = Math.sqrt((ro - rc) ** 2 - rc * rc), ei = Math.sqrt((ri + rc) ** 2 - rc * rc);
  const P = (r, a) => polar(cx, cy, r, a).join(' ');
  const lo = span - 2 * to > 180 ? 1 : 0, li = span - 2 * ti > 180 ? 1 : 0;
  return `M${P(eo, a0)}A${rc} ${rc} 0 0 1 ${P(ro, a0 + to)}A${ro} ${ro} 0 ${lo} 1 ${P(ro, a1 - to)}A${rc} ${rc} 0 0 1 ${P(eo, a1)}`
    + `L${P(ei, a1)}A${rc} ${rc} 0 0 1 ${P(ri, a1 - ti)}A${ri} ${ri} 0 ${li} 0 ${P(ri, a0 + ti)}A${rc} ${rc} 0 0 1 ${P(ei, a0)}Z`;
}

/**
 * 24-hour ring for Track. Midnight at the top, clockwise. Each session is a
 * band with softly rounded corners in its activity's colour, glowing a
 * little; the productive window is the brighter band behind; the hand is
 * now. Blocks draw in from midnight, one after the other, and grow outward
 * when pointed at or picked. The figure in the middle is HTML laid over the
 * ring (see track.js), so pointing at a block can name it there.
 */
export function dayRing({ sessions, win, nowMin = null, h24 = true, sel = null }) {
  const cx = 150, cy = 150, R = 112, SW = 20, ro = R + SW / 2, ri = R - SW / 2, toA = m => -90 + (m / 1440) * 360;
  let marks = '';
  for (let h = 0; h < 24; h++) {
    const a = toA(h * 60), major = h % 6 === 0;
    const [x0, y0] = polar(cx, cy, major ? 130 : 133, a), [x1, y1] = polar(cx, cy, 137, a);
    marks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="var(--line-2)" stroke-width="${major ? 1.8 : 1}" stroke-linecap="round" opacity="${major ? 1 : .7}"/>`;
    if (major) {
      const [tx, ty] = polar(cx, cy, 149, a);
      const lbl = h24 ? String(h).padStart(2, '0') : (h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? h + 'a' : (h - 12) + 'p');
      marks += `<text x="${tx}" y="${ty + 3.5}" text-anchor="middle" font-size="10" font-weight="600" style="fill:var(--text-3)">${lbl}</text>`;
    }
  }
  const times = drawTimes(sessions.map(s => (Math.max(s.endMin, s.startMin + 2) - s.startMin) / 4), 1300);
  let masks = '';
  const arcs = sessions.map((s, i) => {
    let a0 = toA(s.startMin), a1 = toA(Math.max(s.endMin, s.startMin + 2));
    if (a1 - a0 > 1.2) { a0 += 0.3; a1 -= 0.3; }                     // a hair of space between blocks that touch
    const c = safeColor(s.color), id = `rgm${i}`;
    masks += `<mask id="${id}" maskUnits="userSpaceOnUse" x="-20" y="-20" width="340" height="340"><path class="ring-draw" pathLength="1" d="${arcPath(cx, cy, R, a0 - 0.5, a1 + 0.5)}" stroke="#fff" stroke-width="${SW + 16}" fill="none" style="--d:${times[i].d}ms;--t:${times[i].dur}ms"/></mask>`;
    return `<g class="ring-seg ${sel != null && String(sel) === String(s.start) ? 'on' : ''}" style="--i:${i};--o:${s.opacity};color:${c}" stroke="${c}"
      data-seg="${i}" data-id="${esc(s.id)}" data-start="${s.start}" data-live="${s.live ? 1 : ''}" data-name="${esc(s.name)}" data-range="${esc(s.range)}" data-dur="${esc(s.dur)}"
      tabindex="0" role="button" aria-label="${esc(s.title)}"><path class="ring-hit" d="${sectorPath(cx, cy, ro * 1.07 + 3, ri - 2, a0, a1)}"/><path class="ring-vis" d="${sectorPath(cx, cy, ro, ri, a0, a1)}" mask="url(#${id})"/></g>`;
  }).join('');
  let hand = '';
  if (nowMin !== null) {
    const a = toA(nowMin), [x0, y0] = polar(cx, cy, ri - 9, a), [x1, y1] = polar(cx, cy, ro + 4, a);
    hand = `<g class="ring-hand"><line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="var(--text)" stroke-width="2" stroke-linecap="round"/><circle cx="${x0}" cy="${y0}" r="3" fill="var(--text)"/></g>`;
  }
  return `<svg class="dial ring24" viewBox="-8 -8 316 316" role="img" aria-label="24-hour view of tracked time">
    <defs>${masks}</defs>
    <circle cx="${cx}" cy="${cy}" r="${R}" stroke="var(--card-2)" stroke-width="${SW}" fill="none"/>
    <path d="${arcPath(cx, cy, R, toA(win.start), toA(win.end))}" stroke="var(--card-3)" stroke-width="${SW}" fill="none"/>
    <circle cx="${cx}" cy="${cy}" r="${ri - 14}" stroke="var(--line)" stroke-width="1" fill="none"/>
    ${marks}<g class="ring-segs">${arcs}</g>${hand}
  </svg>`;
}

/** A line with a soft fill under it, for a value over time.
 *  points: [{ x, y, t }] where t is the hover title. */
export function lineChart(points, { color = 'var(--accent)' } = {}) {
  if (points.length < 2) return '<div class="empty" style="padding:14px">A chart appears after two sessions.</div>';
  const W = 600, H = 150, px = 10, py = 12;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = x => px + (W - 2 * px) * (x1 === x0 ? 0.5 : (x - x0) / (x1 - x0));
  const Y = y => H - py - (H - 2 * py) * (y1 === y0 ? 0.5 : (y - y0) / (y1 - y0));
  const d = points.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join('');
  const best = points.reduce((b, p) => (p.y > b.y ? p : b), points[0]);
  return `<svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Progress over time">
    <path d="${d}L${X(x1).toFixed(1)} ${H}L${X(x0).toFixed(1)} ${H}Z" fill="${color}" fill-opacity=".1"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${points.map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${p === best ? 4.5 : 2.6}" fill="${p === best ? 'var(--good)' : color}"><title>${esc(p.t || '')}</title></circle>`).join('')}
  </svg>`;
}
/** A bare trend line, small enough to sit in a list row. */
export function sparkLine(values, { color = 'var(--accent)' } = {}) {
  const v = values.filter(x => isFinite(x));
  if (v.length < 2) return '';
  const W = 84, H = 26, lo = Math.min(...v), hi = Math.max(...v);
  const d = v.map((y, i) => (i ? 'L' : 'M') + (2 + (W - 4) * i / (v.length - 1)).toFixed(1) + ' ' + (H - 3 - (H - 6) * (hi === lo ? 0.5 : (y - lo) / (hi - lo))).toFixed(1)).join('');
  const up = v[v.length - 1] >= v[0];
  return `<svg class="spark-line" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="${up ? 'var(--good)' : color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
/** Stacked horizontal share bar: [{ label, value, color }]. */
export function shareBar(parts) {
  const total = parts.reduce((n, p) => n + Math.max(0, p.value), 0) || 1;
  return `<div class="share">${parts.filter(p => p.value > 0).map(p => `<i style="width:${(p.value / total * 100).toFixed(2)}%;background:${safeColor(p.color)}" title="${esc(p.label)}"></i>`).join('')}</div>`;
}

/** Sweeps for a ring of rounded parts. Every part gets at least `min`
 *  degrees, so a small one stays a short pill instead of vanishing into a
 *  dot; the rest share what is left in proportion. */
export function ringSweeps(values, min) {
  const n = values.length, total = values.reduce((a, v) => a + v, 0) || 1, m = values.map((_, i) => (Array.isArray(min) ? min[i] : min));
  const need = m.reduce((a, x) => a + x, 0);
  if (need >= 360) return m.map(x => x * 360 / need);   // too many to fit: every minimum scaled down alike
  let small = values.map(() => false), sw = values.map(v => v / total * 360);
  for (let k = 0; k < 6; k++) {
    small = sw.map((x, i) => small[i] || x < m[i]);
    const fixed = m.reduce((a, x, i) => a + (small[i] ? x : 0), 0), big = values.reduce((a, v, i) => a + (small[i] ? 0 : v), 0) || 1;
    sw = values.map((v, i) => (small[i] ? m[i] : v / big * (360 - fixed)));
  }
  return sw;
}
/** A donut chart. parts: [{ id, label, value, color, dim }]. Each slice is its
 *  own rounded, glowing arc, so it can grow on hover and be pressed. `on`
 *  lists the chosen slices (with `act`, the rest fade). A colour may be a
 *  theme variable, var(--name); a `dim` slice is faint. With `draw`, the ring
 *  grows in from the top, one slice after the next. With `wide`, a chosen slice
 *  is drawn wider (the session's cycle ring) and held long enough to stay an arc
 *  with its gaps open; the other slices keep their proportions. */
export function donut(parts, { on = [], act = '', draw = false, label = 'Spending by category', wide = false } = {}) {
  const list = parts.filter(p => p.value > 0);
  const cx = 120, cy = 120, r = 86, SW = 20, cap = capDeg(SW, r), gap = list.length > 1 ? 3.4 : 0;
  const big = p => wide && on.includes(p.id), wcap = capDeg(28, r);   // 28: views.css .pie .seg.on
  const sweeps = list.length > 1 ? ringSweeps(list.map(p => p.value), list.map(p => (big(p) ? 2 * wcap + gap + 8 : 2 * cap + gap + 3))) : [360];
  const times = drawTimes(sweeps);
  let a = -90;
  const segs = list.map((p, i) => {
    const [a0, a1] = list.length > 1 ? capped(a, a + sweeps[i], big(p) ? wcap : cap, gap) : [-90, 269.99];
    a += sweeps[i];
    const c = /^var\(--[a-z0-9-]+\)$/.test(p.color) ? p.color : safeColor(p.color);
    return `<path class="seg ${on.includes(p.id) ? 'on' : ''} ${p.dim ? 'dim' : ''}" pathLength="1" d="${arcPath(cx, cy, r, a0, a1)}" stroke="${c}" style="--i:${i};--d:${times[i].d}ms;--t:${times[i].dur}ms;color:${c}" data-seg="${i}" ${act ? `data-act="${act}" data-cat="${esc(p.id)}" role="button" tabindex="0" aria-pressed="${on.includes(p.id)}" aria-label="${esc(p.label)}"` : ''}><title>${esc(p.label)}</title></path>`;
  }).join('');
  return `<svg class="pie ${draw ? 'draw' : ''} ${on.length && act && !wide ? 'picking' : ''}" viewBox="0 0 240 240" role="${act ? 'group' : 'img'}" aria-label="${esc(label)}">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--card-3)" stroke-width="${SW}" opacity=".35"/>
    <circle cx="${cx}" cy="${cy}" r="${r - SW / 2 - 12}" fill="none" stroke="var(--line)" stroke-width="1"/>
    <circle cx="${cx}" cy="${cy}" r="${r + SW / 2 + 9}" fill="none" stroke="var(--line)" stroke-width="1" opacity=".6"/>
    ${segs}</svg>`;
}

/** The Sleep window's night chart: one column per night, bed to up, drawn as bars against the plan and wake lines.
 *  rows from sleepcalc.nightRows (night minutes: minutes after 12:00). Geometry ported from the sleep mockup. */
export function nightChart(rows, { target, wake, h24 = true }) {
  const W = 544, H = 230, top = 4, bot = 206, left = 40, right = 78;
  const y0 = Math.floor(Math.min(600, target - 30, ...rows.filter(r => r.bed != null).map(r => r.bed - 30)) / 60) * 60, y1 = 1440;
  const y = m => (top + (Math.min(y1, Math.max(y0, m)) - y0) / (y1 - y0) * (bot - top)).toFixed(2);
  const clk = m => (h24 ? nightClock(m) : fmtMinOfDay((m + 720) % 1440, false));
  const cw = (W - left - right) / Math.max(1, rows.length);
  let s = '';
  [y0, 720, 960, 1200, 1440].forEach(m => { s += `<line x1="${left}" x2="${W - right}" y1="${y(m)}" y2="${y(m)}" stroke="rgba(200,212,255,.06)"/><text class="ax" x="0" y="${(+y(m) + 3.5).toFixed(2)}">${clk(m)}</text>`; });
  s += `<line x1="${left}" x2="${W - right}" y1="${y(target)}" y2="${y(target)}" stroke="var(--accent)" stroke-dasharray="3 4" opacity=".8"/><text class="ax" x="${W - right + 8}" y="${(+y(target) + 3.5).toFixed(2)}" style="fill:var(--accent)">${clk(target)} plan</text>`;
  s += `<line x1="${left}" x2="${W - right}" y1="${y(wake)}" y2="${y(wake)}" stroke="#E8ECF5" opacity=".35"/><text class="ax" x="${W - right + 8}" y="${(+y(wake) + 3.5).toFixed(2)}" style="fill:#E8ECF5">${clk(wake)} wake</text>`;
  s += '<defs><linearGradient id="slg-c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#36D6F5"/><stop offset="1" stop-color="#36D6F5" stop-opacity=".12"/></linearGradient>'
    + '<linearGradient id="slg-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5B84B"/><stop offset="1" stop-color="#F5B84B" stop-opacity=".12"/></linearGradient></defs>';
  rows.forEach((r, i) => {
    const x = (left + i * cw + cw * .24).toFixed(2), w = (cw * .52).toFixed(2);
    if (r.bed != null) {
      const col = r.good ? '#36D6F5' : '#F5B84B', yb = y(r.bed), h = Math.max(2, y(r.up) - yb).toFixed(2);
      s += `<rect class="nb" x="${x}" y="${yb}" width="${w}" height="${h}" rx="3" fill="url(#${r.good ? 'slg-c' : 'slg-a'})" style="animation-delay:${i * 35}ms"/>`
        + `<rect x="${x}" y="${yb}" width="${w}" height="2" rx="1" fill="${col}"/>`;
    } else s += `<rect x="${x}" y="${y(720)}" width="${w}" height="${(y(wake) - y(720)).toFixed(2)}" rx="3" fill="none" stroke="rgba(200,212,255,.13)" stroke-dasharray="2 3"/>`;
    if (r.nap) s += `<circle cx="${(+x + w / 2).toFixed(2)}" cy="${bot - 6}" r="3.5" fill="#FF4FD8"/>`;
    s += `<text class="ax" x="${(+x + w / 2).toFixed(2)}" y="${H - 6}" text-anchor="middle">${esc(parseYmd(r.date).toLocaleDateString('en-GB', { weekday: 'narrow' }))}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Your last ${rows.length} nights">${s}</svg>`;
}
