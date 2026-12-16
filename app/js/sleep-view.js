/* The Sleep window (tonight's bedtime, the last 14 nights, regularity and debt) and, in task 11, the plan setup window. */
import { S, save, touch, resyncClock } from './store.js';
import * as E from './engine.js';
import { openModal, closeModal, runAction, switchHtml, segHtml } from './ui.js';
import { swHtml, redrawSegs } from './segslide.js';
import { pushState } from './notify.js';
import { esc, today, addDays, ymd, fmtClock } from './util.js';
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

/** The plan setup window: one window, not a wizard. Every draft value lives in this closure until Start the plan or Save. */
export function openSleepSetup() {
  closeSleepWindows();
  const st0 = S(), cfg0 = st0.settings.sleep, plan0 = st0.sleep.plan && st0.sleep.plan.on ? st0.sleep.plan : null, h = h24();
  const usual = SC.usualBed(st0.days, ymd(new Date()));
  const d = { needH: cfg0.needH, stepMin: cfg0.stepMin, wind: cfg0.windDownMin > 0, push: cfg0.push, caf: cfg0.caffeine, keep: false, pick: usual == null, hm: '00:00' };
  const canPush = pushState() === 'subscribed';
  const T = () => SC.sleepTargets(S().settings.window, { needH: d.needH });
  const fromMin = () => (d.pick ? SC.nightMin(d.hm) : usual);
  const clk = n => SC.clockOf(n, h);
  const tg = (key, on, label, off = false) => `<div class="tgrow"><span>${label}</span>${switchHtml('ss.' + key, on && !off, `aria-label="${esc(label)}"${off ? ' disabled' : ''}`)}</div>`;
  const inner = () => {
    const t = T(), win = S().settings.window, target = clk(t.bed), wake = clk(t.wake);
    const start = plan0 ? plan0.step : Math.max(fromMin(), t.bed), phrase = SC.etaPhrase(SC.etaDays(start, t.bed, d.stepMin));
    return `${t.conflict && !d.keep ? `<div class="conf"><p class="conf-t">Your day ends after your bedtime</p>
        <p>Your focus day runs to <b>${clk(SC.nightMin(win.end))}</b>, but sleeping ${d.needH} hours means bed at <b>${target}</b>.</p>
        <div class="opts"><button type="button" class="btn primary sm" data-ss="endday">End my day at ${target}</button>${d.needH > 7 ? '<button type="button" class="btn sm" data-ss="seven">Plan for 7 hours</button>' : ''}<button type="button" class="btn ghost sm" data-ss="keep">Keep both</button></div></div>` : ''}
      <div class="q"><p>How much sleep do you need?</p><div class="ctl"><div class="stepper"><button type="button" data-ss="less" aria-label="Less">-</button><b>${d.needH}h</b><button type="button" data-ss="more" aria-label="More">+</button></div></div></div>
      <div class="q"><p>Your day starts at <b>${wake}</b>, so you wake at <b>${wake}</b>. That puts your bed at <b>${target}</b>.</p><div class="ctl"><button type="button" class="edit" data-ss="days">Change your day hours</button></div></div>
      ${plan0 ? '' : usual != null && !d.pick
        ? `<div class="q"><p>You usually go to bed at <b>${clk(usual)}</b>. Start from there?</p><div class="ctl"><button type="button" class="btn primary sm" data-ss="usual">Start from ${clk(usual)}</button><button type="button" class="btn sm" data-ss="pick">Pick a time</button></div></div>`
        : `<div class="q"><p>When do you go to bed most nights?</p><div class="ctl"><input class="input" type="time" name="from" value="${esc(d.hm)}" aria-label="Usual bedtime" style="width:120px"></div></div>`}
      <div class="q"><p>How fast should it move?</p><div class="ctl">${swHtml(segHtml('ss.pace', [['10', 'Gentle'], ['20', 'Steady'], ['30', 'Fast']], String(d.stepMin)), 'sleep-pace')}</div>
        <p class="eta">${phrase ? `<b>${d.stepMin} minutes</b> earlier after every three nights on plan. About <b>${phrase}</b> to ${target}.` : `You are already at ${target}.`}</p></div>
      <div class="q">${tg('wind', d.wind, `Wind-down reminder ${cfg0.windDownMin || 45} minutes before bed`)}${tg('push', d.push, canPush ? 'Notify this device' : 'Notify this device. Turn on notifications in Settings first.', !canPush)}${tg('caf', d.caf, 'Last coffee reminder')}</div>`;
  };
  openModal({
    title: 'Your sleep plan', submit: plan0 ? 'Save' : 'Start the plan',
    left: plan0 ? '<button type="button" class="btn danger" data-ss="stop">Stop the plan</button>' : '',
    body: `<div id="ss-dyn">${inner()}</div>`,
    onMount: el => {
      el.classList.add('slm', 'slm-set');
      const dyn = el.querySelector('#ss-dyn'), redraw = () => redrawSegs(dyn, inner());
      dyn.addEventListener('input', e => { if (e.target.name === 'from') { d.hm = e.target.value || '00:00'; const p = dyn.querySelector('.eta'); if (p) p.outerHTML = inner().match(/<p class="eta">[\s\S]*?<\/p>/)[0]; } });
      dyn.addEventListener('click', e => {
        const b = e.target.closest('[data-ss], [data-act^="ss."]'); if (!b || b.disabled) return;
        const k = b.dataset.ss || b.dataset.act.slice(3);
        if (k === 'less') d.needH = Math.max(7, d.needH - .5);
        else if (k === 'more') d.needH = Math.min(9, d.needH + .5);
        else if (k === 'seven') d.needH = 7;
        else if (k === 'keep') d.keep = true;
        else if (k === 'endday') { if (E.lockedPath('settings.window.end')) return; S().settings.window.end = SC.nightClock(T().bed); E.invalidate(); resyncClock(); save(); }
        else if (k === 'days') { closeModal(); runAction('nav.go', { tab: 'settings' }); return; }
        else if (k === 'pick') d.pick = true;
        else if (k === 'usual') d.pick = false;
        else if (k === 'pace') d.stepMin = +b.dataset.v;
        else if (k === 'wind') d.wind = !d.wind;
        else if (k === 'push') d.push = !d.push;
        else if (k === 'caf') d.caf = !d.caf;
        redraw();
      });
      el.querySelector('.modal-f .left')?.addEventListener('click', e => {
        if (!e.target.closest('[data-ss="stop"]')) return;
        const s = S(); if (s.sleep.plan) s.sleep.plan = touch({ ...s.sleep.plan, on: false });
        E.invalidate(); save(); closeModal();
      });
    },
    onSubmit: () => {
      const st = S(), c = st.settings.sleep;
      Object.assign(c, { needH: d.needH, stepMin: d.stepMin, windDownMin: d.wind ? 45 : 0, push: d.push, caffeine: d.caf });
      const t = SC.sleepTargets(st.settings.window, c), cur = st.sleep.plan;
      if (cur && cur.on) st.sleep.plan = touch({ ...cur });
      else { const from = fromMin(), n = SC.nightOfTs(Date.now()); st.sleep.plan = touch({ on: true, from, step: Math.max(from, t.bed), at: n, moved: n, held: 0, extra: 0, repay: 0, prev: Math.max(from, t.bed), last: 'start' }); }
      E.invalidate(); save();
    }
  });
}
