# Sleep schedule system: design

Status: design for approval. No code written. Research: vault `Projects\Personal Dashboard\sleep-schedule-research.md`.

## 1. Intent and why

His words: "Bed too late, irregular time, sometimes too few hours and naps in day. Basically a system that tracks my bed time and slowly guides me to improve and fix my schedule given my focus day period goal."

Four problems: late bed, irregular times, too few hours, daytime naps. The focus day period (Settings > Your day, `settings.window` start and end) is the goal: the day starts at 07:00, so that is when he must be up, and the night is worked back from it. The same system should work for any buyer with their own day hours.

## 2. Goals / Non-goals / Anti-goals

Goals
- One fixed wake time (his day start) and a bedtime worked out from it.
- A plan that moves tonight's bedtime toward the target in small steps and never asks for a jump.
- One tap to log: Going to bed, I'm up, Nap. Manual entry stays as the fallback.
- Four numbers he can act on: tonight's bedtime, regularity, sleep debt, naps.
- A wind-down cue through the orb and island, and a device notification.

Non-goals
- No sleep staging, no sensors, no Health import in v1 (later option: iPhone Shortcut posting bed/wake times).
- No sleep restriction therapy. That needs a clinician for people with real insomnia. Say so once in Settings help text, not in the window.
- No medical claims.

Anti-goals
- Never punish an honest log. A bad night logged pays the same as a good one (the logbook already pays for evidence, not value: `engine.logbook`).
- No red failure screens, no streak that dies. A missed step holds; it does not reset.
- Do not turn naps into a ban. His rule: friction and visibility, not a hard lock ([[procrastination-escape-hatches]]).
- No new tab, no checklists, no captions under figures.

## 3. What exists today

- Night log: `days[date].sleep = { start:'HH:MM', end:'HH:MM', hrs }`. The date is the morning he woke (night before that date). Written only by `openSleep` in `app/js/flows.js` (~328): a dialog with two time fields, defaults 23:30 and `settings.window.start`; Clear button; `log.sleepClear`.
- Logbook: `engine.logbook(date)` counts `sleep` as one of four items, paid `settings.xp.log` (3 XP) each; Home shows it as a button (`home.js` ~199) that opens `log.sleep`; calendar day panel and cells show hours (`calendar.js`); `review.js` averages hours.
- Radar: `engine.homeMeasures` sleep spoke, `slept(d)`, hard-coded `sleepGoal = 8`, tab null (no tap target).
- Day hours: `settings.window {start,end}` (default 07:00 to 23:00), edited in onboarding step 3 and Settings > Your day. `util.dayOffsetFor(window)` rolls the day at a later hour when the window runs past midnight. `engine.winMinutes()` gives `{start,end,total}`.
- Naps: starter activity `Nap` (tracked, `isEscape: true`) in `store.starterContent`; escape sessions get the break challenge (`breakCheck`), a planned break keeps the combo chain (`s.plan`, `engine.js` ~227). Nobody links naps to sleep yet.
- Cues: `island.js` (orb speaks a message, island holds a note), `notify.js` `buildPlan` builds server-scheduled web push rows (`add({dedupe_key, send_at, title, body, tag})`), `fingerprint()` decides when to replan. Push needs sign-in and a subscription; on iPhone only for a Home Screen install.
- Merge: `merge.js` merges `days` per date with `mergeMapDeep`; settings follow the existing document rule.

## 4. Approaches

A. Bed-only ladder, fixed wake. Wake target = day start from day one; bedtime steps from his current average toward target. Simple, matches CBT-I anchor logic. Cost: while bedtime is still late, nights are short for the first weeks.
B. Both move together. Wake and bed both step earlier. Kinder to sleep length, but it weakens the anchor and doubles the moving parts, and the day start is his own goal.
C. Wake-only. Fix wake and ignore bedtime. Gentlest to build, but he said bedtime is the lever.

