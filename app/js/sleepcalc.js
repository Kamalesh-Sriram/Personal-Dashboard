/* Sleep maths, copy and push rows. DOM-free, no S(): everything takes the data it needs.
   A "night minute" is minutes after 12:00 noon (0..1439), so 22:45 is 645, 00:30 is 750 and 05:00 is 1020:
   a bedtime after midnight sorts after 23:45 whatever the day turnover is.
   A night is keyed by the date he wakes (days[date].sleep). */
import { hmToMin, pad, ymd, parseYmd, addDays, fmtMinOfDay, fmtClock } from './util.js';

export const LATENCY = 15;        // minutes to fall asleep
export const NAP_ALARM_MIN = 25;
export const EVENING_LEAD = 180;  // minutes before tonight's bed that the evening phase starts

const mod = (n, m) => ((n % m) + m) % m;
export const nightMin = hm => mod(hmToMin(hm) - 720, 1440);
export const nightClock = n => { const m = mod(n + 720, 1440); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
export const nightOfTs = ts => { const d = new Date(ts); return ymd(d.getHours() >= 12 ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) : d); };
export function tsAtNight(night, n) { const d = parseYmd(addDays(night, -1)); d.setHours(12, 0, 0, 0); d.setMinutes(n); return d.getTime(); }
const nightMinOfTs = ts => { const d = new Date(ts); return mod(d.getHours() * 60 + d.getMinutes() - 720, 1440); };

export function sleepTargets(win, cfg) {
  const wake = nightMin(win.start), bed = wake - Math.round(cfg.needH * 60) - LATENCY, end = nightMin(win.end);
  return { wake, bed, conflict: end > bed ? { endsAfterBed: end - bed } : null };
}
export function tonightBed(plan, T) {
  const on = plan && plan.on;
  return Math.max(T.bed, on ? plan.step : T.bed) - (on ? plan.extra || 0 : 0);
}
export const etaDays = (step, target, stepMin) => Math.ceil(Math.max(0, step - target) / stepMin) * 3;
const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export function etaPhrase(days) {
  if (days <= 0) return '';
  if (days < 7) return WORDS[days] + (days === 1 ? ' day' : ' days');
  const w = Math.round(days / 7);
  return (w <= 10 ? WORDS[w] : String(w)) + (w === 1 ? ' week' : ' weeks');
}
export function nightFromTaps(bedTs, upTs) {
  const gap = upTs - bedTs;
  if (!(gap >= 3600000 && gap <= 16 * 3600000)) return null;
  return { date: nightOfTs(bedTs), start: fmtClock(bedTs), end: fmtClock(upTs), hrs: Math.round(gap / 360000) / 10, via: 'tap' };
}
export function napAllowed(ts, cfg) {
  const d = new Date(ts), m = d.getHours() * 60 + d.getMinutes();
  return m >= hmToMin(cfg.napFrom) && m < hmToMin(cfg.napBy);
}
export function sleepPhase(ts, tonight, wake, inBed) {
  if (inBed) return 'inbed';
  const n = nightMinOfTs(ts);
  return n >= tonight - EVENING_LEAD && n < wake ? 'evening' : 'day';
}

/* ---- the numbers and the ladder ---- */
const datesBack = (endDate, n) => Array.from({ length: n }, (_, i) => addDays(endDate, i - n + 1));
const logged = (days, d) => days && days[d] && days[d].sleep && days[d].sleep.start && days[d].sleep.end ? days[d].sleep : null;

