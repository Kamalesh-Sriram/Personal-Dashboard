/* Pomodoro session maths. Pure: no DOM, no store. Times are ms, plan figures are minutes.
   p is a game.pomo object: { plan, phases: [{ k:'f'|'b', start, planMs, end, step, long, choice, over, rate }] }.
   Phase indexes are indexes into p.phases (focus and break phases together). */

const MIN = 60000;

export const PRESETS = {
  classic: { focus: 25, brk: 5, longBrk: 15, every: 4 },
  '50-10': { focus: 50, brk: 10, longBrk: 20, every: 3 },
  '52-17': { focus: 52, brk: 17, longBrk: 0, every: 0 }
};

/** Settings with a preset picked: its numbers fill in; custom keeps the numbers as they are. Returns a new object. */
export const applyPreset = (fs, name) => ({ ...fs, ...PRESETS[name], preset: name });

/** The ladder steps from a comma list: numbers only, each 5 to 120, at most 8. */
export const parseSteps = text => String(text).split(',').map(x => x.trim()).filter(x => /^\d+(\.\d+)?$/.test(x))
  .map(x => Math.min(120, Math.max(5, Math.round(+x)))).slice(0, 8);

/** A typed minute or count field as a whole number from min to max; NaN when it is not a number. */
export const wholeIn = (text, min, max) => Math.min(max, Math.max(min, Math.round(parseFloat(text))));

/** Copy the settings into a plan, so a running session ignores later changes. */
export function planFrom(fs) {
  const base = PRESETS[fs.preset] || fs, w = Math.round;   // a fraction from an older copy or an import: a fractional 'every' never brings the long break
  return {
    kind: fs.ladder && fs.ladder.on ? 'ladder' : 'preset',
    focus: w(base.focus), brk: w(base.brk), longBrk: w(base.longBrk), every: w(base.every),
    steps: [...fs.ladder.steps], ladderBrk: w(fs.ladder.brk), ladderLongBrk: w(fs.ladder.longBrk)
  };
}

export const openPhase = p => p.phases.find(ph => ph.end == null) || null;

export function phaseClock(p, now) {
  const i = p.phases.findIndex(ph => ph.end == null);
  if (i < 0) return { k: null, index: -1, leftMs: 0, overMs: 0 };
  const ph = p.phases[i], end = ph.start + ph.planMs;
  return { k: ph.k, index: i, leftMs: Math.max(0, end - now), overMs: Math.max(0, now - end) };
}

const finishedFocus = p => p.phases.filter(ph => ph.k === 'f' && ph.end != null);
export const focusDone = p => finishedFocus(p).length;

/** The ladder step the next focus block is on (it restarts at 0 after the last), else null. */
export function nextStep(p) {
  if (p.plan.kind !== 'ladder') return null;
  const last = finishedFocus(p).pop();
  return last ? ((last.step ?? -1) + 1) % p.plan.steps.length : 0;
}

export function nextFocusMs(p) {
  const last = finishedFocus(p).pop();
  if (p.plan.kind === 'ladder') return p.plan.steps[nextStep(p)] * MIN;
  if (!last) return p.plan.focus * MIN;
  return Math.min(90, Math.max(10, Math.round((last.end - last.start) / (5 * MIN)) * 5)) * MIN;
}

/** The break after the focus phase at phaseIndex: sized to the work at the block's own ratio, or the long one. */
export function breakFor(p, phaseIndex, workedMs) {
  const { plan } = p, ph = p.phases[phaseIndex], ladder = plan.kind === 'ladder';
  const done = p.phases.slice(0, phaseIndex + 1).filter(x => x.k === 'f').length;
  const longMin = ladder ? plan.ladderLongBrk : plan.longBrk;   // 0 means no long break: the normal one instead
  const long = longMin > 0 && (ladder ? ph.step === plan.steps.length - 1 : plan.every > 0 && done % plan.every === 0);
  if (long) return { ms: longMin * MIN, long: true };
  const ratio = ladder ? plan.ladderBrk / plan.steps[ph.step] : plan.brk / plan.focus;
  return { ms: Math.max(2, Math.round(workedMs * ratio / MIN)) * MIN, long: false };
}