Pick A, with the shortfall shown honestly as sleep debt and with the pace he chooses. Open question 1 asks if he wants B instead.

## 5. The design

### 5.1 Targets (derived, never stored)

`sleepTargets(window, cfg)` in new pure module `app/js/sleepcalc.js`:
- `wake` = `window.start`.
- `needMin` = `cfg.needH * 60` (default 8, allowed 7 to 9; AASM says 7 or more).
- `latency` = 15 minutes allowance to fall asleep.
- `lightsOut` (target bed) = `wake - needMin - latency`, as minutes into the day, wrapped to the clock. For 07:00 and 8 h this is 22:45.
- Conflict check: if `lightsOut` is earlier than the clock time of `window.end`'s wind-down (i.e. the day is meant to run past bed) or `window.end` is later than `lightsOut`, return `conflict: { endsAfterBed: minutes }`. The Settings card then offers one-tap fixes: "End your day at 22:45" or "Use 7 hours" (bed 23:45). Never silently change his hours.

### 5.2 The plan (a ladder on bedtime)

Stored in new top-level `sleep` object (see 5.9): `plan = { from, step, at, on }`.
- `from` = his average bedtime over the last 7 logged nights when he starts the plan (user can edit).
- `step` = today's bedtime goal, in minutes into the day. Starts at `from`.
- Pace setting `cfg.stepMin` default 20, choices Gentle 10, Steady 20, Fast 30.
- Advance rule, run once a day at day start in `sleepAdvance(plan, logs, today)` (pure, tested): move `step` earlier by `stepMin` (never past target) only if the last 3 logged nights each had bedtime at or before `step + 30 min`. Otherwise hold. Never moves later by itself, except: if he held 7 days in a row the orb offers "Want smaller steps?" which sets the pace one notch gentler (his tap).
- ETA shown as a plain sentence: "About four weeks to 22:45 at this pace." Derived: `ceil((step - target) / stepMin) * 3` days.
- Tonight's bedtime = `step`. Shown as the window's big figure.
- Wake never moves. Naps do not move the plan.

### 5.3 Logging (one tap)

Pending state `sleep.now = { at:<ts> }` while he is asleep.
- Evening: Home logbook Sleep item becomes "Going to bed" (tinted button). Tap sets `sleep.now.at = Date.now()`. Orb says one line: "Sleep well. I will log you when you are up."
- Morning: the same button reads "I'm up". Tap writes `days[dateOf(now)].sleep = { start, end, hrs }` using the pending time and now, clears `sleep.now`, calls `E.invalidate(); save()`. Rejects a gap under 1 h or over 16 h (asks to enter by hand, as it is probably a forgotten tap).
- Forgot to tap: the existing `openSleep` dialog stays as manual entry (reachable from the window and calendar). If `sleep.now` is older than 16 h the window says "Did you go to bed at 23:40?" with Yes (log with 07:00 default wake? no: opens manual) and Not tonight (clears).
- Cannot-tap-twice guard: a second "Going to bed" within 4 h replaces nothing; it just keeps the first stamp.
- Use `S()` at write time, not a held reference (lost-edits rule).

Naps reuse the `Nap` activity (no new data):
- Window button "Nap" starts or stops the Nap activity timer (create it if missing, as `ensureBreak` does for Break). Naps are `activities.sessions` with `isEscape`, so they already merge, sync and show on Track.
- A nap is planned and does not pay break friction when: started between 13:00 and the cutoff (default 15:00), and stopped at or under 30 minutes. Mark such a session `plan: true` (same flag the combo walk already honours). Anything else goes through the existing break challenge and the existing escape voice.
- Nap alarm: starting a nap sets a 25 minute timer notification through the existing timer path. Say "Alarm is set for 25 minutes."

### 5.4 Numbers (all derived in `sleepcalc.js`, pure, Node-tested)

