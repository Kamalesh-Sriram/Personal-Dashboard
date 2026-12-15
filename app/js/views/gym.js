/* GYM: what to do next, and how each lift is going, from your training
   history (Hevy sync, or a file from Hevy, Strong or openGym). The numbers
   are worked out in gymcalc.js. */
import { S, save } from '../store.js';
import { registerActions, openModal, closeModal, toast, confirmDialog, segHtml } from '../ui.js';
import { icon } from '../icons.js';
import { esc, fmtDur, fmtClock } from '../util.js';
import { ui, refresh } from '../bus.js';
import { lineChart } from '../charts.js';
import * as Gym from '../gym.js';
import * as G from '../gymcalc.js';
import * as Sync from '../sync.js';
import * as fx from '../fx.js';
import { swHtml } from '../segslide.js';

const FILES = '.csv,.json,text/csv,text/plain,application/json';
const cfg = () => S().gym;
const fmtDay = ts => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtFull = ts => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const tonnes = kg => (kg >= 10000 ? (kg / 1000).toFixed(1) + ' t' : Math.round(kg).toLocaleString() + ' kg');
const setText = s => (s.kg > 0 ? `${G.fmtKg(s.kg)} kg × ${s.reps || 0}` : s.reps ? `${s.reps} reps` : s.sec ? `${s.sec}s` : '-');
const ago = ts => { const d = Math.floor((Date.now() - ts) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : d < 70 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`; };
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

let wired = false, asked = false;
function ensure() {
  if (!wired) { wired = true; Gym.onGym(() => { if (ui.tab === 'gym') refresh(); }); }
  if (!Gym.cached()) { Gym.load().then(() => { if (ui.tab === 'gym') refresh(); }); return false; }
  if (!asked) {
    asked = true;
    // connected: top up quietly when the tab opens, at most every half hour
    Gym.checkConfigured().then(ok => { const d = Gym.cached(); if (ok && d && Date.now() - (d.syncedAt || 0) > 30 * 60000) Gym.syncAll(); });
    Gym.resolveNames();
  }
  return true;
}

function setupHtml() {
  const s = Gym.status, signed = Sync.signedIn();
  return `<div class="card gym-setup">
      <div class="h3">Bring in your training history</div>
      <p class="muted">Two ways. Either works on its own.</p>
      <div class="gym-ways">
        <div><div class="label">Import a file</div>
          <p class="hint">A backup from openGym (Settings > Data & backup > Export backup), or the CSV export from Hevy or Strong. It is read on this device and stays here. Import a newer one any time.</p>
          <label class="btn primary">${icon('upload')} Choose file<input type="file" accept="${FILES}" data-change="gym.file" hidden></label></div>
        <div><div class="label">Sync by itself</div>
          <p class="hint">From Hevy (needs Hevy Pro for its API key), from an openGym server you run yourself, or from openGym backups in a bucket or a WebDAV folder. Each keeps the tab up to date without importing files.</p>
          ${!signed ? `<p class="hint">Turn on sync first (Settings > Sync): the keys are kept on your site, and it only answers when you are signed in.</p><button class="btn sm" data-act="nav.go" data-tab="settings" data-sub="sync">Open sync settings</button>`
            : s.configured || s.opengym ? `<button class="btn" data-act="gym.sync" ${s.busy ? 'disabled' : ''}>${icon('refresh')} ${s.busy ? esc(s.progress || 'Syncing') : `Sync from ${s.configured ? 'Hevy' : 'openGym'}`}</button>`
            : `<p class="hint">Add <b>HEVY_API_KEY</b>, or <b>OPENGYM_URL</b> and <b>OPENGYM_TOKEN</b>, or the <b>OPENGYM_S3_</b> or <b>OPENGYM_DAV_</b> settings for openGym backups, to your site's environment variables in Netlify and redeploy. The steps for each are in HOW-TO-USE.md.</p>
               <button class="btn sm" data-act="gym.check">${icon('refresh')} Check again</button>`}</div>
      </div>
      ${s.error ? `<div class="notice bad">${esc(s.error)}</div>` : ''}
    </div>`;
}

const goal = () => Math.max(1, Math.min(14, Number(cfg().weekGoal) || 3));

/* ── the coach: your next session, exercise by exercise ── */
/** What to do, as (sets) x (reps) | (weight). */
function target(it) {
  if (it.kind === 'time' || (!it.kg && !it.reps && it.sec)) return `${it.sets} x ${it.sec || it.last.sec || 0}s`;
  return it.kg > 0 ? `${it.sets} x ${it.reps} | ${G.fmtKg(it.kg)} kg` : `${it.sets} x ${it.reps}`;
}
function coachHtml(workouts) {
  const split = cfg().split.length ? cfg().split : G.guessSplit(workouts), mine = cfg().split.length > 0;
  // a session you picked holds until a newer workout is logged, then the cycle takes over again
  const latest = workouts.reduce((m, w) => Math.max(m, w.start), 0), p = cfg().pick;
  const pick = p && p.after >= latest && split[p.slot] && split[p.slot] === p.title ? p.slot : null;
  const n = G.nextWorkout(workouts, split, pick);
  const head = (right = '') => `<div class="card-h"><span class="eyebrow">Next workout</span>${right}
      <button class="btn sm ghost" data-act="gym.split">${icon('edit')} ${mine ? 'Edit split' : 'Set your split'}</button></div>`;
  if (!n || !n.title) return `${head()}<div class="empty">Tell the dashboard your split and it will line up your next session from the last time you did it.</div>`;
  return `${head(`<span class="tiny dim">${n.slot + 1} of ${n.of} in your split</span>`)}
    <div class="coach-h"><b class="coach-t">${esc(n.title)}</b>
      <span class="coach-last">${n.lastDone ? `last done ${ago(n.lastDone)}` : 'not done before'}</span></div>
    <div class="coach-split" role="group" aria-label="Choose the session">${split.map((t, i) => `<button class="${i === n.slot ? 'on' : ''} ${i === n.due && n.due !== n.slot ? 'due' : ''}" data-act="gym.pick" data-i="${i}" aria-pressed="${i === n.slot}" title="${i === n.due ? 'Up next in your split' : ''}">${esc(t)}</button>`).join('')}</div>
    ${n.items.length ? `<div class="list coach-list">${n.items.map(it => `<button class="li coach-row" data-act="gym.exercise" data-key="${esc(it.key)}" ${it.key ? '' : 'disabled'}>
        <div class="grow"><div class="row"><b class="ell">${esc(it.name)}</b></div></div>
        <div class="coach-do"><b>${esc(target(it).split(' | ')[0])}</b>${target(it).includes(' | ') ? `<span>${esc(target(it).split(' | ')[1])}</span>` : ''}</div></button>`).join('')}</div>
`
      : `<div class="empty">No earlier workout called "${esc(n.title)}" was found, so there is nothing to build it from. Check the names in your split.</div>`}`;
}

/* ── lift progress: a line per exercise you choose to follow ── */
const C_UP = [52, 211, 153], C_FLAT = [242, 193, 76], C_DOWN = [255, 90, 78];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
/* rising lines go green, falling ones red, level ones gold, by how fast they move */
const trendColor = (d, ref) => { const t = Math.max(-1, Math.min(1, d / Math.max(1e-9, Math.abs(ref)) / 0.04)); return t >= 0 ? mix(C_FLAT, C_UP, t) : mix(C_FLAT, C_DOWN, -t); };
const fmtSec = v => (v >= 60 ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : `${Math.round(v)}s`);
const METRICS = {
  kg:    { name: 'Top set', get: s => s.top.kg || 0, fmt: v => `${G.fmtKg(v)} kg`, axis: v => G.fmtKg(v), unit: 'kg' },
  e1rm:  { name: 'Est. max', get: s => s.e1rm, fmt: v => `${G.fmtKg(Math.round(v * 2) / 2)} kg`, axis: v => G.fmtKg(Math.round(v)), unit: 'kg' },
  vol:   { name: 'Volume', get: s => s.vol, fmt: v => tonnes(v), axis: v => Math.round(v).toLocaleString(), unit: 'kg' },
  reps:  { name: 'Best set', get: s => Math.max(0, ...s.sets.map(x => x.reps || 0)), fmt: v => `${v} reps`, axis: v => String(Math.round(v)), unit: 'reps' },
  total: { name: 'Total reps', get: s => s.reps, fmt: v => `${v} reps`, axis: v => String(Math.round(v)), unit: 'reps' },
  sec:   { name: 'Longest set', get: s => Math.max(0, ...s.sets.map(x => x.sec || 0)), fmt: fmtSec, axis: fmtSec, unit: 'time' }
};
const metricsFor = e => (e.sessions.some(x => (x.top.kg || 0) > 0) ? ['kg', 'e1rm', 'vol'] : e.sessions.some(x => x.reps > 0) ? ['reps', 'total'] : ['sec']);
/** The exercises on charts: the ones you chose, or your most logged one until you choose. */
function tracked(exs) {
  const has = new Set(exs.map(e => e.key)), t = (cfg().track || []).filter(x => has.has(x.key));
  if (t.length) return t;
  const first = (cfg().focus || []).find(k => has.has(k)) || ([...exs].sort((a, b) => b.sessions.length - a.sessions.length)[0] || {}).key;
  return first ? [{ key: first }] : [];
}
/** Make the default list real before changing it. */
const trackList = () => { const d = Gym.cached(), exs = d ? G.exercises(d.workouts) : []; const t = tracked(exs).map(x => ({ ...x })); S().gym.track = t; return t; };
/** A monotone curve through the points (it never overshoots, so the peak drawn is the real one). */
function monotone(P) {
  const n = P.length; if (n < 2) return '';
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = P[i + 1][0] - P[i][0]; m[i] = (P[i + 1][1] - P[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${P[0][0].toFixed(2)},${P[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${(P[i][0] + h).toFixed(2)},${(P[i][1] + t[i] * h).toFixed(2)} ${(P[i + 1][0] - h).toFixed(2)},${(P[i + 1][1] - t[i + 1] * h).toFixed(2)} ${P[i + 1][0].toFixed(2)},${P[i + 1][1].toFixed(2)}`; }
  return d;
}
const niceStep = r => { const raw = r / 3, mag = Math.pow(10, Math.floor(Math.log10(raw || 1))); return [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw) || 10 * mag; };
function trackCard(e, ti, i, count, exs, draw) {
  const ms = metricsFor(e), mk = ms.includes(ti.m) ? ti.m : ms[0], M = METRICS[mk];
  const ses = e.sessions.slice(-24), vals = ses.map(M.get), n = vals.length;
  const W = 600, H = 200;
  const tg = targetOf(e.key, mk), reached = !!tg && (tg.hit || Math.max(...e.sessions.map(M.get)) >= tg.v);
  const lo0 = Math.min(...vals, tg ? tg.v : Infinity), hi0 = Math.max(...vals, tg ? tg.v : -Infinity), span = (hi0 - lo0) || Math.max(1, hi0 * 0.1);
  const step = niceStep(span * 1.3), lo = Math.max(0, Math.floor((lo0 - span * 0.15) / step) * step), hi = Math.ceil((hi0 + span * 0.3) / step) * step;
  const y = v => (hi - v) / ((hi - lo) || 1) * H, x = k => (n < 2 ? W / 2 : k / (n - 1) * W);
  const P = vals.map((v, k) => [x(k), y(v)]);
  const slope = k => (n < 2 ? 0 : k === 0 ? vals[1] - vals[0] : k === n - 1 ? vals[k] - vals[k - 1] : (vals[k + 1] - vals[k - 1]) / 2);
  const col = vals.map((v, k) => trendColor(slope(k), v));
  const line = monotone(P), area = line ? `${line} L${W},${H} L0,${H} Z` : '';
  const ticks = []; for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  const inT = mk === 'vol' && hi >= 10000, unit = inT ? 't' : M.unit, axis = inT ? v => (v / 1000).toFixed(1).replace(/\.0$/, '') : M.axis;
  const id = `lt${i}`, last = n - 1;
  const pctX = k => (n < 2 ? 50 : k / (n - 1) * 100), pctY = v => (v - lo) / ((hi - lo) || 1) * 100;
  const opts = [...exs].sort((a, b) => a.name.localeCompare(b.name)).map(x => `<option value="${esc(x.key)}" ${x.key === e.key ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  const detail = sx => (mk === 'vol' ? `${sx.sets.length} sets · ${tonnes(sx.vol)}` : mk === 'total' ? `${sx.sets.length} sets · ${sx.reps} reps` : setText(sx.top));
  return `<section class="card lt-card${draw ? ' draw' : ''}">
      <div class="lt-h">
        <select class="input lt-sel" data-change="gym.trackKey" data-i="${i}" aria-label="Exercise to follow">${opts}</select>
        <button class="icon-btn sm lt-tg-btn${tg ? ' on' : ''}" data-act="gym.target" data-i="${i}" data-key="${esc(e.key)}" data-m="${mk}" title="${tg ? `Target ${esc(M.fmt(tg.v))}` : 'Set a target'}" aria-label="${tg ? `Change the target of ${esc(M.fmt(tg.v))}` : 'Set a target'}">${icon('crosshair')}</button>
        ${count > 1 ? `<button class="icon-btn sm" data-act="gym.trackDel" data-i="${i}" title="Stop following ${esc(e.name)}" aria-label="Stop following ${esc(e.name)}">${icon('x')}</button>` : ''}
        ${i === count - 1 ? `<button class="btn sm ghost" data-act="gym.trackAdd" ${count >= exs.length ? 'disabled' : ''}>${icon('plus')} Add exercise</button>` : ''}
      </div>
      ${ms.length > 1 ? `<div class="lt-ms">${swHtml(segHtml('gym.trackMetric', ms.map(k => [k, METRICS[k].name]), mk, 'm').replaceAll('data-act="gym.trackMetric"', `data-act="gym.trackMetric" data-i="${i}"`), 'lt-ms-' + i, { label: 'What to plot' })}</div>` : ''}
      <div class="lt-chart" style="--lc:${rgb(col[last])}">
        <div class="lt-y" aria-hidden="true"><span class="lt-unit">${unit}</span>${ticks.map(v => `<span style="bottom:${pctY(v)}%">${axis(v)}</span>`).join('')}</div>
        <div class="lt-plot">
          ${ticks.map(v => `<i class="lt-grid" style="bottom:${pctY(v)}%"></i>`).join('')}
          <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="0">${col.map((c, k) => `<stop offset="${(n < 2 ? 0 : k / (n - 1)).toFixed(4)}" stop-color="${rgb(c)}"/>`).join('')}</linearGradient>
              <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
              <mask id="${id}m" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#${id}f)"/></mask>
            </defs>
            ${area ? `<path class="lt-area" d="${area}" fill="url(#${id}g)" mask="url(#${id}m)"/>` : ''}
            ${line ? `<path class="lt-glow" d="${line}" stroke="url(#${id}g)" vector-effect="non-scaling-stroke"/><path class="lt-line" d="${line}" stroke="url(#${id}g)" vector-effect="non-scaling-stroke"/>` : ''}
          </svg>
          ${tg ? `<i class="lt-target${reached ? ' hit' : ''}" style="bottom:${pctY(tg.v)}%"><span>${reached ? 'Target reached' : 'Target'} ${esc(M.fmt(tg.v))}</span></i>` : ''}
          ${ses.map((sx, k) => `<button type="button" class="lt-hit" style="left:${n < 2 ? 0 : (k - .5) / (n - 1) * 100}%;width:${n < 2 ? 100 : 100 / (n - 1)}%" data-act="gym.trackPoint" aria-label="${esc(fmtFull(sx.ts))}: ${esc(M.fmt(vals[k]))}">
              <span class="lt-tip ${pctX(k) > 75 ? 'end' : pctX(k) < 25 ? 'start' : ''}" style="--x:${pctX(k)}%;bottom:${pctY(vals[k])}%"><b>${esc(M.fmt(vals[k]))}</b><small>${esc(fmtDay(sx.ts))} · ${esc(detail(sx))}</small></span>
              <i class="lt-dot" style="bottom:${pctY(vals[k])}%;--mc:${rgb(col[k])}"></i></button>`).join('')}
        </div>
        <div class="lt-x" aria-hidden="true">${n > 1 ? `<span>${fmtDay(ses[0].ts)}</span>${n > 4 ? `<span>${fmtDay(ses[Math.floor(last / 2)].ts)}</span>` : ''}<span>${fmtDay(ses[last].ts)}</span>` : `<span>${fmtDay(ses[0].ts)}</span>`}</div>
      </div>
    </section>`;
}
/* ── targets: one per exercise and measure, a dashed line on its chart, a celebration when you reach it ── */
const targetOf = (key, m) => ((cfg().targets || {})[key] || {})[m] || null;
function openTarget(key, m, i) {
  const d = Gym.cached(), e = d && G.exercises(d.workouts).find(x => x.key === key), M = METRICS[m];
  if (!e || !M) return;
  const cur = targetOf(key, m), best = Math.max(...e.sessions.map(M.get)), unit = M.unit === 'time' ? 'seconds' : M.unit;
  openModal({
    title: `${e.name}: target`, submit: cur ? 'Save' : 'Set target',
    left: cur ? `<button type="button" class="btn ghost danger" data-act="gym.targetClear" data-key="${esc(key)}" data-m="${m}" data-i="${i}">${icon('trash')} Remove</button>` : '',
    body: `<div class="field"><label for="tg-v">${esc(M.name)} to reach, in ${unit}</label>
        <input class="input" id="tg-v" name="v" type="number" inputmode="decimal" min="0" step="any" value="${cur ? cur.v : ''}" placeholder="${esc(String(Math.round(best * 1.05 * 2) / 2))}" required autofocus></div>
      <div class="muted small">Your best so far: <b>${esc(M.fmt(best))}</b></div>`,
    onSubmit: f => {
      const v = parseFloat(String(f.v).replace(',', '.'));
      if (!(v > 0)) return false;
      const g = S().gym; g.targets = g.targets || {}; g.targets[key] = { ...(g.targets[key] || {}) };
      const already = best >= v;
      g.targets[key][m] = { v, at: Date.now(), hit: already ? Date.now() : 0 };
      ui.ltDraw = +i; save(); refresh();
      if (already) toast('Already there', `Your best ${M.name.toLowerCase()} is ${M.fmt(best)}, past ${M.fmt(v)}. Set a higher one to chase.`, { ms: 5000 });
    }
  });
}
/** Any target your history has reached since it was set: mark it, and celebrate (the first, if several). */
let tgTimer = 0;
function checkTargets() {
  if (location.hash !== '#/gym') return;
  const d = Gym.cached(), all = cfg().targets || {};
  if (!d || !d.workouts.length) return;
  const exs = new Map(G.exercises(d.workouts).map(e => [e.key, e])), won = [];
  Object.entries(all).forEach(([key, per]) => Object.entries(per || {}).forEach(([m, t]) => {
    const e = exs.get(key), M = METRICS[m];
    if (!e || !M || !t || t.hit) return;
    const k = e.sessions.findIndex(x => M.get(x) >= t.v);
    if (k < 0) return;
    t.hit = e.sessions[k].ts || Date.now();
    const before = e.sessions.slice(0, k).map(M.get);
    won.push({ e, M, t, now: M.get(e.sessions[k]), was: before.length ? Math.max(...before) : 0 });
  }));
  if (!won.length) return;
  save();
  const w = won[0], more = won.length - 1;
  const shown = fx.levelUp({ kicker: 'Target reached', cls: 'target', from: w.M.fmt(w.was), to: w.M.fmt(w.now), rank: w.e.name, color: '#34D399', pct: 100,
    next: `${w.M.name} target ${w.M.fmt(w.t.v)}${more ? `, and ${more} more target${more === 1 ? '' : 's'} reached` : ''}` });
  if (!shown) toast('Target reached', `${w.e.name}: ${w.M.name.toLowerCase()} ${w.M.fmt(w.now)}, past your target of ${w.M.fmt(w.t.v)}.`, { kind: 'good', ms: 6000 });
  refresh();
}

function trackHtml(exs) {
  const t = tracked(exs), byKey = new Map(exs.map(e => [e.key, e]));
  if (!t.length) return '';
  return `<div class="lt-grid-wrap">${t.map((x, i) => trackCard(byKey.get(x.key), x, i, t.length, exs, ui.entering || ui.ltDraw === i)).join('')}</div>`;
}

/** Workouts per week, against the goal: the bar's height is the number of
 *  workouts, so weeks with the same count stand level, and the goal is a
 *  line across them. Volume is in each bar's tooltip. */
function weeksHtml(wk) {
  const g = goal(), top = Math.max(g, ...wk.map(w => w.count)) * 1.2, pct = v => (v / top * 100).toFixed(2);
  const tone = w => (w.count >= g ? 'won' : 'lost');
  return `<div class="gym-weeks ${ui.entering ? 'draw' : ''}" style="--goal:${pct(g)}%">${wk.map((w, i) => `<div class="gym-week" style="--i:${i}" title="Week of ${fmtDay(w.start)}: ${w.count} workout${w.count === 1 ? '' : 's'}, ${tonnes(w.vol)}${w.count >= g ? ', goal met' : i === wk.length - 1 ? ', under way' : ', below your goal'}">
      <button type="button" class="gym-week-bar" data-act="gym.pickWeek" aria-label="Week of ${fmtDay(w.start)}: ${w.count} workout${w.count === 1 ? '' : 's'}"><i class="gbar ${tone(w, i)}" style="height:${w.count ? pct(w.count) : 0}%"></i><u class="gym-goal-line" aria-hidden="true"></u>
        <span class="gym-week-val" style="bottom:${pct(w.count)}%"><b>${w.count} workout${w.count === 1 ? '' : 's'}</b><small>${w.vol ? `${tonnes(w.vol)} · ` : ''}week of ${fmtDay(w.start)}</small></span></button>
      <b class="${w.count < g ? 'L' : ''}">${w.count}</b></div>`).join('')}</div>`;
}

function exercisesHtml(all, templates) {
  const q = (ui.gymQuery || '').trim().toLowerCase(), focus = new Set(tracked(all).map(x => x.key));
  const rows = all.filter(e => !q || e.name.toLowerCase().includes(q)).sort((a, b) => b.sessions.length - a.sessions.length).slice(0, ui.gymAll || q ? 400 : 12);
  return `<div class="row" style="margin:4px 0 8px"><input class="input" style="max-width:320px;height:34px" placeholder="Search your exercises" value="${esc(ui.gymQuery || '')}" data-input="gym.query" data-fk="gym-q" aria-label="Search your exercises"></div>
    <div class="list">${rows.map(e => { const last = e.sessions[e.sessions.length - 1], m = (templates[e.tid] || {}).muscle, on = focus.has(e.key);
      return `<div class="li gym-ex-row"><button class="gym-ex grow" data-act="gym.exercise" data-key="${esc(e.key)}">
          <div class="grow"><div class="ell"><b>${esc(e.name)}</b></div><div class="tiny dim">${m ? esc(m.replace(/_/g, ' ')) + ' · ' : ''}${e.sessions.length} session${e.sessions.length === 1 ? '' : 's'} · last ${ago(last.ts)}</div></div>
          <div class="gym-num"><b>${e.best ? G.fmtKg(Math.round(e.best * 2) / 2) + ' kg' : '-'}</b><span class="tiny dim">est. max</span></div>
          <div class="gym-num"><b>${esc(setText(last.top))}</b><span class="tiny dim">last top set</span></div></button>
        <button class="icon-btn sm ${on ? 'on' : ''}" data-act="gym.pin" data-key="${esc(e.key)}" title="${on ? 'Take off the charts' : 'Follow on a chart'}" aria-pressed="${on}" aria-label="${on ? 'Take off the charts' : 'Follow on a chart'}">${icon(on ? 'check' : 'plus')}</button></div>`; }).join('') || '<div class="empty">Nothing matches.</div>'}</div>
    ${!ui.gymAll && !q && all.length > 12 ? `<button class="btn sm ghost" data-act="gym.all" style="margin-top:8px">Show all ${all.length}</button>` : ''}`;
}

function recentHtml(workouts, exs, count = 6) {
  const prAt = new Map();
  exs.forEach(e => e.prs.forEach(p => { const s = e.sessions.find(x => x.ts === p.ts); if (s) prAt.set(s.wid, (prAt.get(s.wid) || 0) + 1); }));
  return `<div class="list">${workouts.slice(-count).reverse().map(w => `<button class="li gym-ex" data-act="gym.workout" data-id="${esc(w.id)}">
      <div class="grow"><div class="ell"><b>${esc(w.title)}</b>${prAt.get(w.id) ? `<span class="gym-pr">${prAt.get(w.id)} record${prAt.get(w.id) === 1 ? '' : 's'}</span>` : ''}</div>
        <div class="gym-date">${fmtFull(w.start)}${w.end > w.start ? ' · ' + fmtDur(w.end - w.start) : ''}</div></div>
      <div class="gym-num"><b>${w.ex.length}</b><span class="tiny dim">exercise${w.ex.length === 1 ? '' : 's'}</span></div>
      <div class="gym-num"><b>${tonnes(G.volumeOf(w))}</b><span class="tiny dim">volume</span></div>
    </button>`).join('')}</div>`;
}

/* ── dialogs ── */
function openExercise(key) {
  const d = Gym.cached(), e = d && G.exercises(d.workouts).find(x => x.key === key);
  if (!e) return;
  const s = G.suggest(e.sessions), weighted = e.best > 0, on = tracked(G.exercises(d.workouts)).some(x => x.key === e.key);
  const pts = e.sessions.map(x => ({ x: x.ts, y: weighted ? x.e1rm : x.reps, t: `${fmtDay(x.ts)}: ${weighted ? G.fmtKg(Math.round(x.e1rm * 2) / 2) + ' kg' : x.reps + ' reps'}` }));
  openModal({
    title: e.name, cancel: 'Close', wide: true,
    left: `<button type="button" class="btn" data-act="gym.pin" data-key="${esc(e.key)}" data-close="1">${icon(on ? 'x' : 'plus')} ${on ? 'Take off the charts' : 'Follow on a chart'}</button>`,
    body: `${s ? `<div class="notice ${s.kind === 'add' ? 'good' : s.kind === 'deload' ? 'warn' : ''}">${icon('zap')} <span><b>Next time.</b> ${esc(s.text)}</span></div>` : ''}
      <div class="telemetry">
        <div><span>${weighted ? 'Best estimated max' : 'Sessions'}</span><b>${weighted ? G.fmtKg(Math.round(e.best * 2) / 2) + ' kg' : e.sessions.length}</b>${weighted ? `<i>${fmtDay(e.bestAt)}</i>` : ''}</div>
        <div><span>Sessions</span><b>${e.sessions.length}</b><i>since ${fmtDay(e.sessions[0].ts)}</i></div>
        <div><span>Records</span><b>${e.prs.length}</b>${e.prs.length ? `<i>last ${fmtDay(e.prs[e.prs.length - 1].ts)}</i>` : ''}</div>
      </div>
      <div><div class="label" style="margin-bottom:6px">${weighted ? 'Estimated one-rep max' : 'Reps per session'}</div>${lineChart(pts)}</div>
      <div><div class="label" style="margin-bottom:6px">Last sessions</div>
        <div class="list">${e.sessions.slice(-6).reverse().map(x => `<div class="li"><span style="width:92px" class="dim">${fmtDay(x.ts)}</span>
          <span class="grow">${x.sets.map(setText).map(esc).join('<span class="dim"> · </span>')}</span>${weighted ? `<b>${G.fmtKg(Math.round(x.e1rm * 2) / 2)}</b>` : ''}</div>`).join('')}</div></div>
      <p class="hint">The estimated max uses the Epley formula on your best set of the day. The suggestion follows double progression: more reps at the same weight until every set reaches the top of your rep range, then more weight.</p>`
  });
}
function openWorkout(id) {
  const d = Gym.cached(), w = d && d.workouts.find(x => x.id === id);
  if (!w) return;
  // each exercise's share of the workout's volume sets the width of its bar; a record is a PR this workout set
  const top = Math.max(1, ...w.ex.map(x => x.sets.filter(s => s.t !== 'warmup').reduce((n, s) => n + (s.kg || 0) * (s.reps || 0), 0)));
  const prNames = new Set(G.exercises(d.workouts).filter(e => e.prs.some(p => e.sessions.some(s => s.wid === w.id && s.ts === p.ts))).map(e => e.name));
  const prs = G.exercises(d.workouts).reduce((n, e) => n + e.prs.filter(p => e.sessions.some(s => s.wid === w.id && s.ts === p.ts)).length, 0);   // record sets in this workout, as the list counts them
  const volume = G.volumeOf(w);
  openModal({
    title: w.title, cancel: 'Close', wide: true,
    body: `<div class="stat-tiles">
        <div class="stat-tile"><span>Duration</span><b class="${w.end > w.start ? '' : 'none'}">${w.end > w.start ? fmtDur(w.end - w.start) : '-'}</b><i>${fmtFull(w.start)}</i></div>
        <div class="stat-tile"><span>Volume</span><b class="${volume ? '' : 'none'}">${volume ? tonnes(volume) : '-'}</b></div>
        <div class="stat-tile"><span>Exercises</span><b>${w.ex.length}</b></div>
        <div class="stat-tile"><span>Records</span><b class="${prs ? '' : 'none'}">${prs || '-'}</b></div>
      </div>
      <div class="wo-list">${w.ex.map(x => {
        const v = x.sets.filter(s => s.t !== 'warmup').reduce((n, s) => n + (s.kg || 0) * (s.reps || 0), 0);
        const work = x.sets.filter(s => s.t !== 'warmup' && (s.kg || 0) > 0);
        const best = work.reduce((b, s) => (!b || (s.kg || 0) > (b.kg || 0) || ((s.kg || 0) === (b.kg || 0) && (s.reps || 0) > (b.reps || 0)) ? s : b), null);
        return `<div class="wo-ex"><div class="wo-h"><div><b>${esc(x.name)}</b>${prNames.has(x.name) ? '<span class="wo-pr">PR</span>' : ''}</div><span>${v ? tonnes(v) : ''}</span></div>
          <div class="bar thin"><i style="width:${top ? (v / top * 100).toFixed(1) : 0}%"></i></div>
          <div class="wo-sets">${x.sets.map(s => `<span class="${s.t === 'warmup' ? 'w' : ''} ${s === best ? 'best' : ''}">${esc(setText(s))}</span>`).join('')}</div></div>`; }).join('')}</div>`
  });
}
/** Your split, in order: each line is the name you give that workout in your gym app. */
function openSplit() {
  const d = Gym.cached(), titles = [];
  [...((d && d.workouts) || [])].reverse().forEach(w => { if (!titles.some(t => t.toLowerCase() === w.title.toLowerCase())) titles.push(w.title); });
  let rows = (cfg().split.length ? cfg().split : G.guessSplit((d && d.workouts) || [])).slice();
  if (!rows.length) rows = [''];
  const html = () => rows.map((t, i) => `<div class="row"><span class="dim" style="width:18px">${i + 1}</span>
      <input class="input" value="${esc(t)}" list="gym-titles" data-i="${i}" maxlength="60" placeholder="Workout name, for example Upper" aria-label="Session ${i + 1}">
      <button type="button" class="icon-btn sm" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
      <button type="button" class="icon-btn sm" data-down="${i}" ${i === rows.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down')}</button>
      <button type="button" class="icon-btn sm" data-del="${i}" ${rows.length <= 1 ? 'disabled' : ''} aria-label="Remove">${icon('x')}</button></div>`).join('');
  openModal({
    title: 'Your split', submit: 'Save split',
    body: `<p class="muted">List your sessions in the order you do them, one cycle long. Use the names your workouts have in your gym app, so the dashboard can recognise them. The same name can appear more than once: upper, lower, upper, lower, arms is five lines.</p>
      <div id="sp-rows" class="col" style="gap:8px">${html()}</div>
      <datalist id="gym-titles">${titles.slice(0, 40).map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      <button type="button" class="btn sm" id="sp-add" style="align-self:flex-start">${icon('plus')} Add a session</button>
      <div class="hint">Names seen in your history: ${titles.slice(0, 12).map(esc).join(', ') || 'none yet'}.</div>`,
    onMount: el => {
      const box = el.querySelector('#sp-rows');
      box.addEventListener('input', e => { const t = e.target.closest('[data-i]'); if (t) rows[+t.dataset.i] = t.value; });
      box.addEventListener('click', e => {
        const u = e.target.closest('[data-up]'), dn = e.target.closest('[data-down]'), dl = e.target.closest('[data-del]');
        if (u) { const i = +u.dataset.up; [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; }
        if (dn) { const i = +dn.dataset.down; [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; }
        if (dl) rows.splice(+dl.dataset.del, 1);
        if (u || dn || dl) box.innerHTML = html();
      });
      el.querySelector('#sp-add').addEventListener('click', () => { rows.push(''); box.innerHTML = html(); const all = box.querySelectorAll('input'); all[all.length - 1].focus(); });
    },
    onSubmit: () => { S().gym.split = rows.map(t => t.trim()).filter(Boolean).slice(0, 14); save(); }
  });
}
/** Pick the lifts shown under "Your lifts". */

export default {
  render() {
    const ready = ensure(), d = Gym.cached(), s = Gym.status;
    if (!ready || !d) return `<div class="view-h"><h2>Gym</h2></div><div class="card empty" data-loading>Loading your training history.</div>`;
    if (!d.workouts.length) return `<div class="view-h"><h2>Gym</h2></div>${setupHtml()}`;
    const exs = G.exercises(d.workouts), sum = G.summary(d.workouts), wk12 = G.weeks(d.workouts, 12), hevy = d.source === 'hevy', og = d.source === 'opengym' && d.syncedAt && d.ogRev != null;
    return `<div class="view-h"><h2>Gym</h2>
        <span class="tiny dim">${s.busy ? esc(s.progress || 'Syncing') : (hevy || og) && d.syncedAt ? `Synced with ${hevy ? 'Hevy' : 'openGym'} ${ago(d.syncedAt) === 'today' ? 'today at ' + fmtClock(d.syncedAt, S().settings.clock24 !== false) : ago(d.syncedAt)}` : `${sum.total} workouts, latest ${ago(d.workouts[d.workouts.length - 1].start)}`}</span>
        ${Sync.signedIn() && (s.configured || s.opengym) ? `<button class="btn sm ghost" data-act="gym.sync" ${s.busy ? 'disabled' : ''}>${icon('refresh')} Sync</button>` : ''}
        <label class="btn sm ghost">${icon('upload')} Import file<input type="file" accept="${FILES}" data-change="gym.file" hidden></label>
        <button class="icon-btn sm" data-act="gym.manage" title="Manage gym data" aria-label="Manage gym data">${icon('settings')}</button></div>
      ${s.error ? `<div class="notice bad" style="margin-bottom:var(--gap)">${esc(s.error)}</div>` : ''}
      <section class="card gym-weeks-card"><div class="card-h"><span class="gym-wk-h"><span class="eyebrow">Last 12 weeks</span><span class="gym-won"><b>${wk12.filter(w => w.count >= goal()).length}</b> weeks won</span></span>
          <span class="gym-goal" role="group" aria-label="Workouts a week goal"><span class="tiny dim">Goal</span><button class="icon-btn sm" data-act="gym.goal" data-d="-1" aria-label="Lower the goal" ${goal() <= 1 ? 'disabled' : ''}>−</button><b class="num">${goal()}</b><button class="icon-btn sm" data-act="gym.goal" data-d="1" aria-label="Raise the goal" ${goal() >= 14 ? 'disabled' : ''}>+</button><span class="tiny dim">a week</span></span></div>
        <div class="gym-weeks-in">${weeksHtml(wk12)}</div></section>
      <section class="card" style="margin-top:var(--gap)">${coachHtml(d.workouts)}</section>
      ${trackHtml(exs)}
      <section class="card" style="margin-top:var(--gap)"><div class="card-h"><span class="eyebrow">Recent workouts</span></div>${recentHtml(d.workouts, exs, 6)}</section>
      <details class="card fold" data-fold="gymEx" ${ui.gymExOpen || ui.gymQuery ? 'open' : ''} style="margin-top:var(--gap)">
        <summary><span class="eyebrow">All exercises · ${exs.length}</span><span class="tiny dim">search, charts and records for anything you have logged</span>${icon('down')}</summary>
        ${ui.gymExOpen || ui.gymQuery ? exercisesHtml(exs, d.templates || {}) : ''}
      </details>`;
  },
  mount(root) {
    ui.ltDraw = null;                // a chart draws itself in once, on the render that asked for it
    clearTimeout(tgTimer); tgTimer = setTimeout(checkTargets, ui.entering ? 1500 : 400);   // after the charts have drawn
    // remember whether the exercise list is open, and fill it in when it opens
    root.querySelectorAll('details[data-fold]').forEach(el => el.addEventListener('toggle', () => { const open = el.open; if (ui.gymExOpen !== open) { ui.gymExOpen = open; if (!open) ui.gymQuery = ''; refresh(); } }));
  }
};
registerActions({
  // a week tapped: its workouts and volume above it (tap again to hide)
  'gym.pickWeek': (d, e, el) => { const box = el.closest('.gym-weeks'), on = !el.classList.contains('sel');
    box.querySelectorAll('.gym-week-bar.sel').forEach(b => b.classList.remove('sel')); el.classList.toggle('sel', on); box.classList.toggle('picking', on); }
});
registerActions({
  'gym.pick': d => {
    const d0 = Gym.cached(), ws = (d0 && d0.workouts) || [], g = cfg();
    const split = g.split.length ? g.split : G.guessSplit(ws), i = +d.i;
    const due = (G.nextWorkout(ws, split) || {}).slot;
    g.pick = i === due ? null : { slot: i, title: split[i], after: ws.reduce((m, w) => Math.max(m, w.start), 0) };
    save();
  },
  'gym.goal': d => { const g = cfg(); g.weekGoal = Math.max(1, Math.min(14, goal() + +d.d)); save(); },
  'gym.sync': () => Gym.syncAll(),
  'gym.check': async () => { const ok = await Gym.checkConfigured(); toast(ok ? 'Connected' : 'Not connected yet', ok ? 'Press Sync to read your history.' : 'No Hevy key, openGym server, or openGym backup bucket or WebDAV folder was found on the site. Add the settings in Netlify and redeploy.', { kind: ok ? 'good' : '', ms: 8000 }); },
  'gym.file': async (d, e, el) => {
    const file = el.files && el.files[0]; el.value = '';
    try { const r = await Gym.importFile(file); toast(r.added ? `Added ${r.added} workout${r.added === 1 ? '' : 's'}` : 'Nothing new in that file', r.added ? `Read as ${r.source}.` : 'Every workout in it was already here.', { kind: r.added ? 'good' : '', ms: 5000 }); }
    catch (err) { toast('Could not read that file', err.message, { kind: 'bad', ms: 10000 }); }
  },
  'gym.query': (d, e, el) => { ui.gymQuery = el.value; refresh(); },
  'gym.all': () => { ui.gymAll = true; refresh(); },
  'gym.exercise': d => openExercise(d.key),
  'gym.workout': d => openWorkout(d.id),
  'gym.split': () => openSplit(),
  'gym.pin': d => {
    const t = trackList(), at = t.findIndex(x => x.key === d.key);
    if (at >= 0) { if (t.length > 1) t.splice(at, 1); ui.ltDraw = null; } else { t.push({ key: d.key }); ui.ltDraw = t.length - 1; }
    if (d.close) closeModal();
    save(); refresh();
  },
  'gym.trackKey': (d, e, el) => { const t = trackList(), i = +d.i; if (!t[i]) return; t[i] = { key: el.value }; ui.ltDraw = i; save(); refresh(); },
  'gym.trackMetric': d => { const t = trackList(), i = +d.i; if (!t[i]) return; t[i].m = d.m; ui.ltDraw = i; save(); refresh(); },
  'gym.trackDel': d => { const t = trackList(); if (t.length > 1) t.splice(+d.i, 1); ui.ltDraw = null; save(); refresh(); },
  'gym.trackAdd': () => {
    const data = Gym.cached(), exs = data ? G.exercises(data.workouts) : [], t = trackList(), on = new Set(t.map(x => x.key));
    const next = [...exs].sort((a, b) => b.sessions.length - a.sessions.length).find(e => !on.has(e.key));
    if (next) { t.push({ key: next.key }); ui.ltDraw = t.length - 1; save(); refresh(); }
  },
  'gym.target': d => openTarget(d.key, d.m, d.i),
  'gym.targetClear': d => { const g = S().gym; if (g.targets && g.targets[d.key]) { delete g.targets[d.key][d.m]; if (!Object.keys(g.targets[d.key]).length) delete g.targets[d.key]; } closeModal(); save(); refresh(); },
  // a point tapped: its date, value and set (tap again, or anywhere else, to hide)
  'gym.trackPoint': (d, e, el) => { const box = el.closest('.lt-plot'), on = !el.classList.contains('sel');
    box.querySelectorAll('.lt-hit.sel').forEach(b => b.classList.remove('sel')); el.classList.toggle('sel', on); box.classList.toggle('picking', on); },
  'gym.manage': () => {
    const d = Gym.cached() || { workouts: [] };
    openModal({
      title: 'Gym data', cancel: 'Close',
      body: `<p class="muted">${d.workouts.length} workouts are stored on this device. They are not part of your synced dashboard, but a backup (Settings > Data) carries them. Your split and the lifts you chose do sync.</p>
        <div class="row wrap">${Sync.signedIn() && (Gym.status.configured || Gym.status.opengym) ? `<button type="button" class="btn" data-act="gym.resync">${icon('refresh')} Read everything again</button>` : ''}
          <button type="button" class="btn danger" data-act="gym.clear">${icon('trash')} Remove gym data from this device</button></div>`
    });
  },
  'gym.resync': () => { closeModal(); Gym.syncAll({ full: true }); },
  'gym.clear': async () => {
    if (!(await confirmDialog({ title: 'Remove gym data from this device?', body: 'Nothing is deleted in your gym app. You can sync or import again at any time.', ok: 'Remove', danger: true }))) return;
    closeModal(); await Gym.clearGym();
  }
});
