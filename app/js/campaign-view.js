/* Campaign windows: the start flow (four steps, hold to sign), the Campaign window, the ease and force majeure windows and the record.
   Every window is the house openModal. The draft of a campaign being written lives in this module, never in S(): nothing is stored until it is signed. */
import { S } from './store.js';
import * as E from './engine.js';
import * as CC from './campcalc.js';
import { openModal, registerActions, runAction, switchHtml, segHtml, toast } from './ui.js';
import { swHtml, redrawSegs } from './segslide.js';
import * as Orb from './orb.js';
import * as fx from './fx.js';
import { esc, today, addDays, fmtDate, fmtMinOfDay, clamp } from './util.js';

const h24 = () => S().settings.clock24 !== false;
const long = d => fmtDate(d, { day: 'numeric', month: 'long' });
const ASKS = ['How hard should this be?', 'These are your rules. Take out the ones you will not keep, and raise the ones you will.', 'How long, and when do you begin?', 'Write it down. This is the line I will read back to you when it gets hard.'];
const CHIPS = ['stand up, drink water, and begin with five minutes.', 'eat after the first block, not before.', 'open the task and write one line.'];
const PLEDGE = 'I will lock in, even when I am tired or hungry.';

/* ══════════════════════ THE START FLOW ══════════════════════ */
let draft = null, ctl = null, formEl = null, soft = null, softT = 0;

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
  const on = r.id in draft.rules, v = draft.rules[r.id], core = r.core ? '<span class="cmp-core">CORE</span>' : '';
  const sg = soft === r.id, c = ctx();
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
    if (!draft) return;
    custom();
    if (d.id in draft.rules) delete draft.rules[d.id]; else draft.rules[d.id] = defaultOf(d.id);
    paint();
  },
  'cmp.step': d => {
    if (!draft || !(d.id in draft.rules)) return;
    const r = CC.rule(d.id), to = draft.rules[d.id] + (+d.d) * r.step;
    if (r.dir * (to - CC.softest(d.id, ctx())) < 0) {          // past the softest the preset allows
      soft = d.id; clearTimeout(softT); softT = setTimeout(() => { soft = null; if (draft) paint(true); }, 1200); paint(true); return;
    }
    if (to < r.min || to > r.max) return;
    custom(); draft.rules[d.id] = to; paint(true);
  },
  'cmp.len': d => { draft.len = +d.v; draft.lenTouched = true; paint(true); },
  'cmp.starts': d => { draft.starts = d.v; paint(true); },
  'cmp.chip': d => { draft.ifThen = d.t; const i = formEl.querySelector('[data-cmp="ifthen"]'); if (i) i.value = d.t; }
});
