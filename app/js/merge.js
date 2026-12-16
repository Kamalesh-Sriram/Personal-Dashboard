/* ══════════════════════════════════════════════════════════════════════
   MERGE: combine two copies of the document without losing either side.

   Pure functions, no DOM, no storage. Used when the cloud copy and the
   local copy have both changed, and when two tabs on one device have.

   Rules (earned the hard way in v4):
   • Never replace the whole document: merge collection by collection.
   • Each item carries its own edit stamp (_m). The copy edited last wins
     that item, whichever device has the higher overall revision.
   • Deletions leave a tombstone so an older copy cannot resurrect them.
   • Stored values are facts (sessions, check-offs, verdicts). Scores are
     derived, so there are no counters here to drift.
   ══════════════════════════════════════════════════════════════════════ */
import { today } from './util.js';

const TOMB_TTL_DAYS = 60;
const alive = (tomb, key) => !tomb[String(key)];
const newerOf = (a, b) => ((a._m || 0) >= (b._m || 0) ? a : b);

export function pruneTombs(t) {
  const cutoff = Date.now() - TOMB_TTL_DAYS * 86400000, out = {};
  Object.keys(t || {}).forEach(k => { if ((t[k] || 0) > cutoff) out[k] = t[k]; });
  return out;
}

/** Union by id. Items both sides know are resolved by `combine`
 *  (default: whichever was edited last). Order follows `primary`. */
export function mergeById(primary, secondary, tomb, combine = newerOf) {
  const out = new Map();
  (primary || []).forEach(it => { if (it && it.id != null) out.set(String(it.id), it); });
  (secondary || []).forEach(it => {
    if (!it || it.id == null) return;
    const k = String(it.id), mine = out.get(k);
    out.set(k, mine ? combine(mine, it) : it);
  });
  return [...out.entries()].filter(([k]) => alive(tomb, k)).map(([, v]) => v);
}

/** Sessions have no id; identity is their start instant. */
export function mergeSessions(a, b, tomb) {
  const m = new Map();
  [...(b || []), ...(a || [])].forEach(s => { if (s && s.start != null) m.set(String(s.start), s); });
  // `a` is written last, so the primary's copy (e.g. a newer efficiency rating) wins
  return [...m.entries()].filter(([k]) => alive(tomb, 's:' + k)).map(([, v]) => v).sort((x, y) => x.start - y.start);
}

/** Run state belongs to whichever copy was started or stopped most
 *  recently: otherwise a stale copy restarts a timer you just stopped. */
function mergeActivity(p, s, tomb) {
  const newer = newerOf(p, s), older = newer === p ? s : p;
  return { ...older, ...newer, sessions: mergeSessions(newer.sessions, older.sessions, tomb),
           isRunning: !!newer.isRunning, lastStart: newer.lastStart || 0, runCardId: newer.runCardId || null, runTaskId: newer.runTaskId || null, runPlan: newer.runPlan || null, runBlk: newer.runBlk || null };
}
/** History is unioned; today's entry belongs to the copy touched last, so
 *  un-checking a habit is not undone by the other device. */
function mergeHabit(p, s) {
  const newer = newerOf(p, s), older = newer === p ? s : p;
  const history = { ...(older.history || {}) };
  delete history[today()];
  const frozen = { ...(older.frozen || {}) };
  delete frozen[today()];
  return { ...older, ...newer, history: { ...history, ...(newer.history || {}) }, frozen: { ...frozen, ...(newer.frozen || {}) } };
}

/** A card can sit in a different column on each device. Its placement is
 *  decided by when that card was last moved; ordering follows the primary. */
export function mergeCards(pc, sc, tomb, columns) {
  const chosen = new Map();
  const consider = (src, isPrimary) => Object.keys(src || {}).forEach(col => (src[col] || []).forEach(card => {
    if (!card || card.id == null || !alive(tomb, card.id)) return;
    const k = String(card.id), m = card._m || 0, prev = chosen.get(k);
    if (!prev || m > prev.m || (m === prev.m && isPrimary)) chosen.set(k, { card, col, m });
  }));
  consider(sc, false); consider(pc, true);
  const out = {}, emitted = new Set();
  columns.forEach(c => { out[c.id] = []; });
  const fallback = columns[0] ? columns[0].id : 'today';
  const emit = src => Object.keys(src || {}).forEach(col => (src[col] || []).forEach(card => {
    if (!card || card.id == null) return;
    const k = String(card.id), win = chosen.get(k);
    if (!win || emitted.has(k)) return;
    emitted.add(k);
    (out[win.col] || out[fallback]).push(win.card);
  }));
  emit(pc); emit(sc);
  return out;
}

