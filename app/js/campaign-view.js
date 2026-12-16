/* Campaign windows: the start flow (four steps, hold to sign), the Campaign window, the ease and force majeure windows and the record.
   Every window is the house openModal. The draft of a campaign being written lives in this module, never in S(): nothing is stored until it is signed. */
import { S } from './store.js';
import * as E from './engine.js';
import * as CC from './campcalc.js';
import { openModal, registerActions, runAction, switchHtml, segHtml, toast, retype, confirmDialog } from './ui.js';
import { swHtml, redrawSegs } from './segslide.js';
import * as Orb from './orb.js';
import * as fx from './fx.js';
import { esc, today, addDays, fmtDate, fmtMinOfDay, clamp, dateOf, daysBetween } from './util.js';

const h24 = () => S().settings.clock24 !== false;
const long = d => fmtDate(d, { day: 'numeric', month: 'long' });
const ASKS = ['How hard should this be?', 'These are your rules. Take out the ones you will not keep, and raise the ones you will.', 'How long, and when do you begin?', 'Write it down. This is the line I will read back to you when it gets hard.'];
const CHIPS = ['stand up, drink water, and begin with five minutes.', 'eat after the first block, not before.', 'open the task and write one line.'];
const PLEDGE = 'I will lock in, even when I am tired or hungry.';

/* ══════════════════════ THE START FLOW ══════════════════════ */
let draft = null, ctl = null, formEl = null, soft = null, softT = 0, ez = null, ezEl = null;

const ctx = () => E.campCtx();
const startsToday = () => { const w = E.winMinutes(); return E.nowMinutes() < w.start + w.total / 3; };
const startDate = () => (draft.starts === 'today' && startsToday() ? today() : addDays(today(), 1));
const slipsOf = () => CC.slipsFor(draft.len, draft.preset);
const theme = () => (CC.PRESETS[draft.preset].red ? 'The theme turns red.' : 'Your own theme stays.');
const bad = () => CC.validate(draft.rules, ctx());
const nRules = () => Object.keys(draft.rules).length;
const endDate = () => addDays(startDate(), draft.len - 1);
const defaultOf = id => { const r = CC.rule(id), c = ctx(), v = r.vals[1] ?? r.vals[0]; return id === 'floor' ? CC.floorMin(c.hours, v) : v; };
/** Any pick that leaves the preset makes it Custom. */
const custom = () => { if (draft.preset !== 'custom') { draft.preset = 'custom'; if (!draft.lenTouched) draft.len = CC.PRESETS.custom.len; if (!draft.nameTouched) draft.name = ''; } };

function statusLine() {
  const b = bad();
  if (b) return b;
  if (draft.preset === 'custom') return 'Custom: your own picks, at least three rules and never softer than Normal.';
  return `${CC.PRESETS[draft.preset].label}: ${nRules()} rules, ${slipsOf()} slips, ${draft.len} days. ${theme()}`;
}
const presetSw = () => swHtml(segHtml('cmp.preset', [['normal', 'Normal'], ['hard', 'Hard'], ['war', 'War'], ['custom', 'Custom']], draft.preset), 'cmp-preset');
const nav = (next = true) => `<div class="cmp-nav"><button type="button" class="btn ghost" data-act="cmp.back" ${draft.step === 1 ? 'hidden' : ''}>Back</button>${next ? `<button type="button" class="btn primary" data-act="cmp.next" ${draft.step === 2 && bad() ? 'disabled' : ''}>Next</button>` : ''}</div>`;

