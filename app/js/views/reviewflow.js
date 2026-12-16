/* REVIEW FLOW: the orb asks one question at a time (startReview), and the same questions as one form (openForm). */
import { S, save } from '../store.js';
import * as E from '../engine.js';
import { registerActions, openModal, closeModal, toast, retype } from '../ui.js';
import { fieldHtml, wakeField } from '../focusfield.js';
import { icon } from '../icons.js';
import { esc, today, addDays, fmtDate, fmtDur, fmtClock } from '../util.js';
import { objectiveRows, debriefExecHtml, effLineHtml, L } from '../flows.js';
import {
  weekKey, weekShift, weekRange, fmtRange, halfOf, halfShift, halfName, halfDefault, halfText, ordinal, clause, reviewDay,
  stepsFor, fieldsFor, answerOf, setAnswer, firstOpenStep, isAnswered, recallFor, daysList, ringFor, periodStats, firstDue
} from '../reviewcalc.js';

const TITLE = { day: 'Close the day', week: 'Weekly review', half: 'Half-year review' };
const CHOICE = { choice2: [['Yes', 1, 'y'], ['No', 0, 'n']], choice3: [['Yes', 'yes', 'y'], ['Partly', 'part', 'p'], ['No', 'no', 'n']] };
const WORD = { 1: 'Yes', 0: 'No', yes: 'Yes', part: 'Partly', no: 'No' };
const defKey = (scale, key) => key || (scale === 'day' ? today() : scale === 'week' ? ((firstDue({ date: today(), min: E.nowMinutes() }) || {}).scale === 'week' ? firstDue({ date: today(), min: E.nowMinutes() }).key : weekKey()) : halfDefault());

/* ── one answer, saved the moment it changes ── */
function commit(scale, key, k, value, sub) {
  if (!setAnswer(scale, key, k, value, sub)) return false;
  E.invalidate(); save(); return true;
}
/** A text field that saves 400 ms after the last keystroke, and at once on flush (step change, close). */
function writer(scale, getKey) {
  let pend = null, timer = 0;
  const flush = () => { clearTimeout(timer); if (pend) { const p = pend; pend = null; commit(p.scale, p.key, p.k, p.v, p.sub); } };
  return { flush, put: (k, v, sub) => { if (pend && (pend.k !== k || pend.sub !== sub || pend.key !== getKey())) flush(); pend = { scale, key: getKey(), k, v, sub }; clearTimeout(timer); timer = setTimeout(flush, 400); } };
}