// SRI frame: the night of date w runs from noon the day before to noon on w, 1440 minute slots.
function frame(days, naps, w) {
  const s = logged(days, w), f = new Uint8Array(1440);
  if (!s) return f;
  const a = nightMin(s.start); let b = nightMin(s.end);
  if (b <= a) b = 1440;
  for (let m = a; m < b; m++) f[m] = 1;
  const t0 = tsAtNight(w, 0);
  for (const nap of naps || []) {
    if (nap.end - nap.start < 5 * 60000) continue;
    const from = Math.max(0, Math.round((nap.start - t0) / 60000)), to = Math.min(1440, Math.round((nap.end - t0) / 60000));
    for (let m = from; m < to; m++) f[m] = 1;
  }
  return f;
}
export function regularity(days, naps, endDate, n = 7) {
  const ds = datesBack(endDate, n).filter(d => logged(days, d));
  if (ds.length < 4) return null;
  let match = 0, cmp = 0;
  for (const w of ds) {
    const next = addDays(w, 1);
    if (!logged(days, next) || !ds.includes(next)) continue;
    const a = frame(days, naps, w), b = frame(days, naps, next);
    for (let m = 0; m < 1440; m++) if (a[m] === b[m]) match++;
    cmp += 1440;
  }
  return cmp ? Math.round(-100 + 200 * match / cmp) : null;
}
export function debt(days, endDate, needH, n = 14) {
  let t = 0;
  for (const d of datesBack(endDate, n)) { const s = logged(days, d); if (s) t += Math.max(0, needH - (Number(s.hrs) || 0)); }
  return Math.round(t * 10) / 10;
}
const lastLogged = (days, endDate, n) => datesBack(endDate, 14).filter(d => logged(days, d)).slice(-n).map(d => logged(days, d));
export function usualBed(days, endDate) {
  const v = lastLogged(days, endDate, 7).map(s => nightMin(s.start)).sort((a, b) => a - b);
  if (v.length < 3) return null;
  const h = v.length >> 1;
  return v.length % 2 ? v[h] : Math.round((v[h - 1] + v[h]) / 2);
}
export function manyShortNights(days, endDate) {
  return lastLogged(days, endDate, 7).filter(s => Number(s.hrs) < 5).length >= 5;
}
export function nightRows(days, naps, endDate, step, n = 14) {
  return datesBack(endDate, n).map(date => {
    const s = logged(days, date);
    const hrs = s ? Number(s.hrs) || 0 : null, bed = s ? nightMin(s.start) : null;
    return {
      date, bed, up: s ? nightMin(s.end) : null, hrs,
      good: !!s && hrs >= 7 && bed <= step + 30,
      nap: (naps || []).some(p => p.end - p.start >= 5 * 60000 && ymd(new Date(p.start)) === date),
    };
  });
}
export function sleepAdvance(plan, days, night, T, cfg, debtH) {
  if (!plan || !plan.on || plan.at === night) return { plan, offerGentler: false, reached: false };
  const seen = Object.keys(days || {}).filter(w => w >= plan.moved && w < night && logged(days, w)).sort().slice(-3);
  const onPlan = seen.length === 3 && seen.every(w => nightMin(logged(days, w).start) <= plan.step + 30);
  const base = Math.max(T.bed, plan.step);
  const next = { ...plan, prev: tonightBed(plan, T), at: night };
  let reached = false, offerGentler = false;
  if (onPlan && base > T.bed) {
    next.step = Math.max(T.bed, base - cfg.stepMin); next.moved = night; next.held = 0;
    next.last = next.step === T.bed ? 'done' : 'moved'; reached = next.last === 'done';
  } else if (base <= T.bed) {
    next.step = T.bed; next.held = 0; next.last = 'target';
  } else {
    next.held = (plan.held || 0) + 1; next.last = 'held';
    if (next.held >= 7 && cfg.stepMin > 10) { offerGentler = true; next.held = 0; }
  }
  if (debtH > 4 && (plan.repay || 0) < 3) { next.extra = 30; next.repay = (plan.repay || 0) + 1; }
  else { next.extra = 0; next.repay = debtH > 4 ? plan.repay || 0 : 0; }
  return { plan: next, offerGentler, reached };
}