function ruleRow(r) {
  const tgt = ez || draft, on = r.id in tgt.rules, v = tgt.rules[r.id], core = r.core ? '<span class="cmp-core">CORE</span>' : '';
  const sg = soft === r.id;
  const step = r.unit == null ? '<span class="cmp-step none"></span>'
    : `<div class="cmp-step"><button type="button" data-act="cmp.step" data-id="${r.id}" data-d="-1" aria-label="Less" ${on ? '' : 'disabled'}>-</button>${sg ? '<b class="cmp-soft">Too soft</b>' : `<b>${on ? CC.fmtVal(r.id, v) : CC.fmtVal(r.id, defaultOf(r.id))}</b>`}<button type="button" data-act="cmp.step" data-id="${r.id}" data-d="1" aria-label="More" ${on ? '' : 'disabled'}>+</button></div>`;
  return `<div class="cmp-rule ${on ? '' : 'off'}" data-rule="${r.id}"><span class="cmp-nm">${esc(r.pick)}${core}</span>${step}${switchHtml('cmp.rule', on, `data-id="${r.id}" aria-label="${esc(r.pick)}"`)}</div>`;
}
const summary = (withNav) => `<aside class="cmp-sum"><div class="cmp-big"><span class="cmp-figure">${slipsOf()}</span><small>slips</small></div>
  <dl><dt>Rules</dt><dd>${nRules()}</dd><dt>Length</dt><dd>${draft.len} days</dd><dt>Force majeure</dt><dd>${CC.PRESETS[draft.preset].fm}</dd><dt>Starts</dt><dd>${esc(fmtDate(startDate()))}</dd><dt>Ends</dt><dd>${esc(fmtDate(endDate()))}</dd></dl>
  <p class="cmp-lockl">Easing a rule or ending early takes seven days to come into effect.</p>${withNav ? nav() : ''}</aside>`;

