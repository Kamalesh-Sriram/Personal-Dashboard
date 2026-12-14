/* The Level window's shaping: pure functions from level state to what the window draws. No browser needed:  npm test  */
export const GAUGE_BARS = 60, GAUGE_ARC = 300, GAUGE_START = 120;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** Blend two #rrggbb colours; t 0 gives a, 1 gives b. */
export const mixHex = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };

/** The gauge: 60 bars, the first `lit` coloured current rank to next rank (the top rank keeps its own colour), the last lit one the tip. */
export function gaugeModel({ pct, from, to, level }, curColor, nextColor) {
  const n = GAUGE_BARS, lit = Math.round(Math.max(0, Math.min(100, pct)) / 100 * n), end = nextColor || curColor;
  const bars = Array.from({ length: n }, (_, i) => ({ i, on: i < lit, tip: i === lit - 1, color: i < lit ? mixHex(curColor, end, i / (n - 1)) : null, a: GAUGE_START + GAUGE_ARC * i / (n - 1), long: !(i % 5) }));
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