/* ── answer controls (shared by the flow and the form) ── */
const rk = (scale, key, k, sub, cur, label) => {
  const ring = ringFor(scale, key, k, sub);
  return `<div class="rvw-rk" role="group" aria-label="${esc(label)}">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${cur === n ? 'on' : ''} ${ring === n ? 'was' : ''}" data-rate="${esc(k)}" data-sub="${esc(sub || '')}" data-n="${n}" aria-label="${esc(label)}: ${n} of 5" aria-pressed="${cur === n}">${n}</button>`).join('')}</div>`;
};
function controlHtml(scale, key, f, { flow }) {
  const a = answerOf(scale, key, f.k), ph = f.ph || '';
  if (f.kind === 'text') return `<textarea class="input rvw-ta" rows="${flow ? 3 : 2}" maxlength="4000" placeholder="${esc(ph)}" aria-label="${esc(f.ask || f.label)}" data-text="${esc(f.k)}">${esc(a || '')}</textarea>`;
  if (f.kind === 'line') return `<input class="input" maxlength="300" placeholder="${esc(ph)}" aria-label="${esc(f.ask || f.label)}" data-text="${esc(f.k)}" value="${esc(a || '')}">`;
  if (f.kind === 'num') return `<input class="input" type="number" min="0" max="1440" placeholder="${esc(ph)}" aria-label="${esc(f.ask || f.label)}" data-text="${esc(f.k)}" value="${a || ''}">`;
  if (f.kind === 'rate') return rk(scale, key, f.k, '', a, f.label);
  if (f.kind === 'pair') return `<div class="rvw-rates">${f.pairs.map(p => `<div class="rvw-rr"><span>${esc(p.label)}</span>${rk(scale, key, p.k, '', answerOf(scale, key, p.k), p.label)}</div>`).join('')}</div>`;
  if (f.kind === 'rates') { const o = a || {}; return `<div class="rvw-rates">${f.rows.map(n => `<div class="rvw-rr"><span>${esc(n)}</span>${rk(scale, key, f.k, n, o[n], n)}</div>`).join('')}</div>`; }
  if (CHOICE[f.kind]) return `<div class="rvw-choice">${CHOICE[f.kind].map(([l, v, t]) => `<button type="button" class="${t} ${a === v ? 'on' : ''}" data-choice="${esc(f.k)}" data-v="${v}" aria-pressed="${a === v}">${l}</button>`).join('')}</div>`;
  return '';
}
/** Wire the controls inside `root`. `after(kind)` runs once an answer is saved (the flow uses it to move on). */
function wireControls(root, scale, getKey, w, after = () => {}) {
  root.addEventListener('click', e => {
    const r = e.target.closest('[data-rate]');
    if (r && root.contains(r)) {
      w.flush();
      const k = r.dataset.rate, sub = r.dataset.sub || undefined, cur = +r.dataset.n, was = (sub ? (answerOf(scale, getKey(), k) || {})[sub] : answerOf(scale, getKey(), k));
      const v = was === cur && (sub || false) ? 0 : cur;
      commit(scale, getKey(), k, v, sub);
      r.parentNode.querySelectorAll('button').forEach(b => { const on = +b.dataset.n === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      after('rate', k); return;
    }
    const c = e.target.closest('[data-choice]');
    if (c && root.contains(c)) {
      w.flush();
      const raw = c.dataset.v, v = /^\d$/.test(raw) ? +raw : raw;
      commit(scale, getKey(), c.dataset.choice, v);
      c.parentNode.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b === c); b.setAttribute('aria-pressed', b === c); });
      after('choice', c.dataset.choice);
    }
  });
  root.addEventListener('input', e => { const t = e.target.closest('[data-text]'); if (t && root.contains(t)) { w.put(t.dataset.text, t.value); if (t.tagName === 'TEXTAREA') grow(t); } });
  root.addEventListener('change', e => { const t = e.target.closest('[data-text]'); if (t && root.contains(t)) w.flush(); });
  root.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('[data-text]')) w.flush(); });
}
const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(240, t.scrollHeight + 2) + 'px'; };

/** Five small dots, `v` lit, `was` ringed. */
export const dotsHtml = (v, was = 0) => `<span class="rvw-d5" role="img" aria-label="${v || 0} of 5">${[1, 2, 3, 4, 5].map(n => `<b class="${n <= Math.round(v || 0) ? 'on' : ''} ${was === n ? 'was' : ''}"></b>`).join('')}</span>`;

/* ── the text of a review, for Copy as text ── */
export function reviewText(scale, key) {
  if (scale === 'half') return halfText(key);
  const head = scale === 'day' ? `Close the day, ${fmtDate(key)}` : `Weekly review, ${fmtRange(key)}`, lines = [head, ''];
  fieldsFor(scale, key).forEach(f => {
    const a = answerOf(scale, key, f.k);
    if (f.kind === 'rates' || f.kind === 'pair') { const o = a || {}; const bits = Object.keys(o).map(n => `${n} ${o[n]}`); if (bits.length) lines.push(`${f.label}: ${bits.join(', ')}`); }
    else if (a !== undefined && a !== '' ) lines.push(`${f.label}: ${CHOICE[f.kind] ? WORD[a] : a}`);
  });
  return lines.join('\n');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it wherever you keep your notes.', '', { kind: 'good', ms: 3000 }); }
  catch { toast('Your browser blocked the clipboard.', '', { kind: 'bad' }); }
}

/* ══════════════════════ THE ORB FLOW ══════════════════════ */
export function startReview(scale, key) {
  key = defKey(scale, key);
  let steps = stepsFor(scale, key), idx = Math.max(0, firstOpenStep(scale, key, steps)), seen = idx, timer = 0, form, body, foot;
  const resumed = idx > 0, w = writer(scale, () => key), n = () => steps.length;
  const rk1 = step => answerOf(scale, key, step.k);

  const closing = () => {
    if (scale === 'day') return 'That is the day closed. See you tomorrow.';
    if (scale === 'half') return 'That is the half done. It is saved, and I will show it again when the next half closes.';
    const one = (S().weekRatings[key] || {})._one;
    return one ? `Week done. Next week, your one thing is ${clause(one)}.` : `Week done. See you next ${fmtDate(reviewDay(key), { weekday: 'long' })}.`;
  };
  const dots = () => `<div class="rvw-dots">${steps.map((s, i) => `<button type="button" data-go="${i}" class="${isAnswered(scale, key, s) ? 'done' : ''} ${i === idx ? 'cur' : ''}" ${i === idx ? 'aria-current="step"' : ''} ${i > seen ? 'disabled' : ''} aria-label="Question ${i + 1}"></button>`).join('')}</div>`;
  const footHtml = () => idx >= n()
    ? `<span class="grow"></span><button type="button" class="btn ghost" data-do="copy">${icon('copy')} Copy as text</button><button type="button" class="btn primary" data-act="modal.close">Done</button>`
    : `${dots()}<span class="grow"></span><button type="button" class="btn ghost" data-do="back" ${idx === 0 ? 'disabled' : ''}>Back</button><button type="button" class="btn ghost" data-do="next">Skip</button><button type="button" class="btn primary" data-do="next">${idx === n() - 1 ? 'Done' : 'Next'}</button>`;

  const stepHtml = s => {
    const rec = s.kind === 'text' || s.kind === 'line' ? recallFor(scale, key, s.k) : null;
    const days = scale === 'week' && (s.k === '_w' || s.k === '_l') ? daysList(key) : [];
    return `<div class="rvw-ans rvw-in">${controlHtml(scale, key, s, { flow: true })}
      ${rec ? `<p class="rvw-recall">${esc(rec.label)}: <button type="button" data-paste="${esc(rec.text)}">${esc(rec.text)}</button></p>` : ''}
      ${days.length ? `<details class="rvw-days"><summary>Your days</summary>${days.map(d => `<button type="button" data-paste="${esc(d.text)}"><b>${esc(d.day)}</b> ${esc(d.text)}</button>`).join('')}</details>` : ''}</div>`;
  };
  const endHtml = () => {
    const rows = [];
    steps.forEach(s => {
      const a = rk1(s); if (a === undefined || a === '' || (typeof a === 'object' && !Object.keys(a).length)) return;
      if (s.kind === 'pair') { s.pairs.forEach(p => { const v = answerOf(scale, key, p.k); if (v) rows.push(`<div><h3>${esc(p.label)}</h3>${dotsHtml(v)}</div>`); }); return; }
      if (s.kind === 'rates') { rows.push(`<div><h3>${esc(s.label)}</h3>${Object.keys(a).map(nm => `<p class="rvw-rbr"><span>${esc(nm)}</span>${dotsHtml(a[nm])}</p>`).join('')}</div>`); return; }
      rows.push(`<div><h3>${esc(s.label)}</h3><p>${esc(CHOICE[s.kind] ? WORD[a] : a)}</p></div>`);
    });
    return `<div class="rvw-ans rvw-in"><div class="rvw-rb">${rows.join('') || '<p class="rvw-empty">Nothing was answered this time.</p>'}</div></div>`;
  };

  const render = () => {
    w.flush(); clearTimeout(timer);
    seen = Math.max(seen, idx);
    const end = idx >= n(), s = steps[idx];
    body.innerHTML = end ? endHtml() : stepHtml(s);
    foot.innerHTML = footHtml();
    retype(form, end ? { line: closing(), ask: '' } : { line: resumed && !render.shown ? `Welcome back. We were on the ${ordinal(idx + 1)} question.` : s.beat, ask: s.ask });
    render.shown = true;
    const t = body.querySelector('textarea, input');
    if (t) { if (t.tagName === 'TEXTAREA') grow(t); if (!matchMedia('(pointer: coarse)').matches) t.focus({ preventScroll: true }); }
  };
  const go = i => { idx = Math.max(0, Math.min(n(), i)); render(); };
  const advanceSoon = () => { clearTimeout(timer); timer = setTimeout(() => go(idx + 1), 250); };

  openModal({
    title: TITLE[scale], body: '<div></div>', footer: '<div></div>', cancel: '',
    onMount: el => {
      form = el; form.classList.add('rvw-flow');
      form.insertAdjacentHTML('afterbegin', fieldHtml(1, 4, false, '', { ambient: true })); wakeField();
      body = form.querySelector('.modal-b'); foot = form.querySelector('.modal-f');
      wireControls(body, scale, () => key, w, kind => {
        const s = steps[idx];
        if (kind === 'choice') advanceSoon();
        else if (s.kind === 'rate' || (s.kind === 'pair' && s.pairs.every(p => answerOf(scale, key, p.k)))) advanceSoon();
      });
      body.addEventListener('click', e => {
        const p = e.target.closest('[data-paste]'); if (!p) return;
        const t = body.querySelector('textarea, input[data-text]'); if (!t) return;
        t.value = p.closest('.rvw-days') && t.value.trim() ? t.value.replace(/\s+$/, '') + '\n' + p.dataset.paste : p.dataset.paste;
        w.put(t.dataset.text, t.value); if (t.tagName === 'TEXTAREA') grow(t); t.focus();
      });
      body.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        const t = e.target;
        if (t.tagName === 'TEXTAREA' && !(e.ctrlKey || e.metaKey)) return;
        if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') { e.preventDefault(); w.flush(); go(idx + 1); }
      });
      foot.addEventListener('click', e => {
        const g = e.target.closest('[data-go]'); if (g) { go(+g.dataset.go); return; }
        const d = e.target.closest('[data-do]'); if (!d) return;
        if (d.dataset.do === 'back') go(idx - 1); else if (d.dataset.do === 'next') go(idx + 1); else if (d.dataset.do === 'copy') copyText(reviewText(scale, key));
      });
      render();
    },
    onClose: () => { w.flush(); clearTimeout(timer); }
  });
}

/* ══════════════════════ THE MANUAL FORM ══════════════════════ */
function teleHtml(scale, key) {
  const st = S(), sh = st.settings.modules.shadow, name = esc(L().shadow), c = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
  const dash = v => (v === null || v === undefined || Number.isNaN(v) ? '-' : v);
  if (scale === 'day') {
    const p = periodStats('day', key);
    return [c('Locked in', fmtDur(p.focus)), c('Tasks', p.tasks), c('Habits', p.habitsDue ? `${p.habitsDone}/${p.habitsDue}` : '-'), sh ? c(`XP vs ${name}`, `${p.you} / ${p.shadow}`) : ''].join('');
  }
  if (scale === 'week') {
    const p = periodStats('week', key);
    return [c('Locked in', fmtDur(p.focus)), c('Tasks', p.tasks), c('Habits', p.habitPct === null ? '-' : p.habitPct + '%'), sh ? c('Days won', `${p.w} - ${p.l}`) : '', c('Sleep', p.sleep === null ? '-' : p.sleep + 'h')].join('');
  }
  const p = periodStats('half', key);
  return [c('Locked in', fmtDur(p.focus)), sh ? c('Days won', `${p.w} - ${p.l}`) : '', c('Habits', p.habitPct === null ? '-' : p.habitPct + '%'), c('Tasks', p.tasks), c('Milestones', p.ms), c('Sleep', dash(p.sleep) === '-' ? '-' : p.sleep + 'h')].join('');
}
export function openForm(scale, key) {
  key = defKey(scale, key);
  const cur = () => (scale === 'day' ? today() : scale === 'week' ? weekKey() : halfOf(today()));
  let form, body, saved = '';
  const w = writer(scale, () => key);
  const shift = n => (scale === 'day' ? addDays(key, n) : scale === 'week' ? weekShift(key, n) : halfShift(key, n));
  const label = () => (scale === 'day' ? fmtDate(key) : scale === 'week' ? fmtRange(key) : halfName(key));
  const mark = () => { saved = fmtClock(Date.now(), S().settings.clock24 !== false); const el = form.querySelector('.rvw-saved'); if (el) el.textContent = `Saved ${saved}`; };
  const draw = () => {
    const mission = scale === 'day' && key === today() && S().settings.modules.mission, m = mission ? E.missionFor(key) : null;
    const fields = fieldsFor(scale, key);
    body.innerHTML = `<div class="rvw-per"><button type="button" class="icon-btn sm" data-per="-1" aria-label="Older">${icon('left')}</button>
        ${scale === 'day' ? `<label class="rvw-pd"><span>${esc(label())}</span><input type="date" value="${key}" max="${today()}" aria-label="Pick a day"></label>` : `<span class="rvw-pt">${esc(label())}</span>`}
        <button type="button" class="icon-btn sm" data-per="1" aria-label="Newer" ${key >= cur() ? 'disabled' : ''}>${icon('right')}</button></div>
      <div class="rvw-tele">${teleHtml(scale, key)}</div>
      ${m ? `<div><div class="label" style="margin-bottom:6px">Tick off what you finished</div><div id="debrief-obj">${objectiveRows(m)}</div></div><div id="debrief-exec">${debriefExecHtml(key)}</div>` : ''}
      ${scale === 'day' ? `<div class="rvw-eff"><div class="label">Efficacy</div><div id="debrief-eff" class="eff-line">${effLineHtml(key)}</div></div>` : ''}
      <div class="rvw-fgrid">${fields.map(f => {
        const wide = !['line', 'num', 'rate'].includes(f.kind);
        return `<div class="${wide ? 'full' : ''}"><label>${esc(f.label)}</label>${controlHtml(scale, key, { ...f, ask: f.label }, { flow: false })}</div>`;
      }).join('')}</div>`;
    body.querySelectorAll('textarea').forEach(grow);
    if (saved) mark();
  };
  openModal({
    title: TITLE[scale], wide: true, cancel: '', body: '<div></div>',
    footer: `<span class="rvw-saved"></span><span class="grow"></span><button type="button" class="btn primary" data-act="modal.close">Done</button>`,
    onMount: el => {
      form = el; form.classList.add('rvw-form'); body = form.querySelector('.modal-b');
      if (scale === 'day' && key === today()) { S().game.notif.debrief = key; }
      wireControls(body, scale, () => key, w, () => mark());
      body.addEventListener('input', e => { if (e.target.closest('[data-text]')) { clearTimeout(mark.t); mark.t = setTimeout(mark, 450); } });
      body.addEventListener('click', e => {
        const p = e.target.closest('[data-per]'); if (!p || p.disabled) return;
        w.flush(); key = shift(+p.dataset.per); draw();
      });
      body.addEventListener('change', e => { const d = e.target.closest('.rvw-pd input'); if (d && d.value && d.value <= today()) { w.flush(); key = d.value; draw(); } });
      body.addEventListener('click', e => { const d = e.target.closest('.rvw-pd span'); if (d) { const i = d.parentNode.querySelector('input'); try { i.showPicker(); } catch { i.focus(); } } });
      draw();
    },
    onClose: () => {
      w.flush();
      if (scale === 'day') { const pen = E.socialPenalty(key), sm = (S().journal[key] || {}).sm; if (pen > 0) toast(`${sm} minutes of social media cost you ${pen} XP.`, '', { kind: 'bad', ms: 5000 }); }
    }
  });
}

registerActions({
  'review.start': d => startReview(d.scale || 'day', d.key),
  'review.form': d => { closeModal(); openForm(d.scale || 'day', d.key); },
  'debrief.open': () => startReview('day')
});