const startsSw = t => { const h = swHtml(segHtml('cmp.starts', [['today', 'Today'], ['tomorrow', 'Tomorrow']], t ? draft.starts : 'tomorrow'), 'cmp-starts'); return t ? h : h.replace('data-v="today"', 'data-v="today" disabled'); };
function bodyHtml() {
  const top = `<p class="cmp-st">New campaign · ${draft.step} of 4</p>`;
  if (draft.step === 1) return `${top}${presetSw()}<p class="cmp-status">${esc(statusLine())}</p>${nav()}`;
  if (draft.step === 2) return `${top}${presetSw()}<p class="cmp-status">${esc(statusLine())}</p>
    <div class="cmp-cols"><div class="cmp-rules">${CC.offered(ctx()).map(ruleRow).join('')}</div>${summary(true)}</div>`;
  if (draft.step === 3) {
    const t = startsToday();
    return `${top}<div class="cmp-f"><label>Length</label><div class="cmp-len">${swHtml(segHtml('cmp.len', [['14', '14'], ['30', '30'], ['60', '60'], ['90', '90']], String(draft.len)), 'cmp-len')}<input class="input cmp-lenin" type="number" min="7" max="120" value="${draft.len}" data-cmp="len" aria-label="Days" inputmode="numeric"><span class="cmp-unit">days</span></div></div>
      <div class="cmp-f"><label>Starts</label><div class="cmp-len">${startsSw(t)}<span class="cmp-end">Ends ${esc(fmtDate(endDate()))}</span></div></div>
      <div class="cmp-f"><label>Name</label><input class="input" data-cmp="name" maxlength="30" value="${esc(draft.name || `${CC.PRESETS[draft.preset].label} campaign`)}" aria-label="Name"></div>${nav()}`;
  }
  return `${top}<div class="cmp-f"><label>Your pledge</label><input class="input" data-cmp="pledge" maxlength="140" value="${esc(draft.pledge)}" aria-label="Your pledge"></div>
    <div class="cmp-f"><label>When I feel hungry or tired at the start, I will</label><input class="input" data-cmp="ifthen" maxlength="140" value="${esc(draft.ifThen)}" aria-label="When I feel hungry or tired at the start, I will"></div>
    <div class="cmp-chips">${CHIPS.map(c => `<button type="button" data-act="cmp.chip" data-t="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <p class="cmp-status" id="cmp-s4">${esc(`${CC.PRESETS[draft.preset].label}. ${nRules()} rules, ${slipsOf()} slips, ${draft.len} days. Locked until ${long(endDate())}.`)}</p>
    <button type="button" class="cmp-hold" id="cmp-hold" aria-label="Hold to sign"><svg aria-hidden="true"><rect pathLength="1"></rect></svg><span>Hold to sign</span></button>
    <div class="cmp-nav"><button type="button" class="btn ghost" data-act="cmp.back">Back</button></div>`;
}

function paint(still = false) {
  const el = formEl, dyn = el.querySelector('#cmp-dyn');
  redrawSegs(dyn, bodyHtml(), still);
  el.classList.toggle('s4', draft.step === 4);
  const t = ASKS[draft.step - 1], h = el.querySelector('h3.wt');
  if (h && h.textContent.trim() !== t) { h.textContent = t; el.setAttribute('aria-label', t); if (fx.motion() !== 'off') Orb.speak(t.split(/\s+/).length, 40); }
  if (draft.step === 4) wireHold(el.querySelector('#cmp-hold'));
}
const go = d => { draft.step = clamp(draft.step + d, 1, 4); paint(); };

/** Hold to sign: 1.5 s of pressing fills the button's own edge. Letting go early drains it and signs nothing. */
function wireHold(btn) {
  if (!btn) return;
  const rect = btn.querySelector('rect'), MS = 1500;
  let raf = 0, t0 = 0, p = 0, done = false, key = false;
  const set = v => { p = v; rect.style.strokeDashoffset = String(1 - v); };
  const drain = () => { cancelAnimationFrame(raf); raf = 0; btn.classList.add('drain'); set(0); };
  const finish = () => {
    done = true; raf = 0;
    const date = startDate(), w = E.winMinutes();
    const err = E.startCampaign({ preset: draft.preset, rules: draft.rules, len: draft.len, start: date, name: draft.name, pledge: { text: draft.pledge, ifThen: draft.ifThen } });
    const s = btn.parentElement.querySelector('#cmp-s4');
    if (err) { done = false; if (s) s.textContent = err; drain(); return; }
    const line = date === today() ? 'Signed. Day one is today, and your rules count from now.' : `Signed. Day one starts tomorrow at ${fmtMinOfDay(w.start, h24())}.`;
    btn.classList.add('signed'); btn.querySelector('span').textContent = line;
    toast(line, '', { ms: 6000, kind: 'good' });
    setTimeout(() => { if (ctl) ctl.close(); }, 1200);
  };
  const step = now => { p = Math.min(1, (now - t0) / MS); set(p); if (p >= 1) finish(); else raf = requestAnimationFrame(step); };
  const start = () => { if (done || raf) return; btn.classList.remove('drain'); const s = btn.parentElement.querySelector('#cmp-s4'); if (s && !bad()) s.textContent = statusLine4(); t0 = performance.now() - p * MS; raf = requestAnimationFrame(step); };
  const stop = () => { if (!done && raf) drain(); };
  btn.addEventListener('pointerdown', e => { if (e.button) return; try { btn.setPointerCapture(e.pointerId); } catch {} start(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => btn.addEventListener(n, stop));
  btn.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); key = true; start(); } else if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); });
  btn.addEventListener('keyup', e => { if (key && (e.key === ' ' || e.key === 'Enter')) { key = false; stop(); } });
  btn.addEventListener('blur', () => { key = false; stop(); });
  btn.addEventListener('contextmenu', e => e.preventDefault());
}
const statusLine4 = () => `${CC.PRESETS[draft.preset].label}. ${nRules()} rules, ${slipsOf()} slips, ${draft.len} days. Locked until ${long(endDate())}.`;

function openStart() {
  const c = S().game.campaign;
  if (c.on) { runAction(c.rules ? 'campaign.open' : 'campaign.conclude'); return; }
  const cx = ctx();
  draft = { step: 1, preset: 'hard', rules: CC.presetRules('hard', cx), len: CC.PRESETS.hard.len, starts: startsToday() ? 'today' : 'tomorrow', name: '', pledge: PLEDGE, ifThen: CHIPS[0], lenTouched: false, nameTouched: false };
  ctl = openModal({
    title: ASKS[0], footer: '', wide: true, body: '<div id="cmp-dyn"></div>',
    onMount: el => {
      formEl = el; el.classList.add('lvm', 'cmp');
      redrawSegs(el.querySelector('#cmp-dyn'), bodyHtml(), true);
      el.addEventListener('input', e => {
        const k = e.target.dataset && e.target.dataset.cmp; if (!k) return;
        if (k === 'name') { draft.name = e.target.value; draft.nameTouched = true; }
        else if (k === 'pledge') draft.pledge = e.target.value;
        else if (k === 'ifthen') draft.ifThen = e.target.value;
        else if (k === 'len') { const n = parseInt(e.target.value); if (n >= 7 && n <= 120) { draft.len = n; draft.lenTouched = true; const en = el.querySelector('.cmp-end'); if (en) en.textContent = `Ends ${fmtDate(endDate())}`; } }
      });
      el.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.cmp === 'len') { const n = clamp(parseInt(e.target.value) || draft.len, 7, 120); draft.len = n; draft.lenTouched = true; paint(true); } });
    },
    onClose: () => { clearTimeout(softT); draft = null; ctl = null; formEl = null; soft = null; }
  });
}

registerActions({
  'campaign.new': openStart,
  'cmp.back': () => draft && go(-1),
  'cmp.next': () => { if (draft && !(draft.step === 2 && bad())) go(1); },
  'cmp.preset': d => {
    if (!draft) return;
    const P = CC.PRESETS[d.v]; draft.preset = d.v;
    if (d.v !== 'custom') draft.rules = CC.presetRules(d.v, ctx());
    if (!draft.lenTouched) draft.len = P.len;
    if (!draft.nameTouched) draft.name = '';
    paint();
  },
  'cmp.rule': d => {
    const t = ez || draft; if (!t) return;
    if (!ez) custom();
    if (d.id in t.rules) delete t.rules[d.id]; else t.rules[d.id] = defaultOf(d.id);
    ez ? paintEz() : paint();
  },
  'cmp.step': d => {
    const t = ez || draft; if (!t || !(d.id in t.rules)) return;
    const r = CC.rule(d.id), to = t.rules[d.id] + (+d.d) * r.step, again = () => (ez ? paintEz() : paint(true));
    if (r.dir * (to - CC.softest(d.id, ctx())) < 0) {          // past the softest the preset allows
      soft = d.id; clearTimeout(softT); softT = setTimeout(() => { soft = null; if (ez || draft) again(); }, 1200); again(); return;
    }
    if (to < r.min || to > r.max) return;
    if (!ez) custom();
    t.rules[d.id] = to; again();
  },
  'cmp.len': d => { draft.len = +d.v; draft.lenTouched = true; paint(true); },
  'cmp.starts': d => { draft.starts = d.v; paint(true); },
  'cmp.chip': d => { draft.ifThen = d.t; const i = formEl.querySelector('[data-cmp="ifthen"]'); if (i) i.value = d.t; }
});

/* ══════════════════════ THE CAMPAIGN WINDOW ══════════════════════ */
let cw = null, fmPick = null;
const hmText = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}` : `${m}m`; };
const BAR_RULES = ['floor', 'long', 'breaks', 'folds', 'exec', 'habits'];
function cell(r, f) {
  const n = r.n, clock = m => fmtMinOfDay(m, h24());
  const pct = v => `<span class="cmp-pb"><i style="width:${clamp(n ? v / n * 100 : 0, 0, 100)}%"></i></span>`;
  switch (r.id) {
    case 'floor': return [pct(f.focusMin), hmText(f.focusMin)];
    case 'long': return [pct(f.longestMin), hmText(f.longestMin)];
    case 'breaks': return [pct(f.escapeMin).replace('<span class="cmp-pb">', '<span class="cmp-pb warn">'), hmText(f.escapeMin)];
    case 'folds': return [pct(f.folds), `${f.folds} of ${n}`];
    case 'exec': return [pct(f.exec || 0), `${f.exec || 0}%`];
    case 'habits': return [pct(f.habitsPct || 0), f.habitsPct == null ? 'none due' : `${f.habitsPct}%`];
    case 'start': return [`<span class="cmp-at">${r.now != null && !r.skip ? clock(r.now) : ''}</span>`, ''];
    case 'social': return ['', `${f.social}m`];
    default: return ['', ''];
  }
}
const STATE = { held: ['Held', 'h'], open: ['Open', 'o'], risk: ['At risk', 'k'], broken: ['Broken', 'b'] };
function yesterday() {
  const c = S().game.campaign, Y = addDays(today(), -1), row = S().game.days[Y];
  if (!row || !row.cr || Y < c.start) return '';
  const [t, k] = row.cr.fm ? ['Excused', 'g'] : row.v === 'R' ? ['Rest', 'g'] : row.cr.c === 0 ? ['Held', 'h'] : [row.cr.c === 1 ? '-1' : '-0.5', 'b'];
  return `<span class="cmp-d ${k}">${t}<span>yesterday</span></span>`;
}
function lineOf(td, st) {
  if (st.past) return 'You are past the line. This ends as a defeat, so finish it honestly.';
  if (td.cost === 1) return 'Today already costs a slip. Hold the rest anyway, because the record shows everything.';
  const broke = td.rows.find(r => r.state === 'broken');
  if (td.cost === 0.5 && broke) return `${broke.label} broke, so today costs half a slip. The day is not lost.`;
  const open = td.rows.filter(r => r.state === 'open' || r.state === 'risk');
  const core = open.find(r => r.id === 'floor' || r.id === 'exec');
  if (core) return core.id === 'floor' ? 'Your focus floor is still open.' : 'Your mission is still open.';
  return open.length ? `${open[0].label} is still open.` : 'That is the day done right.';
}
function pending() {
  const c = S().game.campaign, t = today();
  return (c.eased || []).filter(e => e.eff > t).map(e => {
    const d = fmtDate(e.eff);
    if (e.id === 'end') return `The campaign stands down on ${d}.`;
    const r = CC.rule(e.id); if (!r) return '';
    return e.to === false ? `${r.pick} is dropped on ${d}.` : `${r.pick} eases to ${r.unit == null ? 'on' : CC.fmtVal(e.id, e.to)} on ${d}.`;
  }).filter(Boolean);
}
function cwHtml() {
  const g = S().game, c = g.campaign, t = today(), td = E.campaignToday(), st = E.campaignStanding(), f = E.campaignFacts(t);
  const kinds = CC.dayKinds(c, g.days, t), ti = kinds.findIndex(k => k.k === 't');
  const rows = td.rows.map(r => { const [bar, val] = cell(r, f), [w, k] = STATE[r.state] || STATE.open;
    return `<div class="cmp-r"><span>${esc(r.label)}</span><span class="cmp-mid">${bar}</span><span class="cmp-val"><b>${esc(val)}</b><em class="${k}">${w}</em></span></div>`; }).join('');
  return `<div class="cmp-top"><div class="cmp-big"><span class="cmp-figure" id="cmp-fig">${Math.round(st.left * 10) / 10}</span><small>of ${c.slips} slips left</small></div>${yesterday()}</div>
    <p class="cmp-line">${esc(lineOf(td, st))}</p>
    <div class="cmp-bars" style="--n:${kinds.length}" role="img" aria-label="One bar for each day of the campaign">${kinds.map((k, i) => `<i class="${k.k}" style="--i:${i}" title="${esc(fmtDate(k.date))}"></i>`).join('')}</div>
    <div class="cmp-axis"><span>${esc(fmtDate(c.start, { day: 'numeric', month: 'short' }))}</span>${ti >= 0 ? `<span class="cmp-today" style="left:${(ti + 0.5) / kinds.length * 100}%">Today</span>` : ''}<span>${esc(fmtDate(E.campEnd(c), { day: 'numeric', month: 'short' }))}</span></div>
    <div class="cmp-rows">${rows}</div>${pending().map(p => `<p class="cmp-pend">${esc(p)}</p>`).join('')}`;
}
function openCampaign() {
  const c = S().game.campaign;
  if (!c.on) { runAction('campaign.new'); return; }
  if (!c.rules) { runAction('campaign.conclude'); return; }
  if (cw) cw.close();
  const td = E.campaignToday(), st = E.campaignStanding(), day = td.day;
  const title = day < 1 ? `Your campaign starts on ${fmtDate(c.start)}.` : td.held === td.total ? `Day ${Math.min(day, c.len)} of ${c.len}. All ${td.total} rules held.` : `Day ${Math.min(day, c.len)} of ${c.len}. ${td.held} of ${td.total} rules held so far.`;
  const left = E.fmLeft();
  cw = openModal({
    title, wide: true, body: `<div id="cmp-cw">${cwHtml()}</div>`,
    footer: `<button type="button" class="btn" data-act="campaign.fm" ${left ? '' : 'disabled title="No force majeure left"'}>Declare force majeure</button><button type="button" class="btn" data-act="campaign.ease">Ask to ease a rule</button>${E.canConclude() ? '<button type="button" class="btn primary" data-act="campaign.conclude">Conclude campaign</button>' : ''}`,
    onMount: el => { el.classList.add('lvm', 'cmp', 'cw'); },
    onClose: () => { cw = null; }
  });
}