/* ---- cues, lines and push rows ---- */
export function sleepState(st, ts) {
  const T = sleepTargets(st.settings.window, st.settings.sleep);
  const plan = st.sleep && st.sleep.plan && st.sleep.plan.on ? st.sleep.plan : null;
  const bedAt = (st.sleep && st.sleep.now && st.sleep.now.at) || null;
  return { T, night: nightOfTs(ts), tonight: tonightBed(plan, T), plan, inBed: !!bedAt, bedAt, forgot: !!bedAt && ts - bedAt > 16 * 3600000 };
}
export const clockOf = (n, h24) => fmtMinOfDay((n + 720) % 1440, h24);
export function routineNames(names) {
  return names.map(n => {
    n = String(n).trim().replace(/\.$/, '');
    return /^[A-Z][A-Z]/.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1);
  }).join(', then ');
}
export function windLine(clockMin, bedMin, names, h24) {
  const head = `It is ${clockOf(clockMin, h24)}. Bed is at ${clockOf(bedMin, h24)}. `;
  return names.length ? `${head}Time for your before bed routine: ${routineNames(names)}.` : `${head}Dim the lights and put the phone down.`;
}
export function sleepCues({ night, tonight, cfg, names, h24 }) {
  const at = n => tsAtNight(night, n), out = [];
  if (cfg.caffeine) { const n = tonight - cfg.cafH * 60; out.push({ kind: 'caf', at: at(n), text: `It is ${clockOf(n, h24)}. Have your last coffee now, so it is gone by bed at ${clockOf(tonight, h24)}.`, button: null }); }
  if (cfg.windDownMin > 0) { const n = tonight - cfg.windDownMin, nm = names.slice(0, 2); out.push({ kind: 'wind', at: at(n), text: windLine(n, tonight, nm, h24), button: nm.length ? 'habits' : null }); }
  out.push({ kind: 'bed', at: at(tonight), text: 'It is bed time. Tap when you are in.', button: 'bed' });
  out.push({ kind: 'late', at: at(tonight + 90), text: 'It is late. Going to bed now still beats the plan.', button: 'bed' });
  return out.sort((a, b) => a.at - b.at);
}
export function dueCue(cues, ts, said, night) {
  const c = cues.filter(x => x.at <= ts).pop();
  return c && ts < c.at + 3600000 && said[c.kind] !== night ? c : null;
}
// shortcut: northern months Nov to Feb, no location; upgrade when the app knows where he is
export const isWinter = date => { const m = Number(String(date).slice(5, 7)); return m >= 11 || m <= 2; };
export function upLine(upTs, wakeTs, wakeMin, h24, { rest, winter }) {
  if (rest) return '';
  if (upTs <= wakeTs + 30 * 60000) return winter ? 'On time. Switch on the brightest light you have.' : 'On time. Get outside for ten minutes of daylight.';
  return `You are up. The clock has been running since ${clockOf(wakeMin, h24)}.`;
}
export function planSay(s, { debtH, stepMin, h24 }) {
  const { plan, tonight } = s, bed = clockOf(tonight, h24);
  if (s.forgot) return `Did you go to bed at ${fmtClock(s.bedAt, h24)}?`;
  if (s.inBed) return 'Sleep well. I will log you when you are up.';
  if (!plan) return '';
  if (plan.extra > 0) return `You are ${debtH} hours short over two weeks, so tonight is 30 minutes earlier.`;
  switch (plan.last) {
    case 'moved': return `Three nights on plan. Tonight moves ${stepMin} minutes earlier.`;
    case 'held': return `Tonight holds at ${bed}. Three nights on plan move it earlier.`;
    case 'done': return `${bed}. The plan is done.`;
    case 'target': return 'You are at your target bedtime. Keep it there.';
    default: return `Your plan starts tonight at ${bed}.`;
  }
}
export const NAP_ALARM_BODY = 'Your 25 minutes are up. Get up now and the afternoon is still yours.';
export function sleepPushRows(st, ts, names, nap, h24) {
  const cfg = st.settings.sleep;
  if (!cfg.push) return [];
  const s = sleepState(st, ts), rows = [];
  if (s.plan && !s.inBed) {
    const night = s.night;
    sleepCues({ night, tonight: s.tonight, cfg, names, h24 }).filter(c => c.at > ts)
      .forEach(c => rows.push({ dedupe_key: 'sleep' + c.kind + ':' + night, send_at: new Date(c.at).toISOString(), title: 'Sleep', body: c.text, tag: 'hq-sleep' }));
  }
  if (nap && nap.lastStart + NAP_ALARM_MIN * 60000 > ts) rows.push({ dedupe_key: 'napalarm:' + nap.lastStart, send_at: new Date(nap.lastStart + NAP_ALARM_MIN * 60000).toISOString(), title: 'Nap', body: NAP_ALARM_BODY, tag: 'hq-sleep' });
  return rows;
}
