/* Sleep: one-tap logging (Going to bed, I'm up), the nightly plan tick and its actions. The maths is in sleepcalc.js.
   Everything reads and writes S() at the moment of writing (the lost-edits rule). */
import { S, save, saveQuiet, touch } from './store.js';
import * as E from './engine.js';
import { today, addDays, fmtClock } from './util.js';
import { registerActions, toast } from './ui.js';
import { openSleep } from './flows.js';
import { openSleepWindow, openSleepSetup, closeSleepWindows } from './sleep-view.js';
import * as SC from './sleepcalc.js';

const h24 = () => S().settings.clock24 !== false;
const say = (text, opts = {}) => toast('Sleep', text, { ms: 9000, ...opts });
export const now = (ts = Date.now()) => SC.sleepState(S(), ts);
export function phaseNow(ts = Date.now()) { const s = now(ts); return SC.sleepPhase(ts, s.tonight, s.T.wake, s.inBed); }
const clearStamp = () => { S().sleep.now = touch({ at: null }); };

export function goToBed() {
  const at = S().sleep.now && S().sleep.now.at;
  if (at && Date.now() - at < 4 * 3600000) return;
  S().sleep.now = touch({ at: Date.now() }); save();
  say('Sleep well. I will log you when you are up.');
}
export function wakeUp() {
  const at = S().sleep.now && S().sleep.now.at; if (!at) return;
  const up = Date.now(), n = SC.nightFromTaps(at, up);
  clearStamp();
  if (!n) {
    save(); say('That does not look like a full night, so enter it by hand.');
    openSleep(SC.nightOfTs(at), { start: fmtClock(at), end: fmtClock(up) });
    return;
  }
  const dd = S().days[n.date] || (S().days[n.date] = {});
  dd.sleep = { start: n.start, end: n.end, hrs: n.hrs, via: n.via };
  E.invalidate(); save();
  const T = now(up).T, line = SC.upLine(up, SC.tsAtNight(n.date, T.wake), T.wake, h24(), { rest: E.isRest(n.date), winter: SC.isWinter(n.date) });
  if (line) say(line);
}

/** Housekeeping, every 20 seconds: the plan moves once a night (the first run after noon). */
export function tick(ts = Date.now()) {
  const st = S(); if (!st.settings.sleep) return;
  const s = now(ts), cfg = st.settings.sleep, ctx = () => ({ debtH: SC.debt(S().days, addDays(s.night, -1), cfg.needH), stepMin: cfg.stepMin, h24: h24() });
  if (new Date(ts).getHours() >= 12 && st.sleep.plan && st.sleep.plan.on) {
    const r = SC.sleepAdvance(st.sleep.plan, st.days, s.night, s.T, cfg, ctx().debtH);
    if (r.plan !== st.sleep.plan) {
      st.sleep.plan = touch(r.plan); saveQuiet();
      if (r.reached) say(SC.planSay(now(ts), ctx()));
      if (r.offerGentler) {
        const bed = SC.nightClock(now(ts).tonight);
        say(`You have held at ${bed} for a week. Want smaller steps?`, { buttons: [{ label: 'Smaller steps', run: () => { const c = S().settings.sleep; c.stepMin = c.stepMin > 20 ? 20 : 10; save(); } }] });
      }
    }
  }
  const month = today().slice(0, 7);
  if (SC.manyShortNights(st.days, today()) && st.game.notif.sleepDoc !== month) {
    st.game.notif.sleepDoc = month; saveQuiet();
    say('That is a lot of short nights. If it keeps up, talk to a doctor.');
  }
}

registerActions({
  'sleep.open': () => (S().sleep.plan && S().sleep.plan.on ? openSleepWindow() : openSleepSetup()),
  'sleep.setup': () => openSleepSetup(),
  'sleep.edit': () => { closeSleepWindows(); openSleep(today()); },
  'sleep.bed': () => { closeSleepWindows(); goToBed(); },
  'sleep.up': () => { closeSleepWindows(); wakeUp(); },
  'sleep.forgotYes': () => {
    closeSleepWindows();
    const at = S().sleep.now && S().sleep.now.at; if (!at) return;
    clearStamp(); save();
    openSleep(SC.nightOfTs(at), { start: fmtClock(at), end: S().settings.window.start });
  },
  'sleep.forgotNo': () => { closeSleepWindows(); clearStamp(); save(); }
});