/* ══════════════════════ EASE AND FORCE MAJEURE ══════════════════════ */
/** A sub-window opens over nothing: the Campaign window shuts first and comes back when it closes. */
const reopenAfter = open => { const was = !!cw; if (cw) cw.close(); return { was, back: () => { if (was && S().game.campaign.on) openCampaign(); } }; };

function openEase() {
  const c = S().game.campaign; if (!E.isV2()) return;
  const r = reopenAfter(), t = today();
  const eff = CC.easeEffective({ today: t, now: Date.now(), signedAt: c.pledge.at, end: E.campEnd(c), past: E.campaignStanding().past });
  const line = eff === t ? 'Every change takes effect now.' : `Harder takes effect now. Easier takes effect on ${fmtDate(eff)}.`;
  ez = { rules: { ...E.campaignRules(t) }, end: false };
  const html = () => `<p class="cmp-status">${esc(line)}</p><div class="cmp-rules">${CC.offered(ctx()).map(ruleRow).join('')}
    <div class="cmp-rule end"><span class="cmp-nm">End the campaign early</span><span class="cmp-step none"></span>${switchHtml('cmp.end', ez.end, 'aria-label="End the campaign early"')}</div></div>`;
  ezEl = null;
  openModal({
    title: 'Which rule do you want to change?', submit: 'Ask', cancel: 'Cancel', wide: true, body: `<div id="cmp-ez">${html()}</div>`,
    onMount: el => { ezEl = el; el.classList.add('lvm', 'cmp', 'cz'); redrawSegs(el.querySelector('#cmp-ez'), html(), true); ezEl._html = html; },
    onSubmit: (d, form) => {
      const cur = E.campaignRules(t), changes = {};
      CC.offered(ctx()).forEach(rule => {
        const id = rule.id, was = cur[id], now = ez.rules[id];
        if (was !== undefined && now === undefined) changes[id] = false;
        else if (now !== undefined && now !== was) changes[id] = now;
      });
      const res = E.requestChange(changes, ez.end);
      if (res.err) { retype(form, { line: res.err }); return false; }
      const ends = ez.end, d2 = fmtDate(res.eff);
      if (res.eff === t && !ends) toast('Done', 'Your rules are harder from now on.', { kind: 'good', ms: 6000 });
      else if (ends) toast('Asked', `The campaign stands down on ${d2}. Until then, every rule still counts.`, { ms: 8000 });
      else toast('Asked', `That takes effect on ${d2}. Until then, the rules stand.`, { ms: 8000 });
    },
    onClose: () => { clearTimeout(softT); soft = null; ez = null; ezEl = null; r.back(); }
  });
}
const paintEz = () => { if (ezEl) redrawSegs(ezEl.querySelector('#cmp-ez'), ezEl._html(), true); };