export const ladderFinished = p => p.plan.kind === 'ladder' && finishedFocus(p).some(ph => ph.step === p.plan.steps.length - 1);

/** When an open break stops being a break and becomes an escape. */
export function overrunAt(p, graceMin) {
  const ph = openPhase(p);
  return ph && ph.k === 'b' ? ph.start + ph.planMs + graceMin * MIN : null;
}

/** Phone alerts still ahead for the open phase: block end, break end, and the end of the grace. */
export function pomoAlerts(p, now, { graceMin = 2, next = '', comboText = '' } = {}) {
  const i = p.phases.findIndex(ph => ph.end == null);
  if (i < 0) return [];
  const ph = p.phases[i], end = ph.start + ph.planMs, row = (kind, at, title, body) => ({ key: `pomo:${p.id}:${i}:${kind}`, at, title, body });
  const out = [];
  if (ph.k === 'f') {
    if (ph.choice !== 'keep') out.push(row('block', end, 'Your block is done.', `Keep going, or take ${Math.round(breakFor(p, i, ph.planMs).ms / MIN)} minutes off.`));
  } else {
    out.push(row('break', end, 'Your break is over.', next ? `Next up: ${next}.` : 'Time for your next block.'));
    out.push(row('grace', end + graceMin * MIN, 'Come back now.', comboText ? `Come back now to keep your ${comboText} combo.` : 'After this, your break counts as an escape.'));
  }
  return out.filter(x => x.at > now);
}

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
/** The reminder due now for the open phase, or null: its countdown ran out within the last `staleMs` (a moment that is
 *  long past, such as a tab that slept, is not announced). A work block says a break is due (not when the user chose to
 *  keep going); a break says it is over. A stopped session is no longer in the state, so it never gets here.
 *  `key` is the same for the whole moment, so the caller can say it once. */
export function pomoReminder(p, now, { next = '', staleMs = 90000 } = {}) {
  const i = p ? p.phases.findIndex(ph => ph.end == null) : -1;
  if (i < 0) return null;
  const ph = p.phases[i], late = now - (ph.start + ph.planMs);
  if (!ph.planMs || late < 0 || late > staleMs) return null;
  if (ph.k === 'f') {
    if (ph.choice === 'keep') return null;
    const m = Math.round(breakFor(p, i, ph.planMs).ms / MIN);
    return { key: `pomo:${p.id}:${i}:break`, title: 'Time for a break.', body: `${WORDS[m] || m} minute${m === 1 ? '' : 's'}, then back to it.` };
  }
  return { key: `pomo:${p.id}:${i}:back`, title: "Break's over.", body: next ? `Back to ${next}.` : 'Back to it.' };
}

/** The session ring: the current phase alone, as one full arc (the cycle map shows the ladder).
    ci is the block colour 0..4 (a ladder block keeps its step colour; -1 for breaks). */
export function ringSegments(p, now) {
  const { plan, phases } = p, clock = phaseClock(p, now), i = clock.index, ph = phases[i];
  if (!ph) return [];
  const state = ph.k === 'b' && ph.over ? 'over' : ph.end != null ? 'done' : 'cur';
  const left = ph.end == null && !(ph.k === 'b' && ph.over) && ph.planMs ? clock.leftMs / ph.planMs : 0;
  const ci = ph.k !== 'f' ? -1 : plan.kind === 'ladder' ? (ph.step || 0) % 5 : (phases.slice(0, i + 1).filter(x => x.k === 'f').length - 1) % 5;
  return [{ k: ph.k, ci, from: 0, to: 1, state, left, open: ph.end == null }];
}

/** The session map on desktop: this cycle's blocks and breaks, each 'done', 'now', 'ahead' or 'skip' (a break
    not taken). A cycle runs up to the long break: a ladder's steps, else `every` blocks, or rounds of 4 when the
    preset has no long break. at is the block you are on (or just finished) within the cycle, from 1.
    shortcut: every part shows its planned length, though a later block is sized to the work before it; fine for a map. */
