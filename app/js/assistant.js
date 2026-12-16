/* ASSISTANT: what the orb says. Full spoken sentences built from what the app already knows (the engine and the state),
   never from anything made up. `gather()` reads the live state into plain facts; `buildMessages()` turns facts into
   sentences and is tested in Node. A message that names one task carries its id, so "Start it" starts exactly that task. */
import { S } from './store.js';
import * as E from './engine.js';
import { today, addDays, fmtDate, fmtClock } from './util.js';
import { reviewOffer } from './reviewcalc.js';

const WORDS = ['no', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const num = n => WORDS[n] || String(n);
const clip = (s, n = 56) => { s = String(s).trim().replace(/\s+/g, ' '); return s.length > n ? s.slice(0, n - 1).trimEnd() + '...' : s; };
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const lowerThe = s => s.replace(/^The /, 'the ');

/** How long a message stays after its last word has appeared: null (until acted on) when it has a Start it button, else 12 s. */
export const AUTO_CLOSE_MS = 12000;
export const msgLifeMs = m => (m && !m.card && !m.review ? AUTO_CLOSE_MS : null);

/** While a timer runs, no message may offer a task (one with a card): the island shows the timer only. */
export const quiet = (list, timerRunning) => (timerRunning ? list.filter(m => !m.card) : list);

/** One due date, said the way a person would: today, tomorrow, or the day. */
function dueWords(date, now) {
  if (date === now) return 'today';
  if (date === addDays(now, 1)) return 'tomorrow';
  return fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * facts: { today, task: {id, text, deadline} | null, late: [{id, text, deadline}] (due today or earlier),
 *          habitsLeft: [name], shadow: { name, gap } | null (gap = you minus the Shadow, in XP), taskXp }
 * Returns [{ text, card }] in the order they matter. Empty when nothing applies.
 */
export function buildMessages(f) {
  const out = (f.campaign || []).map(m => ({ text: m.text, card: m.card || null }));   // the campaign speaks first
  const now = f.today;
  // 0. a review that is due: said first, and it stays until acted on
  if (f.review) out.push({ text: f.review.text, card: null, review: f.review.scale, rkey: f.review.key });
  // 1. a deadline today or overdue
  const late = (f.late || []).slice().sort((a, b) => a.deadline.localeCompare(b.deadline));
  if (late.length) {
    const over = late.filter(c => c.deadline < now), dueNow = late.filter(c => c.deadline === now);
    if (late.length === 1) {
      const c = late[0];
      out.push({ text: c.deadline === now ? `${clip(c.text)} is due today. Want to start on it now?` : `${clip(c.text)} was due ${dueWords(c.deadline, now)} and is still open. Want to start on it now?`, card: c.id });
    } else {
      const parts = [];
      if (dueNow.length) parts.push(`${num(dueNow.length).toLowerCase()} due today`);
      if (over.length) parts.push(`${num(over.length).toLowerCase()} overdue`);
      out.push({ text: `${num(late.length)} tasks need you: ${parts.join(' and ')}. The earliest is ${clip(late[0].text, 40)}.`, card: late[0].id });
    }
  }
  // 2. the next task on the board
  const t = f.task;
  if (t && !late.some(c => c.id === t.id)) {
    const due = t.deadline ? ` It is due ${dueWords(t.deadline, now)}.` : '';
    out.push({ text: `Your next task is ${clip(t.text)}.${due} Want to start on it now?`, card: t.id });
  }
  // 3. the gap to the Shadow, and what closes it
  const s = f.shadow;
  if (s) {
    if (s.gap === 0) out.push({ text: `You and ${lowerThe(s.name)} are level right now.`, card: null });
    else if (s.gap > 0) out.push({ text: `You are ${s.gap} XP ahead of ${lowerThe(s.name)}. Keep the next block short and sharp.`, card: null });
    else {
      const need = -s.gap, tail = t ? (f.taskXp >= need ? ` Finishing ${clip(t.text, 40)} closes it.` : ` Finishing ${clip(t.text, 40)} earns ${f.taskXp} XP toward it.`) : '';
      out.push({ text: `${s.name} is ${need} XP ahead.${tail}`, card: t ? t.id : null });
    }
  }
  // 4. habits still left today, by name
  const h = f.habitsLeft || [];
  if (h.length) {
    const shown = h.length > 3 ? [...h.slice(0, 3), `${h.length - 3} more`] : h;
    out.push({ text: `${num(h.length)} habit${h.length === 1 ? ' is' : 's are'} left today: ${list(shown)}.`, card: null });
  }
  return out;
}

/** The live state, as facts. */
export function gather() {
  const st = S(), now = today(), rest = E.isRest(now);
  const open = (st.columns || []).filter(col => col.id !== 'done').flatMap(col => st.cards[col.id] || []);
  const top = (st.cards.today || [])[0] || null;
  const sh = st.settings.modules.shadow && !rest;
  return {
    today: now,
    task: top ? { id: top.id, text: top.text, deadline: top.deadline || '' } : null,
    late: open.filter(c => c.deadline && c.deadline <= now).map(c => ({ id: c.id, text: c.text, deadline: c.deadline })),
    habitsLeft: rest ? [] : E.habitsDue(now).filter(h => h.history[now] !== 'done').sort((a, b) => E.groupRank(a) - E.groupRank(b)).map(h => h.name),
    shadow: sh ? { name: st.settings.labels.shadow || 'The Shadow', gap: E.dayScore(now).total - E.shadowPaceNow() } : null,
    taskXp: st.settings.xp.task,
    campaign: E.campaignLines(),
    review: reviewOffer({ date: now, min: E.nowMinutes() }, fmtClock(Date.now(), st.settings.clock24 !== false))
  };
}
export const messages = () => buildMessages(gather());