- `lastNight(days, date)`: hours and bed/up times.
- `regularity(days, naps, endDate, n = 7)`: SRI over the last n days. Build a 1440-minute asleep map per day from the night entry (bed on the previous calendar day if bed > up) plus nap sessions; SRI = -100 + 200 * (matching minutes / compared minutes) across consecutive day pairs. Needs 4 or more logged nights in the window, else returns null and the window shows "Log four nights to see this."
- `bedSpread(days, endDate, n = 7)`: median absolute deviation of bedtimes in minutes. Used inside the orb sentence ("Your bedtime moved by 70 minutes this week.").
- `debt(days, endDate, needH, n = 14)`: sum over logged nights of `max(0, need - hrs)`. Unlogged nights are skipped, not counted as zero sleep. Naps are not subtracted (open question 5). Repay rule: the plan suggests a bedtime 30 minutes earlier on up to 3 nights when debt is over 4 h; never a lie-in (research: weekend catch-up does not repair it and damages the anchor).
- `nextCue(now, cfg, targets, plan, today)`: returns the wind-down and bed cue times.

### 5.5 The Sleep window

A house dialog (not a tab), opened from: the Home logbook Sleep item long-press or a new small "Sleep" link in its header, the radar sleep spoke (give it `tab: null` plus an action `sleep.open`), and the calendar sleep button. Phone first: one column. Desktop: same column, wider chart.

One figure, one chart, then two small numbers.

```
+------------------------------------------+
| (orb)  Sleep                       v     |
|                                          |
|  22:45            tonight's bed          |  big mono figure
|  was 00:20 two weeks ago                 |  small, grey
|                                          |
|  last 14 nights                          |
|  23 ┤▓▓▓      ▓▓        ▓▓▓                floating bars: bed to up,
|  00 ┤  ▓▓▓▓▓    ▓▓▓▓▓▓    ▓▓▓▓             target band drawn as two
|  07 ┤──────── 07:00 wake line ─────────     hairlines; bar colour = hours slept
|                                          |
|  Regularity   78   +6    Debt   3.5 h    |  two-up pair
|                                          |
|  [ Going to bed ]   [ Nap ]              |  tinted buttons
|  Edit nights                             |  text link to openSleep
+------------------------------------------+
```

Rules for it:
- Figure is tonight's step bedtime in mono. After 21:00 if still before bed, it switches to a countdown "Bed in 38 min". Once in bed (`sleep.now` set) the figure shows hours so far and the button is "I'm up".
- Chart: floating bars, one per night, x = last 14 nights, y = clock time from about 20:00 to 12:00 (late days can cross 24:00; use `clockToDayMin`). The 07:00 line and the bed target are hairlines. Colour in the data only: bars cyan when 7 hours or more and bed within 30 min of the step, warm amber when short, dim when no log. Bars rebuild once on entry (alien-pixels motion). Naps are small marks on their own day.
- Two-up: Regularity (SRI) and Debt (hours). Each with a green or red delta against last week, grey "vs last week". No captions.
- No data yet: figure shows the first target ("22:45"), chart is empty bars with one line "Log tonight and your bars will appear." Plan card appears (5.6).

### 5.6 Setting up the plan (one card, not a wizard)

First open of the window, or Settings > Your day > Sleep:
1. "How much sleep do you need?" stepper 7 to 9 h, default 8.
2. "Your day starts at 07:00, so you wake at 07:00. Your bed would be 22:45." (derived; edit link goes to the day hours.)
3. "You usually go to bed at 01:10. Start from there?" with Start / Edit (from = last 7 nights, else asks).
4. Pace choice Gentle / Steady / Fast, with the ETA sentence under the chosen one.
5. Cues: wind-down minutes (45), push notification on or off, last-coffee reminder on or off (default off; cutoff default 8 h before bed).
Store in `settings.sleep` and `sleep.plan`. Onboarding: add the hours question to the existing "When do you work?" step only as a sentence after the hours ("That puts your bed at 22:45."), no new step.

### 5.7 Cues