export function cycleMap(p, now) {
  const { plan, phases } = p, ladder = plan.kind === 'ladder', cur = phaseClock(p, now).index;
  const n = ladder ? plan.steps.length : plan.every || 4;
  const longMin = ladder ? plan.ladderLongBrk : plan.every ? plan.longBrk : 0;
  const k = phases.slice(0, cur + 1).filter(ph => ph.k === 'f').length;   // blocks so far, the current one included
  const base = ladder ? 0 : Math.floor(Math.max(0, k - 1) / n) * n;       // the cycle's first block, counted from 0
  const first = ladder ? phases.findLastIndex((ph, i) => i <= cur && ph.k === 'f' && ph.step === 0)
    : phases.findIndex((ph, i) => ph.k === 'f' && phases.slice(0, i).filter(x => x.k === 'f').length === base);
  const parts = [];
  for (let j = 0; j < n; j++) {
    parts.push({ k: 'f', m: ladder ? plan.steps[j] : plan.focus, ci: (base + j) % 5, state: 'ahead' });
    const last = j === n - 1;
    if (last && longMin > 0) parts.push({ k: 'b', long: true, m: longMin, state: 'ahead' });
    else parts.push({ k: 'b', m: ladder ? plan.ladderBrk : plan.brk, state: 'ahead' });   // no long break: the normal one
  }
  let q = 0;
  if (first >= 0) for (let i = first; i <= cur && q < parts.length; i++) {
    while (q < parts.length && parts[q].k !== phases[i].k) parts[q++].state = 'skip';
    if (q < parts.length) parts[q++].state = phases[i].end != null ? 'done' : 'now';
  }
  return { parts, at: Math.max(1, first < 0 ? 1 : phases.slice(first, cur + 1).filter(ph => ph.k === 'f').length), of: n, long: longMin > 0 };
}

/** What the session's "Add a task" field offers: board cards (not Done) and open goal milestones and tasks,
    matched on their text, minus what the session already lists; at most 8 in all, tasks first.
    No text: the Today cards not yet listed. */
export function findAddable(state, p, query, max = 8) {
  const q = String(query || '').trim().toLowerCase(), listed = new Set((p.list || []).map(e => e.c || e.t));
  const hit = s => (s || '').toLowerCase().includes(q);
  const tasks = [], goals = [];
  for (const [col, cards] of Object.entries(state.cards || {})) {
    if (col === 'done' || (!q && col !== 'today')) continue;
    for (const c of cards) if (!listed.has(c.id) && hit(c.text)) tasks.push({ id: c.id, text: c.text, col });
  }
  if (q) for (const g of state.goals || []) for (const m of g.milestones || []) {
    for (const x of [m, ...(m.tasks || [])]) if (!x.done && !listed.has(x.id) && hit(x.name)) goals.push({ id: x.id, name: x.name, goal: g.name });
  }
  const t = tasks.slice(0, max);
  return { tasks: t, goals: goals.slice(0, max - t.length) };
}

/** Everything the session's Browse picker shows: open cards by board column, then open milestones and their
    open tasks by goal. Items the session already lists come marked `listed`. A filter keeps matching items;
    a goal or milestone whose name matches keeps everything under it. Empty groups are left out. */
export function browseAddable(state, p, query) {
  const q = String(query || '').trim().toLowerCase(), listed = new Set((p.list || []).map(e => e.c || e.t));
  const hit = s => !q || (s || '').toLowerCase().includes(q);
  const color = c => ((state.tags || []).find(t => t.id === c.tagId) || {}).color || '';
  const cols = (state.columns || []).filter(k => k.id !== 'done').map(k => ({
    id: k.id, name: k.name,
    items: ((state.cards || {})[k.id] || []).filter(c => hit(c.text))
      .map(c => ({ c: c.id, text: c.text, color: color(c), est: c.est || 0, listed: listed.has(c.id) }))
  })).filter(k => k.items.length);
  const goals = (state.goals || []).map(g => ({
    id: g.id, name: g.name, color: g.color || '',
    ms: (g.milestones || []).filter(m => !m.done).map(m => {
      const all = hit(g.name) || hit(m.name);
      const tasks = (m.tasks || []).filter(x => !x.done && (all || hit(x.name))).map(x => ({ t: x.id, name: x.name, listed: listed.has(x.id) }));
      return all || tasks.length ? { t: m.id, name: m.name, listed: listed.has(m.id), tasks } : null;
    }).filter(Boolean)
  })).filter(g => g.ms.length);
  return { cols, goals };
}