function openFm() {
  const c = S().game.campaign; if (!E.isV2() || E.fmLeft() <= 0) return;
  const r = reopenAfter(), t = today(), Y = addDays(t, -1);
  const canY = E.fmYesterdayOpen() && E.campCovers(Y) && !c.fmUsed[Y];
  let which = 'today'; fmPick = v => { which = v; };
  const seg = () => swHtml(segHtml('cmp.fmday', [['today', 'Today'], ['yesterday', 'Yesterday']], which).replace('data-v="yesterday"', canY ? 'data-v="yesterday"' : 'data-v="yesterday" disabled'), 'cmp-fm');
  openModal({
    title: 'Force majeure is for real emergencies. What happened?', submit: 'Excuse the day', cancel: 'Cancel', wide: false,
    body: `<p class="cmp-status">You have ${CC.numWord(E.fmLeft())} left in this campaign.</p><div class="cmp-f"><div id="cmp-fmsw">${seg()}</div></div>
      <div class="cmp-f"><label>What happened</label><input class="input" name="why" maxlength="140" required autofocus></div>`,
    onMount: el => { el.classList.add('lvm', 'cmp', 'cf'); },
    onSubmit: (d, form) => {
      if (!String(d.why || '').trim()) { retype(form, { line: 'Write what happened first.' }); return false; }
      const err = E.declareForceMajeure(which === 'today' ? t : Y, d.why);
      if (err) { retype(form, { line: err }); return false; }
      toast('Noted', E.voice('campaign-fm'), { ms: 6000 });
    },
    onClose: () => { fmPick = null; r.back(); }
  });
}