- Orb (island message, app open): at `step - windDown`: "It is 22:00. Bed is at 22:45. Dim the lights and put the phone down." At `step`: "It is bed time. Tap when you are in." After `step + 90 min` still awake in app: one line only: "It is late. Going to bed now still beats the plan." Max one wind-down and one bed message a night; if a timer runs, the island shows only the timer (house rule), the cue waits.
- Morning (on first open after the wake time, island note): "You are up. Get outside for ten minutes of daylight." Only if he logged I'm up or opens the app within 2 h of wake. In winter (sunrise later than wake) skip the daylight clause, say "Switch on the brightest light you have."
- Device notification: new rows in `notify.buildPlan`: kinds `sleep_wind` and `sleep_bed`, `tag: 'hq-sleep'`, `dedupe_key` `sleepwind:${t}`, `sleepbed:${t}`; skipped when `sleep.now` is set, when the day is a rest day only if he turned that on, and when push is off. Add the sleep config and `sleep.plan.step` to `fingerprint()` so a change replans. Last coffee: row `sleepcaf:${t}` at `step - cafH*60` if enabled.
- Honest limits: push needs sign-in; on iPhone it needs the Home Screen install; no scheduled local notifications from a web page. If push is not available the orb cue only fires while the app is open; Settings shows that plainly (reuse `planStatus()` text).

### 5.8 XP, Shadow, mission, Home

