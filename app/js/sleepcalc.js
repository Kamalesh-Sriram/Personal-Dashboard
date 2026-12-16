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
