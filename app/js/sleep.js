/* Sleep: one-tap logging (Going to bed, I'm up), the nightly plan tick and its actions. The maths is in sleepcalc.js.
   Everything reads and writes S() at the moment of writing (the lost-edits rule). */
import { S, save, saveQuiet, touch } from './store.js';
import * as E from './engine.js';
import { today, addDays, fmtClock } from './util.js';
import { registerActions, toast, runAction } from './ui.js';
import { openSleep } from './flows.js';
import { openSleepWindow, openSleepSetup, closeSleepWindows } from './sleep-view.js';
import * as SC from './sleepcalc.js';
import { ui } from './bus.js';
import { notify } from './notify.js';

const h24 = () => S().settings.clock24 !== false;
const say = (text, opts = {}) => toast('Sleep', text, { ms: 9000, ...opts });
export const now = (ts = Date.now()) => SC.sleepState(S(), ts);
export function phaseNow(ts = Date.now()) { const s = now(ts); return SC.sleepPhase(ts, s.tonight, s.T.wake, s.inBed); }
const clearStamp = () => { S().sleep.now = touch({ at: null }); };

export function goToBed() {
  const at = S().sleep.now && S().sleep.now.at;
  if (at && Date.now() - at < 4 * 3600000) return;
  const plan = S().sleep.plan;
  S().sleep.now = touch({ at: Date.now(), ...(plan && plan.on ? { goal: plan.step } : {}) }); save();   // the step in force tonight: a campaign judges the night against it
  say('Sleep well. I will log you when you are up.');
}
export function wakeUp() {
  const at = S().sleep.now && S().sleep.now.at; if (!at) return;
  const goal = S().sleep.now.goal;
  const up = Date.now(), n = SC.nightFromTaps(at, up);
  clearStamp();
  if (!n) {
    save(); say('That does not look like a full night, so enter it by hand.');
    openSleep(SC.nightOfTs(at), { start: fmtClock(at), end: fmtClock(up) });
    return;
  }
  const dd = S().days[n.date] || (S().days[n.date] = {});
  dd.sleep = { start: n.start, end: n.end, hrs: n.hrs, via: n.via, ...(goal != null ? { goal } : {}) };
  E.invalidate(); save();
  const T = now(up).T, line = SC.upLine(up, SC.tsAtNight(n.date, T.wake), T.wake, h24(), { rest: E.isRest(n.date), winter: SC.isWinter(n.date) });
  if (line) say(line);
}

const BUTTONS = {
  habits: () => ({ label: 'Show me', run: () => { ui.habScroll = 'bed'; runAction('nav.go', { tab: 'habits' }); } }),
  bed: () => ({ label: 'Going to bed', run: goToBed })
};
/** The wind-down, bed and late lines (one at a time, once a night) and the morning line. The island holds them while a timer runs. */
function cues(ts) {
  const st = S(), s = now(ts), cfg = st.settings.sleep, n = st.game.notif;
  if (!s.plan) return;
  if (!s.inBed) {
    const list = SC.sleepCues({ night: s.night, tonight: s.tonight, cfg, names: E.bedRoutine(today()), h24: h24() });
    const c = SC.dueCue(list, ts, { caf: n.sleepCaf, wind: n.sleepWind, bed: n.sleepBed, late: n.sleepLate }, s.night);
    if (c) {
      list.filter(x => x.at <= c.at).forEach(x => { n['sleep' + x.kind[0].toUpperCase() + x.kind.slice(1)] = s.night; });
      saveQuiet();
      say(c.text, c.button ? { buttons: [BUTTONS[c.button]()] } : {});
    }
  } else if (!s.forgot) {
    const night = SC.nightOfTs(s.bedAt), wakeAt = SC.tsAtNight(night, s.T.wake);
    if (ts >= wakeAt && ts < wakeAt + 2 * 3600000 && n.sleepUp !== night) {
      n.sleepUp = night; saveQuiet();
      say(`Good morning. It is ${fmtClock(ts, h24())}. Tap I'm up when you are out of bed.`, { buttons: [{ label: "I'm up", run: wakeUp }] });
    }
  }
}

/** Nap: a planned one (13:00 to 15:00) starts with no challenge and has an alarm; any other goes through the break challenge. */
function nap() {
  const cfg = S().settings.sleep, a = E.napActivity(false);
  if (a && a.isRunning) {
    const { id, lastStart: start, runPlan } = a;
    runAction('track.stop');
    const s = (E.napActivity(false).sessions || []).find(x => x.start === start); if (!s) return;
    if (runPlan === 'nap' && s.dur > cfg.napMax * 60000) E.splitSession(id, start, start + cfg.napMax * 60000);
    if (s.dur > 90 * 60000) say('That nap ran past an hour and a half. Was that your night?', { buttons: [{ label: 'Log it as a night', run: () => openSleep(SC.nightOfTs(start), { start: fmtClock(start), end: fmtClock(s.end) }) }] });
  } else if (SC.napAllowed(Date.now(), cfg)) {
    E.startActivity(E.napActivity(true).id, { plan: 'nap' });
    say('Nap started. The alarm is set for 25 minutes.');
  } else runAction('activity.toggle', { id: E.napActivity(true).id });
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
  cues(ts);
  const na = E.napActivity(false);
  if (na && na.isRunning && na.runPlan === 'nap' && ts - na.lastStart >= SC.NAP_ALARM_MIN * 60000 && S().game.notif.napAlarm !== na.lastStart) {
    S().game.notif.napAlarm = na.lastStart; saveQuiet();
    notify('Nap', SC.NAP_ALARM_BODY, { tag: 'hq-sleep', planned: true, buttons: [{ label: 'Stop the nap', run: () => runAction('sleep.nap') }] });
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
  'sleep.nap': () => { closeSleepWindows(); nap(); },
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