/** Quick notes: union by id; the later of edit, creation or deletion wins (a tie goes to the deletion). */
const noteStamp = n => Math.max(n.at || 0, n.ed || 0, n.del || 0);
export function mergeNotes(a, b) {
  const out = new Map();
  [...(b || []), ...(a || [])].forEach(n => {
    if (!n || n.id == null) return;
    const mine = out.get(n.id);
    if (!mine || noteStamp(n) > noteStamp(mine) || (noteStamp(n) === noteStamp(mine) && n.del)) out.set(n.id, n);
  });
  return [...out.values()];
}
/** Deleted notes keep a tombstone for 30 days so another device cannot bring them back. */
export const pruneNotes = notes => (notes || []).filter(n => !n.del || n.del > Date.now() - 30 * 86400000);

const mergeMap = (p, s) => ({ ...(s || {}), ...(p || {}) });
const mergeMapDeep = (p, s) => {
  const out = { ...(s || {}) };
  Object.keys(p || {}).forEach(k => { out[k] = { ...(out[k] || {}), ...p[k] }; });
  return out;
};
const mergeMax = (p, s) => {
  const out = { ...(s || {}) };
  Object.keys(p || {}).forEach(k => { out[k] = Math.max(out[k] || 0, p[k] || 0); });
  return out;
};

/** Settled verdicts are frozen, but two devices can freeze the same day
 *  from different information. Where they disagree on the result itself
 *  (won or lost, either score) the entry is dropped, and the app re-settles
 *  that day from the merged facts. Copies that only differ in a detail, or
 *  in the order their fields were written (an older app version), keep the
 *  primary's: dropping those made every sync re-settle the same day. */
const VERDICT_KEYS = ['v', 'x', 's'];
function mergeVerdicts(p, s) {
  const out = { ...(s || {}) };
  Object.keys(p || {}).forEach(d => {
    const a = out[d], b = p[d];
    if (a && b && VERDICT_KEYS.some(k => a[k] !== b[k])) delete out[d];
    else out[d] = b;
  });
  return out;
}
/** The signed campaign. The higher number is the newer campaign and wins whole; for the same one the later signing is
 *  the base, easing requests and force majeure days are unions (nothing already asked for is lost). */
export function mergeCampaign(a, b) {
  if (!a || !b) return a || b;
  if ((a.no || 0) !== (b.no || 0)) return (a.no || 0) > (b.no || 0) ? a : b;
  const pa = (a.pledge && a.pledge.at) || 0, pb = (b.pledge && b.pledge.at) || 0;
  const [base, other] = pb > pa ? [b, a] : [a, b];
  if (!base.rules) return base;
  const eased = new Map();
  [...(other.eased || []), ...(base.eased || [])].forEach(e => eased.set(e.id + '@' + e.at, e));
  return { ...base, eased: [...eased.values()].sort((x, y) => x.at - y.at), fmUsed: { ...(other.fmUsed || {}), ...(base.fmUsed || {}) } };
}
/** Rate-limit stamps. The one that says which settled day was last announced
 *  only moves forward, so an older copy cannot make it announce again. */
function mergeNotif(p, s) {
  const out = { ...(s || {}), ...(p || {}) };
  const ann = [(p || {}).ann, (s || {}).ann].filter(Boolean).sort().pop();
  if (ann) out.ann = ann;
  return out;
}

/** Today's voice log: the later date wins; the same date keeps one line per situation, the earliest. */
function mergeVoiceLog(a, b) {
  if (!a || !b) return a || b || null;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  const by = {};
  [...a.lines, ...b.lines].forEach(l => { if (!by[l.kind] || l.at < by[l.kind].at) by[l.kind] = l; });
  return { date: a.date, lines: Object.values(by).sort((x, y) => x.at - y.at) };
}