registerActions({
  'campaign.open': openCampaign, 'campaign.ease': openEase, 'campaign.fm': openFm,
  'cmp.end': () => { if (ez) { ez.end = !ez.end; paintEz(); } },
  'cmp.fmday': d => { if (fmPick) fmPick(d.v); }
});

/* ══════════════════════ CONCLUDING AND THE RECORD ══════════════════════ */
async function conclude() {
  const c = S().game.campaign;
  if (!c.rules) { runAction('campaign.conclude'); return; }
  const st = E.campaignStanding();
  if (!(await confirmDialog({ title: `Conclude ${c.name}?`, ok: 'Conclude', body: `${st.held} of ${c.len} days held, ${Math.round(st.used * 10) / 10} of ${c.slips} slips used. It goes to Review and your own theme returns.` }))) return;
  if (cw) cw.close();
  E.concludeCampaign();
  const g = S().game; openRecord(g.campaigns[g.campaigns.length - 1].n);
}
function openRecord(n) {
  const e = S().game.campaigns.find(x => x.n === n && x.outcome); if (!e) return;
  const title = E.cueLine('campaign-end', E.campaignEndVars(e));
  const ids = CC.RULES.map(r => r.id).filter(id => e.byRule && e.byRule[id]);
  const w0 = E.winMinutes().start, bars = ids.map((id, i) => {
    const r = e.byRule[id], pct = r.n ? Math.round(r.held / r.n * 100) : 0, lbl = CC.dailyLabel(id, e.rules[id], { w0, h24: h24(), crit: e.preset === 'war' });
    return `<div class="cmp-hb"><span>${esc(lbl)}</span><span class="cmp-hbar"><i style="--c:${pct < 70 ? 'var(--bad)' : 'var(--good)'};width:${pct}%;--i:${i}"></i></span><b>${pct}%</b></div>`;
  }).join('');
  const tile = (k, v) => `<div><b>${v}</b><span>${k}</span></div>`;
  const fm = Object.keys(e.fmUsed || {}).sort().map(d => `<p>${esc(fmtDate(d))}: ${esc(e.fmUsed[d])}</p>`).join('');
  const eased = (e.eased || []).map(x => {
    const day = daysBetween(e.start, dateOf(x.at)) + 1, r = CC.rule(x.id);
    return `<p>${x.id === 'end' ? `You asked to stand down on day ${day}.` : `${esc(r ? r.pick : x.id)} eased on day ${day}.`}</p>`;
  }).join('');
  openModal({
    title, wide: true, footer: '<button type="button" class="btn primary" data-act="modal.close">Close</button>',
    body: `<p class="cmp-st">Campaign ${e.n} · ${esc(e.outcome)}</p>
      <div class="cmp-big"><span class="cmp-figure">${e.held}</span><small>of ${e.len} days held</small></div>
      <div class="cmp-hbs">${bars}</div>
      <div class="cmp-tiles">${tile('Locked in', Math.round(e.hours) + 'h')}${tile('Longest run', `${e.best} days`)}${tile('Slips', `${Math.round(e.slips.used * 10) / 10} of ${e.slips.allowed}`)}${tile('Rest', e.rest)}${tile('Force majeure', e.fm)}</div>
      ${fm || eased ? `<div class="cmp-notes">${fm}${eased}</div>` : ''}
      <div class="cmp-pledge">${esc(e.pledge.text)}<span>Signed ${esc(long(dateOf(e.pledge.at)))}</span></div>`,
    onMount: el => el.classList.add('lvm', 'cmp', 'rec')
  });
}
registerActions({ 'campaign.end': conclude, 'campaign.record': d => openRecord(+d.n) });
