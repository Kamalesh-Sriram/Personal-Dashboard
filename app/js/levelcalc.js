/* The Level window's shaping: pure functions from level state to what the window draws. No browser needed:  npm test  */
export const GAUGE_BARS = 60, GAUGE_ARC = 300, GAUGE_START = 120;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** Blend two #rrggbb colours; t 0 gives a, 1 gives b. */
export const mixHex = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };

/** The gauge: 60 bars, the first `lit` coloured current rank to next rank along the lit sweep (the top rank keeps its own colour), the last lit one the tip. */
export function gaugeModel({ pct, from, to, level }, curColor, nextColor) {
  const n = GAUGE_BARS, lit = Math.round(Math.max(0, Math.min(100, pct)) / 100 * n), end = nextColor || curColor;
  const bars = Array.from({ length: n }, (_, i) => ({ i, on: i < lit, tip: i === lit - 1, color: i < lit ? mixHex(curColor, end, i / Math.max(1, lit - 1)) : null, a: GAUGE_START + GAUGE_ARC * i / (n - 1), long: !(i % 5) }));
  // one point per level of the current rank: kept, now, still to come
  const cnt = Math.max(1, to - from + 1);
  const dots = Array.from({ length: cnt }, (_, k) => ({ level: from + k, a: GAUGE_START + GAUGE_ARC * (k + .5) / cnt, state: from + k < level ? 'kept' : from + k === level ? 'now' : 'next' }));
  return { lit, bars, dots };
}

/** Today's XP parts as rows, non-zero only, largest first by absolute value; `share` is the bar length 0..1 of the largest. */
export function partRows(parts, defs) {
  const rows = defs.filter(([k]) => parts[k]).map(([k, name]) => ({ key: k, name, v: parts[k], neg: parts[k] < 0 }));
  rows.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const top = rows.length ? Math.abs(rows[0].v) : 1;
  return rows.map(r => ({ ...r, share: Math.abs(r.v) / top }));
}

/** The rank road: each rank with its levels, where it sits against `level`, and how far the lit line runs (percent of the road). */
export function roadModel(ranks, level, maxLevel) {
  const rs = [...ranks].sort((a, b) => (a.lv || 1) - (b.lv || 1)), N = rs.length;
  const items = rs.map((r, i) => { const lo = r.lv || 1, hi = rs[i + 1] ? (rs[i + 1].lv || 1) - 1 : maxLevel;
    return { r, lo, hi, state: level > hi ? 'past' : level >= lo ? 'on' : 'next' }; });
  const k = Math.max(0, items.findIndex(x => x.state === 'on')), cur = items[k];
  const into = cur ? (level - cur.lo) / Math.max(1, cur.hi - cur.lo + 1) : 0;
  return { items, n: N, a: .5 / N * 100, b: (k + .5 + into) / N * 100 };
}

/** The last seven days as bars with the trailing seven-day average (same maths the old week chart used). Null where a day has no figure. */
export function weekModel(days, t, addDays) {
  const by = Object.fromEntries(days.map(x => [x.d, x.total]));
  const avgTo = d => { const v = []; for (let i = 0; i < 7; i++) { const k = addDays(d, -i); if (k in by) v.push(by[k]); } return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(t, i - 6); return { d, v: d in by ? by[d] : null, avg: d in by ? avgTo(d) : null, today: d === t }; });
  const vals = week.flatMap(x => x.v == null ? [] : [x.v, x.avg]);
  return { week, lo: Math.min(0, ...vals), hi: Math.max(1, ...vals) * 1.15 };
}

/* The Level window's forecast line: at `avg` level XP a day, how long until level 100 (`left` level XP away). '' with no rate. */
export function level100Line(left, avg) {
  if (!(avg > 0) || !(left > 0)) return '';
  const n = Math.ceil(left / avg), years = n >= 365, num = years ? Math.round(n / 365 * 10) / 10 : Math.max(1, Math.round(n / 30));
  const unit = `${years ? 'year' : 'month'}${num === 1 ? '' : 's'}`;
  return `<p class="lw-eta">At this rate you'll reach level 100 in <b>${num}</b> ${unit}.</p>`;
}

/* Each rank's colour as a two-stop gradient (ported from the live app's rankGrad, `ln` dropped): the second stop is an
 * analogous hue deeper than the first, so the blend stays clean. Same in every theme. */
const RANK_PAIRS = {
  '#9aa7b4': ['#B7C4D8', '#5A67A8', '#F2B24C'],   // Novice: silver into slate indigo; the third is the line drawn over its bars (as on main)
  '#4ade80': ['#4ADE80', '#0E9F8E', '#F2B24C'],   // Apprentice: green into teal
  '#38bdf8': ['#38BDF8', '#5B4BF5', '#F2B24C'],   // Expert: sky into indigo
  '#a78bfa': ['#A78BFA', '#C935B4', '#F2C14C'],   // Elite: violet into magenta
  '#ff5d73': ['#FF6A5C', '#C41E3A', '#F2C14C'],   // Master: coral red into crimson
  '#f2c14c': ['#F7D774', '#C08A1E', '#38BDF8'],   // Grand Master: pale gold into deep
  '#f5b544': ['#F7D774', '#C08A1E', '#38BDF8']    // the old amber reads as gold too
};
const hslHex = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`.toUpperCase(); };
/** { c1, c2, ln } for a rank colour: the pair above, a derived pair for a colour of your own, the Expert pair for anything that is not #rrggbb. */
export function rankGrad(color) {
  const h = String(color || '').trim().toLowerCase(), m = /^#([0-9a-f]{6})$/.exec(h);
  if (RANK_PAIRS[h]) { const [c1, c2, ln] = RANK_PAIRS[h]; return { c1, c2, ln }; }
  if (!m) return { c1: '#38BDF8', c2: '#5B4BF5', ln: '#F2B24C' };
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dd = mx - mn, sat = dd ? dd / (1 - Math.abs(2 * l - 1)) : 0;
  const hue = ((!dd ? 220 : mx === r ? 60 * (((g - b) / dd) % 6) : mx === g ? 60 * ((b - r) / dd + 2) : 60 * ((r - g) / dd + 4)) + 360) % 360;
  const warm = hue < 75 || hue > 300;
  return { c1: h, c2: hslHex(Math.round((hue + (warm ? -40 : 50) + 360) % 360), sat < .25 ? .4 : .78, .5), ln: warm ? '#38BDF8' : '#F2B24C' };
}