export function mergeStates(local, remote, deviceId = '') {
  if (!local) return remote;
  if (!remote) return local;
  const localNewer = (local._rev || 0) > (remote._rev || 0) ||
    ((local._rev || 0) === (remote._rev || 0) && (local._at || 0) >= (remote._at || 0));
  const p = localNewer ? local : remote, s = localNewer ? remote : local;
  const tomb = pruneTombs({ ...(s.tomb || {}), ...(p.tomb || {}) });

  const out = { ...s, ...p };
  out.tomb = tomb;
  out.profile = { ...(s.profile || {}), ...(p.profile || {}), onboarded: !!((p.profile || {}).onboarded || (s.profile || {}).onboarded) };
  out.columns = (p.columns && p.columns.length) ? p.columns : s.columns;
  out.cards = mergeCards(p.cards, s.cards, tomb, out.columns || []);
  out.tags = mergeById(p.tags, s.tags, tomb);
  out.activities = mergeById(p.activities, s.activities, tomb, (a, b) => mergeActivity(a, b, tomb));
  out.habits = mergeById(p.habits, s.habits, tomb, mergeHabit);
  out.goals = mergeById(p.goals, s.goals, tomb);
  out.subs = mergeById(p.subs, s.subs, tomb);
  out.shopping = mergeById(p.shopping, s.shopping, tomb);
  const pf = p.finance || {}, sf = s.finance || {};
  out.finance = { ...sf, ...pf, cats: mergeById(pf.cats, sf.cats, tomb), rules: mergeById(pf.rules, sf.rules, tomb) };
  out.days = mergeMapDeep(p.days, s.days);
  out.notes = pruneNotes(mergeNotes(p.notes, s.notes));
  out.journal = mergeMap(p.journal, s.journal);
  // field by field, so two devices answering different questions of one week keep both; a cleared answer can come back from the other device
  out.weekRatings = mergeMapDeep(p.weekRatings, s.weekRatings);
  // a half-year review: the copy written to last wins, whole, so a cleared answer stays cleared
  out.halfReviews = { ...(s.halfReviews || {}) };
  Object.entries(p.halfReviews || {}).forEach(([k, v]) => { const o = out.halfReviews[k]; if (!o || (v.at || 0) >= (o.at || 0)) out.halfReviews[k] = v; });

  // the copy stamped later wins whole, so "I'm up" on one device beats an older "Going to bed" from another
  const stamped = (a, b) => (!a ? b || null : !b ? a : (b._m || 0) > (a._m || 0) ? b : a);
  out.sleep = { now: stamped(p.sleep && p.sleep.now, s.sleep && s.sleep.now), plan: stamped(p.sleep && p.sleep.plan, s.sleep && s.sleep.plan) };

  const pg = p.game || {}, sg = s.game || {};
  const pomoLog = mergeById(pg.pomoLog, sg.pomoLog, tomb);
  const open = [pg.pomo, sg.pomo].filter(x => x && !pomoLog.some(l => l.id === x.id));
  out.game = {
    ...sg, ...pg,
    days: mergeVerdicts(pg.days, sg.days),
    missions: mergeMap(pg.missions, sg.missions),
    campaign: mergeCampaign(pg.campaign, sg.campaign),
    foldDay: mergeMax(pg.foldDay, sg.foldDay),
    friction: mergeMax(pg.friction, sg.friction),
    combo: mergeMax(pg.combo, sg.combo),
    notif: mergeNotif(pg.notif, sg.notif),
    holds: Math.max(pg.holds || 0, sg.holds || 0),
    // this week's break record: the later week wins; the same week keeps the higher of each count
    breakWeek: (() => { const a = pg.breakWeek, b = sg.breakWeek; if (!a || !b) return a || b || undefined; if (a.week !== b.week) return a.week > b.week ? a : b;
      return { week: a.week, holds: Math.max(a.holds || 0, b.holds || 0), folds: Math.max(a.folds || 0, b.folds || 0) }; })(),
    folds: Math.max(pg.folds || 0, sg.folds || 0),
    campaigns: (pg.campaigns || []).length >= (sg.campaigns || []).length ? (pg.campaigns || []) : (sg.campaigns || []),
    pomoLog,
    voiceLog: mergeVoiceLog(pg.voiceLog, sg.voiceLog),
    // the open Pomodoro session: a logged one has ended and never revives; of the rest, the copy edited last
    pomo: open.length > 1 ? newerOf(open[0], open[1]) : open[0] || null
  };
  out.lastActiveDay = [p.lastActiveDay, s.lastActiveDay].filter(Boolean).sort()[0] || null;   // the earlier one, so no day's misses are skipped
  out._rev = Math.max(local._rev || 0, remote._rev || 0) + 1;
  out._at = Date.now();
  out._dev = deviceId;
  return out;
}
