/* The Sleep window (tonight's bedtime, the last 14 nights, regularity and debt) and, in task 11, the plan setup window. */
import { S } from './store.js';
import * as E from './engine.js';
import { openModal } from './ui.js';
import { today, addDays, ymd, fmtClock } from './util.js';
import { nightChart } from './charts.js';
import { fieldHtml, setField, wakeField } from './focusfield.js';
import * as SC from './sleepcalc.js';

const h24 = () => S().settings.clock24 !== false;
let win = null;
export const closeSleepWindows = () => { if (win) { win.close(); win = null; } };
const napSessions = () => { const a = E.napActivity(false); return a ? a.sessions.filter(s => s.end).map(s => ({ start: s.start, end: s.end })) : []; };
const dur = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
const delta = (d, unit, goodWhenUp) => (d ? `<span class="md ${(d > 0) === goodWhenUp ? 'up' : 'dn'}">${d > 0 ? '+' : '-'}${Math.abs(d)}${unit}<span>vs last week</span></span>` : '');

/** Everything the window shows at a moment, from state alone. */
function model(ts) {
  const st = S(), s = SC.sleepState(st, ts), cfg = st.settings.sleep, h = h24(), T = s.T, plan = s.plan;
  const end = ymd(new Date(ts)), naps = napSessions(), ctx = { debtH: SC.debt(st.days, end, cfg.needH), stepMin: cfg.stepMin, h24: h };
  const tonightTs = SC.tsAtNight(s.night, s.tonight), windTs = SC.tsAtNight(s.night, s.tonight - (cfg.windDownMin || 45));
  let label = 'Bed tonight', fig = SC.clockOf(s.tonight, h);
  if (s.inBed) { const m = Math.max(0, Math.floor((ts - s.bedAt) / 60000)); label = 'Asleep for'; fig = `${Math.floor(m / 60)}<small>h</small>${String(m % 60).padStart(2, '0')}<small>m</small>`; }
  else if (ts >= windTs && ts < tonightTs) { label = 'Bed in'; fig = dur(tonightTs - ts); }
  const diff = plan && plan.prev != null && plan.prev !== s.tonight ? plan.prev - s.tonight : 0;
  const target = SC.clockOf(T.bed, h);
  const eta = s.inBed ? `In bed at <b>${fmtClock(s.bedAt, h)}</b>. Your day starts at <b>${SC.clockOf(T.wake, h)}</b>.`
    : plan && plan.step > T.bed ? `Plan ends at <b>${target}</b>. About ${SC.etaPhrase(SC.etaDays(plan.step, T.bed, cfg.stepMin))} at this pace.`
    : `Your target is <b>${target}</b>, and you are on it.`;
  const reg = SC.regularity(st.days, naps, end), regPrev = SC.regularity(st.days, naps, addDays(end, -7));
  const debtNow = ctx.debtH, debtPrev = SC.debt(st.days, addDays(end, -7), cfg.needH);
  return { s, cfg, h, label, fig, diff, eta, say: SC.planSay(s, ctx), naps, end, reg, regPrev, debtNow, debtPrev,
    asleep: s.inBed ? (ts - s.bedAt) / 60000 : 0, napping: !!(E.napActivity(false) || {}).isRunning };
}

function bodyHtml(m, ts) {
  const { s, cfg, h } = m, ended = !m.s.inBed;
  const rows = SC.nightRows(S().days, m.naps, m.end, s.plan ? s.plan.step : s.T.bed);
  const none = !rows.some(r => r.bed != null);
  const reg = m.reg == null ? '<span class="v-null">Log four nights to see this.</span>' : `<div class="figrow"><div class="v">${m.reg}</div>${m.regPrev != null ? delta(m.reg - m.regPrev, '', true) : ''}</div>`;
  const debtD = delta(Math.round((m.debtNow - m.debtPrev) * 10) / 10, 'h', false);
  const acts = s.inBed ? (s.forgot ? '' : '<button type="button" class="btn primary big" data-act="sleep.up">I\'m up</button>')
    : s.forgot ? '' : '<button type="button" class="btn primary" data-act="sleep.bed">Going to bed</button>';
  return `${s.inBed ? `<div class="sl-night" aria-hidden="true">${fieldHtml(Math.min(1, m.asleep / (cfg.needH * 60)), cfg.needH, false, '', { tone: 'night' })}</div>` : ''}
    <div class="sl-top"><p class="lbl" id="sl-lbl">${m.label}</p>
      <div class="figrow"><div class="fig" id="sl-fig">${m.fig}</div>${m.diff ? `<span class="md ${m.diff > 0 ? 'up' : 'dn'}">${m.diff > 0 ? '-' : '+'}${Math.abs(m.diff)}m<span>vs last night's plan</span></span>` : ''}</div>
      <p class="eta">${m.eta}</p></div>
    ${ended ? `<div class="chart">${none ? '<p class="chart-empty">Log tonight and your bars will appear.</p>' : ''}${nightChart(rows, { target: s.T.bed, wake: s.T.wake, h24: h })}
      <div class="key"><span><i style="background:#36D6F5"></i>On plan, 7h or more</span><span><i style="background:#F5B84B"></i>Short or late</span><span><i style="background:#FF4FD8;border-radius:50%"></i>Nap</span></div></div>` : ''}
    <div class="two"><div><p class="lbl">Regularity</p>${reg}</div>
      <div><p class="lbl">Sleep debt, 14 nights</p><div class="figrow"><div class="v">${m.debtNow}<small>h</small></div>${debtD}</div></div></div>
    <div class="acts">${s.forgot ? '<button type="button" class="btn primary" data-act="sleep.forgotYes">Yes</button><button type="button" class="btn" data-act="sleep.forgotNo">Not tonight</button>' : acts}
      ${s.inBed ? '' : `<button type="button" class="btn" data-act="sleep.nap">${m.napping ? 'Stop nap' : 'Nap'}</button>`}
      <button type="button" class="lnk" data-act="sleep.edit">Edit nights</button></div>`;
}

export function openSleepWindow() {
  closeSleepWindows();
  const m = model(Date.now());
  let timer = 0;
  win = openModal({
    title: 'Sleep', say: m.say, body: bodyHtml(m, Date.now()), footer: '',
    onMount: el => {
      el.classList.add('slm'); wakeField();
      timer = setInterval(() => {
        if (!el.isConnected) { clearInterval(timer); return; }
        const n = model(Date.now()), lbl = el.querySelector('#sl-lbl'), fig = el.querySelector('#sl-fig');
        if (lbl && lbl.textContent !== n.label) lbl.textContent = n.label;
        if (fig && fig.innerHTML !== n.fig) fig.innerHTML = n.fig;
        const ff = el.querySelector('.sl-night .ff'); if (ff) setField(ff, Math.min(1, n.asleep / (n.cfg.needH * 60)), n.cfg.needH, false);
      }, 30000);
    },
    onClose: () => { clearInterval(timer); win = null; }
  });
  return win;
}