- XP: no new XP for the value of sleep. The logbook already pays 3 XP for logging a night, whatever the hours. Keep it. Do not pay for "good" sleep (rewards under-reporting).
- Wake anchor ties to the existing start-delay metric: the day window opens at his wake time; a late first block already counts. No new penalty.
- Shadow: unchanged. It does not get a sleep rating. One line of voice in `engine.voice` set `sleep`: when he logs "I'm up" within 30 minutes of target the orb says "On time. The day starts clean." When late it says "You are up. The clock has been running since 07:00." No scolding, no praise inflation (budgeted celebration): a hold-step does not celebrate; a step reached once does ("22:45. The plan is done.").
- Nap escape: a nap outside the allowed window uses the existing escape voice and break challenge; the planned nap does not. Napping count appears as a small mark in the window, not in XP.
- Radar: the sleep spoke's goal becomes `settings.sleep.needH` instead of the constant 8 in `homeMeasures`, tab null becomes the sleep window action. Existing test `engine.test.mjs` ~652 pins `share = 7.5/8`; keep default 8 so it still passes.
- Campaign (task 61): one optional rule "Bed by plan" can read `days[date].sleep.start` against `sleep.plan.step`; no coupling needed now.
- Home: the logbook Sleep item gains the state buttons (Going to bed in the evening, I'm up in the morning) and shows last night's hours when done. No new Home window.

### 5.9 Data

New top-level state key `sleep` (document root, merge rule needed):
```
sleep: {
  now:  null | { at: <ts>, _m },                 // he is in bed
  plan: null | { on: true, from: <min>, step: <min>, at: 'YYYY-MM-DD', _m }
}
```
Merge: last `_m` wins per sub-object, so two devices cannot both think he is asleep with different stamps; add a test in `tests/sync-edits.test.mjs` style.
`settings.sleep = { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8, napMax: 30, napBy: '15:00', napFrom: '13:00' }` (defaults in `defaultSettings`, old backups fill in by merge of defaults).
Nights stay in `days[date].sleep` (unchanged shape; `hrs` stays 1 decimal). New optional field `via: 'tap'|'manual'` for debugging only if the builder wants it.
Naps stay in `activities[Nap].sessions`.

Engine functions (new `sleepcalc.js`, pure): `sleepTargets`, `lastNight`, `regularity`, `bedSpread`, `debt`, `sleepAdvance`, `nextCue`, `napAllowed(startTs, cfg)`. Thin wrappers in `engine.js` read `S()` (house rule: pure logic DOM-free).

## 6. Edge cases

- Day runs past midnight (window end earlier than start): `dayOffsetFor` rolls the day later; bed taps before the offset still belong to that day; the night is stored on the wake date (`dateOf(wakeTs)`). Test with window 07:00 to 01:00: conflict shown (section 5.1).
- Shift work or changed day hours: changing `window.start` moves the target instantly; plan `step` is kept, ETA recomputed. Past nights are not rewritten.
- Daylight saving: bed to up spans a 23 or 25 hour night; compute hours from timestamps for tapped logs; manual HH:MM entries use clock difference as today (an hour off twice a year, acceptable).
- Tapped bed at 03:00 then up at 11:00 (8 h): fine, regularity shows the drift honestly; plan holds.
- Forgot "I'm up" for a day: banner as in 5.3; never auto-log.
- Naps under 5 minutes are ignored for sleep maps. A nap that runs past 90 minutes is treated as a night log prompt ("Was that your night?").
- Rest day: wake can be later by his choice; if `E.isRest(date)` the wake-on-time voice stays silent and regularity still counts the night (the point is regularity), noted in Settings text.
- Two devices: pending `sleep.now` is single; last stamp wins. If one device sets "I'm up" the other sees `now: null`.
- Under 4 logged nights: no regularity; debt shows from the first night.
- Very late starters (bed at 05:00): `from` can be after the wake line; ladder still works in minutes-into-day space with wrap; test it.
- Reduced motion: chart builds without animation (`data-motion=off`).
- Not a medical tool: if he logs under 5 hours on 5 of 7 nights the orb says once: "That is a lot of short nights. If it keeps up, talk to a doctor." No more than once a month.

## 7. What is left to the builder

- Exact chart geometry, bar colours (take hues from the existing data palette, colour only in data), spacing: Opus draws the mockup first; he approves; then build.
- Dialog placement on desktop and the phone sheet behaviour: reuse the house dialog.
- Exact orb wording: the lines in 5.7 and 5.8 are a first pass in his voice; keep them full sentences with no em dashes.
- Tests to write first: `sleepcalc.test.mjs` (targets incl. past-midnight, advance holds and moves, SRI against a hand-worked two-day example, debt skipping unlogged nights, nap window), merge test for `sleep`, `homeMeasures` goal from settings, cue rows present in `buildPlan` and absent when asleep. Also keep `engine.test.mjs` 641 to 662 green.
- Settings UI card and onboarding sentence; HOW-TO-USE.md entry (explanations go there, not on screen).
- Service worker caching: unregister and hard reload when testing.

## 8. Open questions for him (most important first)

1. Wake fixed from day one (approach A) or move wake and bed together (B)? A means the first weeks have short nights while bed catches up (debt shows it). Recommend A: it is the anchor that works, and the shortfall is visible and temporary.
2. Pace default: 20 minutes every 3 on-plan nights, about four weeks to move three hours. Faster or gentler? Recommend 20, with Gentle 10 and Fast 30 as choices.
3. Sleep need: 8 hours default (7 to 9 allowed). Is 8 right for him? Recommend 8; his own logs can later suggest his true need (after 30 nights).
4. If his day ends after the target bedtime (e.g. 07:00 to 01:00), should the app suggest ending the day earlier, or accept 7 hours? Recommend show both options once and let him choose; never change hours silently.
5. Should naps count against debt? Recommend no: main sleep only, naps shown separately, so a nap does not look like a fix for a late night.
6. Naps: allow a planned nap (13:00 to 15:00, up to 30 minutes, no friction) or keep every nap as an escape with friction? Recommend the planned nap, because a legal short nap is easier to keep than a ban.
7. Push notifications for wind-down and bed: on by default? They need sign-in and, on iPhone, the Home Screen install. Recommend on by default when push is already set up, otherwise orb only.
8. Last-coffee reminder: wanted at all? Recommend off by default, one toggle in the setup card.
