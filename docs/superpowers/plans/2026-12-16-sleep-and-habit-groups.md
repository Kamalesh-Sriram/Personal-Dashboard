# Sleep system and habit groups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A sleep plan that fixes his wake time to the start of his focus day and moves his bedtime earlier in small steps, with one-tap logging, a Sleep window, cues through the orb and push, planned naps, and habits sorted into Morning, Evening, Before bed and Unscheduled, where Before bed is the bedtime routine the wind-down cue names.

**Architecture:** All sleep maths, copy and push rows live in a new DOM-free module `app/js/sleepcalc.js` (Node-tested). `app/js/sleep.js` holds the actions and the 20-second tick (reads and writes `S()` at the moment of writing). `app/js/sleep-view.js` draws the Sleep window and the setup window in the house `openModal`. The night chart is a pure SVG builder in `charts.js`. Habit groups are one optional field on each habit, read through `E.groupOf()`.

**Tech Stack:** Plain ES modules, no build, no new dependencies, Node `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-sleep-schedule-design.md` (approved: "go ahead and cook up the sleep schedule and review tab but of course we can make changes later"). Look: `.superpowers/brainstorm/batch7/sleep-v1.html` (the mockup wins for look, the spec for behaviour). Research: vault `Projects\Personal Dashboard\sleep-schedule-research.md`. Habit groups come from his batch 8 words (vault `batch8-2026-12-16.md`, ask 3) and the brief `.superpowers/sdd/2026-12-16-batch8/task-75-sleep-plan-brief.md`.

**Spec section 8, answers adopted (the spec's recommendations):**
1. Wake is fixed from day one (approach A); the shortfall shows as sleep debt.
2. Pace default Steady, 20 minutes after every three nights on plan; Gentle 10, Fast 30.
3. Sleep need 8 hours by default, 7 to 9 allowed (half-hour steps).
4. A day that ends after the bedtime shows both fixes once ("End my day at 22:45", "Plan for 7 hours") plus the mockup's "Keep both"; hours never change silently.
5. Naps do not count against debt.
6. A planned nap (13:00 to 15:00, up to 30 minutes) has no friction; every other nap goes through the existing break challenge.
7. Push cues on by default (`settings.sleep.push: true`); rows are only sent from a subscribed, signed-in device, so without push the orb alone cues while the app is open.
8. Last-coffee reminder off by default, one toggle in the setup window.

**Where this plan departs from the spec or the brief (and why):**
- Bedtimes are stored as **night minutes** (minutes after 12:00 noon, 0 to 1439), not "minutes into the day": a bedtime of 00:30 must sort after 23:45, and the day turnover (`util.dayOffsetFor`) can sit anywhere between midnight and noon. 22:45 is 645, 00:30 is 750, 05:00 is 1020, 07:00 is 1140.
- A night belongs to the date he wakes, found from the **bed tap** with a noon split (`nightOfTs`), not `dateOf(now)`: someone in bed at 05:00 and up at 13:00 still logs on the right date.
- The plan advances once per night, the first time the app runs after 12:00 noon (in the tick), not at `dayStart`: at midnight the night in progress must not change its own target.
- Advancing needs the last three logged nights **since the last move** to be on plan, so each step takes three on-plan nights as the spec's ETA assumes.
- Default habits go into `starterContent()` (onboarding's starter checkbox, already ticked for an empty dashboard), not `defaultState()`: a fresh device that signs in to his account would otherwise merge seven example habits into his real data (`mergeById` unions by slug id), and `engine.test.mjs` builds on `defaultState()`.
- Home has no habits window (checked at b34efea: Main goals, duel, mission and tasks, Focus today, Today radar, Logbook, Last 7 days, Deadlines). The brief forbids a new window, so the Home part becomes: the orb's "habits left today" line names habits in group order. No group labels on Home.
- The wind-down line names the first two **Before bed habits still due and not done today**, with only the first letter lowercased (a name like "Call Mum" keeps its capital). With the default habits the line reads "Time for your before bed routine: screens off an hour before bed, then read a book." (the brief's "screens off, then read" was an example of shorter names).
- Cues reach the island through `toast()` (the island's notice path, every tab, buttons, held while a timer runs and shown after it), not a new island mode.
- The orb's sleep lines are fixed copy in `sleepcalc.js`, not a new `engine.voice` situation (they are the orb's, not the Shadow's, and need no harsh variant).
- The countdown figure ("Bed in 38m") starts at the wind-down time, not at a fixed 21:00, so it matches the cue.
- The calendar's Sleep button keeps opening manual entry for that date (the window is about tonight; manual entry is how past nights are fixed). "Edit nights" in the window opens manual entry for last night.
- `bedSpread` and the "bedtime moved by 70 minutes" sentence are left out (nothing in the mockup shows them). The rest-day switch for push cues is left out (YAGNI).
- "Winter" (skip the daylight clause) is November to February: no location is known. Marked as a shortcut in code.
- The radar Sleep spoke opens the Sleep window (`sleep.open`), superseding home-edit-register line 166 ("opens log.sleep"): spec 5.5 was approved later. Do not revert it.
- The conflict card sits inside the setup window as its first question when there is a conflict, styled like the mockup's conflict card.

## Global Constraints

- Worktree `D:\Claude Projects\Personal Dashboard (product)`, branch `product`. Never touch `main`, never push or deploy. Commit only the files your task changed (`git add <paths>`). Message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Read `.superpowers/sdd/2026-12-16-batch8/common.md` first, then vault `agent-briefing.md`, `home-edit-register.md`, `kamalesh-working-preferences.md`. Load the skill `alien-pixels` for any UI task.
- **Context lookup (mandatory, common.md):** run the graph queries your task lists from the worktree before reading or grepping files, then confirm with grep (the graph lags new commits). Name the queries you ran in your commit report.
- **BROWSER TABS (common.md):** never touch tabs 460762744, 460762747, 460762748, 460762749 or ports 6731 and 6720. First browser call is `tabs_create_mcp`; use only the tab id it returns; never call `navigate` without that tabId; close it with `tabs_close_mcp`. Your own server: `PORT=<free 6750-6799> node tools/dev-server.mjs`; stop it when done. Demo data recipe: common.md. The page is at CSS zoom 0.9 on a computer.
- Tests: count `node --test` before you start; the count never drops and every test passes after your task. Pure logic goes in DOM-free modules with Node tests, test first.
- Lost-edits rule: never hold `S()` or an item across a dialog, timer, await or callback; find it by id in `S()` when writing. Everything new that merges carries `_m` via `touch()`.
- Copy: UK English, no em dashes, no emoji, spoken full sentences, no captions under figures, never the product name. Use the exact strings in the Copy section.
- Look: black neon windows, colour only in data, mono figures (`var(--font-mono)`, tabular), sans labels, tinted buttons (`.btn primary`), glows hug their edge, `data-motion="off"` stops every animation and canvas loop (one still frame).
- Time-of-day recipes for browser checks (Home renders with the real clock): in bed: `const { S, save, touch } = await import(new URL('js/store.js', location.href).href); S().sleep.now = touch({ at: Date.now() - 6.5 * 3600000 }); save()` (no clock change needed, in bed wins). Evening or any other hour: `const r = Date.now; Date.now = () => r() + <ms to the wanted time>;` then trigger a redraw (switch tab and back), and restore `Date.now = r` afterwards. Habit groups: the demo data's habits have no `group` (all Unscheduled); assign groups first, by drag or `S().habits.forEach((h, i) => { h.group = ['morning', 'evening', 'bed', 'none'][i % 4]; touch(h); }); save()`.
- Settings defaults, verbatim: `settings.sleep = { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8, napMax: 30, napFrom: '13:00', napBy: '15:00' }`. Constants: fall-asleep allowance `LATENCY = 15` minutes, nap alarm `NAP_ALARM_MIN = 25`, evening phase starts `EVENING_LEAD = 180` minutes before tonight's bed, a tapped night must be 1 to 16 hours.

## Review Focus

1. **Bedtimes after midnight** (00:30, a very late 05:00): ladder, ETA, chart and cues must treat them as later than 23:45, never as early morning. Pinned in Tasks 1, 2, 3, 8.
2. **Two devices and the in-bed stamp:** "I'm up" on one device, then a sync with the other device's older "Going to bed" stamp must leave him awake. Pinned in Task 4.
3. **A cue after midnight:** the 00:30 bed cue's push row must be sent on the next calendar date, and the in-app "one wind-down and one bed line a night" stamps are keyed by night, so midnight does not repeat them. Pinned in Tasks 3 and 12.
4. **A forgotten or accidental tap:** a gap under 1 hour or over 16 hours never writes a night; it opens manual entry. Pinned in Task 1 (`nightFromTaps`) and checked in Task 9.
5. **Existing data:** habits without `group` show under Unscheduled; a backup without `sleep` or `settings.sleep` loads with the defaults; no example habit is added to a dashboard that has data. Pinned in Tasks 4 and 5.

## Data (decided here; every task uses these names)

```
state.sleep = { now: null, plan: null }                    // defaultState
sleep.now  = { at: <ms> | null, _m }                       // at null = awake; once used it stays an object, so clearing merges
sleep.plan = { on, from, step, at, moved, held, extra, repay, prev, last, _m }
  on:     boolean            plan running
  from:   night minutes      where it started
  step:   night minutes      the ladder's current bedtime
  at:     'YYYY-MM-DD'       the night it last advanced for (a night = the date he wakes)
  moved:  'YYYY-MM-DD'       first night counted at this step
  held:   integer            nights held in a row
  extra:  0 | 30             minutes earlier tonight to repay debt
  repay:  integer            repay nights used in this run of debt
  prev:   night minutes      last night's bedtime (for the "-20m" delta)
  last:   'start' | 'moved' | 'held' | 'done' | 'target'
days[date].sleep = { start: 'HH:MM', end: 'HH:MM', hrs, via?: 'tap' }   // unchanged shape; via only on tapped nights
habit.group = 'morning' | 'evening' | 'bed' | 'none'        // missing = 'none'
game.notif: sleepWind, sleepBed, sleepLate, sleepCaf, sleepUp (night keys), sleepDoc ('YYYY-MM'), napAlarm (nap lastStart)
Nap session tag: startActivity(napId, { plan: 'nap' }) -> session.plan === 'nap' (Pomodoro's plan is a uid; no clash; comboWalk keeps the chain for any planned escape)
```

## Copy (exact strings; `{bed}`, `{clock}` etc. are clock times from `fmtMinOfDay(min, h24)`)

| Id | Where | Text |
|---|---|---|
| C-say-start | window header | `Your plan starts tonight at {bed}.` |
| C-say-moved | window header | `Three nights on plan. Tonight moves {stepMin} minutes earlier.` |
| C-say-held | window header | `Tonight holds at {bed}. Three nights on plan move it earlier.` |
| C-say-done | window header, notice once | `{target}. The plan is done.` |
| C-say-target | window header | `You are at your target bedtime. Keep it there.` |
| C-say-repay | window header (when extra > 0) | `You are {debt} hours short over two weeks, so tonight is 30 minutes earlier.` |
| C-say-bed | window header in bed; notice on Going to bed | `Sleep well. I will log you when you are up.` |
| C-say-forgot | window header | `Did you go to bed at {bedAt}?` |
| C-lbl-bed / C-lbl-in / C-lbl-asleep | figure label | `Bed tonight` / `Bed in` / `Asleep for` |
| C-md | delta beside figure | `-20m` then grey `vs last night's plan` |
| C-eta | under figure | `Plan ends at <b>{target}</b>. About {phrase} at this pace.` |
| C-eta-on | under figure at target | `Your target is <b>{target}</b>, and you are on it.` |
| C-eta-in | under figure in bed | `In bed at <b>{bedAt}</b>. Your day starts at <b>{wake}</b>.` |
| C-empty | chart, no nights | `Log tonight and your bars will appear.` |
| C-key | chart key | `On plan, 7h or more` · `Short or late` · `Nap` |
| C-reg / C-reg-null | two-up | `Regularity` / `Log four nights to see this.` |
| C-debt | two-up label | `Sleep debt, 14 nights` |
| C-vs | delta suffix | `vs last week` |
| Buttons | window | `Going to bed`, `I'm up`, `Nap`, `Stop nap`, `Edit nights`, `Yes`, `Not tonight` |
| C-set-title | setup window | `Your sleep plan` |
| C-set-need | setup | `How much sleep do you need?` |
| C-set-day | setup | `Your day starts at <b>{wake}</b>, so you wake at <b>{wake}</b>. That puts your bed at <b>{target}</b>.` link `Change your day hours` |
| C-conf-title | setup, conflict | `Your day ends after your bedtime` |
| C-conf | setup, conflict | `Your focus day runs to <b>{end}</b>, but sleeping {needH} hours means bed at <b>{target}</b>.` buttons `End my day at {target}`, `Plan for 7 hours`, `Keep both` (`Plan for 7 hours` hidden when need is already 7) |
| C-set-from | setup | `You usually go to bed at <b>{usual}</b>. Start from there?` buttons `Start from {usual}`, `Pick a time` |
| C-set-from-ask | setup, under 3 nights | `When do you go to bed most nights?` (time input, default 00:00) |
| C-set-pace | setup | `How fast should it move?` switch `Gentle`, `Steady`, `Fast` |
| C-set-pace-eta | setup | `<b>{stepMin} minutes</b> earlier after every three nights on plan. About <b>{phrase}</b> to {target}.` (on target: `You are already at {target}.`) |
| C-set-t1 / t2 / t3 | setup toggles | `Wind-down reminder {windDownMin} minutes before bed` / `Notify this device` (not subscribed: `Notify this device. Turn on notifications in Settings first.`, switch disabled) / `Last coffee reminder` |
| C-set-go | setup submit | `Start the plan` (editing: `Save`; left button `Stop the plan`) |
| C-wind | cue | `It is {clock}. Bed is at {bed}. Time for your before bed routine: {a}, then {b}.` One name: `...routine: {a}.` None: `It is {clock}. Bed is at {bed}. Dim the lights and put the phone down.` Button `Show me` (only when names) |
| C-bedcue | cue | `It is bed time. Tap when you are in.` Button `Going to bed` |
| C-late | cue | `It is late. Going to bed now still beats the plan.` Button `Going to bed` |
| C-caf | cue | `It is {clock}. Have your last coffee now, so it is gone by bed at {bed}.` |
| C-morning | cue (in bed, after wake) | `Good morning. It is {clock}. Tap I'm up when you are out of bed.` Button `I'm up` |
| C-up-on | after I'm up, within 30 min of wake | `On time. Get outside for ten minutes of daylight.` (winter: `On time. Switch on the brightest light you have.`) |
| C-up-late | after I'm up, later | `You are up. The clock has been running since {wake}.` (rest day: no line) |
| C-tap-bad | I'm up with a gap under 1 h or over 16 h | `That does not look like a full night, so enter it by hand.` |
| C-gentler | notice after 7 nights held | `You have held at {bed} for a week. Want smaller steps?` Button `Smaller steps` |
| C-doctor | notice, at most once a month | `That is a lot of short nights. If it keeps up, talk to a doctor.` |
| C-nap-on | notice | `Nap started. The alarm is set for 25 minutes.` |
| C-nap-alarm | notice and push | title `Nap`, body `Your 25 minutes are up. Get up now and the afternoon is still yours.` Button `Stop the nap` |
| C-nap-long | notice after a nap over 90 min | `That nap ran past an hour and a half. Was that your night?` Button `Log it as a night` |
| C-onb | onboarding step "When do you work?" | `That puts your bed at {target}.` |
| C-settings | Settings > Your day row | label `Sleep plan`, hint `Your bedtime moves earlier in small steps until it fits your day. This is not a treatment for insomnia. If you find it hard to sleep, talk to a doctor.`, button `Set it up` / `Edit the plan` |
| Groups | habits | `Morning`, `Evening`, `Before bed`, `Unscheduled`; editor field label `When` |
| Push | push rows | title `Sleep`, body = the cue text |

`{phrase}` comes from `etaPhrase(days)`: under 7 days `one day`, `two days` ... in words up to ten; otherwise `Math.round(days / 7)` weeks, `one week`, `two weeks` ... (digits past ten).

---

### Task 1: Night clock and taps (sleepcalc core)

**Files:**
- Create: `app/js/sleepcalc.js`
- Test: `tests/sleepcalc.test.mjs` (create)

**Context lookup first:** `graphify explain "hmToMin()"`, `graphify explain "fmtMinOfDay()"`, `graphify query "how is a night of sleep stored in days"`. Vault: `sleep-schedule-research.md`.

**Interfaces:**
- Consumes: `util.js` `hmToMin`, `pad`, `ymd`, `parseYmd`, `addDays`, `fmtMinOfDay`.
- Produces (all exported, pure, no `S()`):
  - `LATENCY = 15`, `NAP_ALARM_MIN = 25`, `EVENING_LEAD = 180`
  - `nightMin(hm: string) -> number` (0..1439, minutes after 12:00 noon)
  - `nightClock(n: number) -> 'HH:MM'` (wraps mod 1440, also for negative n)
  - `nightOfTs(ts: number) -> 'YYYY-MM-DD'` (local hour >= 12: the next calendar date; else the same date)
  - `tsAtNight(night: string, n: number) -> number` (local 12:00 of `addDays(night, -1)` plus n minutes, via `Date.setMinutes`)
  - `sleepTargets(window: {start,end}, cfg: {needH}) -> { wake, bed, conflict: null | { endsAfterBed } }` (wake = `nightMin(window.start)`, bed = `wake - needH*60 - LATENCY`, conflict when `nightMin(window.end) > bed`)
  - `tonightBed(plan|null, T) -> number` = `Math.max(T.bed, plan && plan.on ? plan.step : T.bed) - (plan && plan.on ? plan.extra || 0 : 0)`
  - `etaDays(step, target, stepMin) -> number` = `Math.ceil(Math.max(0, step - target) / stepMin) * 3`
  - `etaPhrase(days) -> string`
  - `nightFromTaps(bedTs, upTs) -> null | { date, start, end, hrs, via: 'tap' }` (null if gap < 1 h or > 16 h; hrs `Math.round(gap / 360000) / 10`; date `nightOfTs(bedTs)`)
  - `napAllowed(ts, cfg) -> boolean` (local clock in `[napFrom, napBy)`)
  - `sleepPhase(ts, tonight, wake, inBed) -> 'inbed' | 'evening' | 'day'` (evening when the clock's night minute is in `[tonight - EVENING_LEAD, wake)`)

- [ ] **Step 1: Write the failing tests** in `tests/sleepcalc.test.mjs` (use local-time Dates: `const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime()`):

```js
test('night minutes run from noon, so after-midnight bedtimes sort later', () => {
  assert.equal(nightMin('22:45'), 645); assert.equal(nightMin('00:30'), 750);
  assert.equal(nightMin('05:00'), 1020); assert.equal(nightMin('07:00'), 1140); assert.equal(nightMin('12:00'), 0);
  assert.equal(nightClock(750), '00:30'); assert.equal(nightClock(-30), '11:30'); assert.equal(nightClock(1500), '13:00');
});
test('a night belongs to the date he wakes: noon split', () => {
  assert.equal(nightOfTs(at(2026, 12, 15, 23, 40)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 0, 30)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 11, 59)), '2026-12-16');
  assert.equal(nightOfTs(at(2026, 12, 16, 12, 0)), '2026-12-17');
  assert.equal(tsAtNight('2026-12-16', 750), at(2026, 12, 16, 0, 30));
  assert.equal(tsAtNight('2026-12-16', 645), at(2026, 12, 15, 22, 45));
});
test('targets: wake is the day start, bed works back from it', () => {
  assert.deepEqual(sleepTargets({ start: '07:00', end: '22:30' }, { needH: 8 }), { wake: 1140, bed: 645, conflict: null });
  assert.deepEqual(sleepTargets({ start: '07:00', end: '23:00' }, { needH: 8 }).conflict, { endsAfterBed: 15 });
  assert.deepEqual(sleepTargets({ start: '07:00', end: '01:00' }, { needH: 8 }).conflict, { endsAfterBed: 135 });
  assert.equal(sleepTargets({ start: '07:00', end: '23:00' }, { needH: 7 }).bed, 705);
});
test('tonight: never earlier than the target, except the debt repay', () => {
  const T = { wake: 1140, bed: 645 };
  assert.equal(tonightBed(null, T), 645);
  assert.equal(tonightBed({ on: true, step: 750, extra: 0 }, T), 750);
  assert.equal(tonightBed({ on: true, step: 600, extra: 0 }, T), 645);
  assert.equal(tonightBed({ on: true, step: 750, extra: 30 }, T), 720);
  assert.equal(tonightBed({ on: false, step: 750, extra: 30 }, T), 645);
});
test('eta in nights and words', () => {
  assert.equal(etaDays(750, 645, 20), 18); assert.equal(etaDays(640, 645, 20), 0);
  assert.equal(etaPhrase(18), 'three weeks'); assert.equal(etaPhrase(4), 'four days');
  assert.equal(etaPhrase(1), 'one day'); assert.equal(etaPhrase(7), 'one week'); assert.equal(etaPhrase(0), '');
});
test('a tapped night needs 1 to 16 hours', () => {
  assert.deepEqual(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 7, 5)), { date: '2026-12-16', start: '23:40', end: '07:05', hrs: 7.4, via: 'tap' });
  assert.equal(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 0, 30)), null);
  assert.equal(nightFromTaps(at(2026, 12, 15, 23, 40), at(2026, 12, 16, 16, 41)), null);
  assert.equal(nightFromTaps(at(2026, 12, 16, 5, 0), at(2026, 12, 16, 13, 0)).date, '2026-12-16');
});
test('planned nap window and the evening phase', () => {
  const cfg = { napFrom: '13:00', napBy: '15:00' };
  assert.equal(napAllowed(at(2026, 12, 16, 12, 59), cfg), false); assert.equal(napAllowed(at(2026, 12, 16, 13, 0), cfg), true);
  assert.equal(napAllowed(at(2026, 12, 16, 14, 59), cfg), true); assert.equal(napAllowed(at(2026, 12, 16, 15, 0), cfg), false);
  assert.equal(sleepPhase(at(2026, 12, 16, 21, 29), 750, 1140, false), 'day');
  assert.equal(sleepPhase(at(2026, 12, 16, 21, 30), 750, 1140, false), 'evening');
  assert.equal(sleepPhase(at(2026, 12, 17, 3, 0), 750, 1140, false), 'evening');
  assert.equal(sleepPhase(at(2026, 12, 17, 7, 0), 750, 1140, false), 'day');
  assert.equal(sleepPhase(at(2026, 12, 17, 15, 0), 750, 1140, true), 'inbed');
});
```

- [ ] **Step 2:** `node --test tests/sleepcalc.test.mjs` fails (module missing).
- [ ] **Step 3:** Implement the functions above in `app/js/sleepcalc.js`. Header comment: what a night minute is, and that a night is keyed by its wake date.
- [ ] **Step 4:** `node --test` all pass.
- [ ] **Step 5:** Commit `app/js/sleepcalc.js tests/sleepcalc.test.mjs`: "Sleep: night clock, targets and tap checks (pure)".

### Task 2: The numbers and the ladder (sleepcalc)

**Files:** Modify `app/js/sleepcalc.js`; Test `tests/sleepcalc.test.mjs`.

**Context lookup first:** `graphify query "Sleep Regularity Index"` (expect nothing; then read the vault research note's SRI paragraph).

**Interfaces:**
- Produces:
  - `regularity(days, naps: [{start, end}], endDate, n = 7) -> number | null`. Frame of night w = local 12:00 of `addDays(w, -1)` to 12:00 of w, 1440 minutes. Mark asleep minutes from `days[w].sleep` (`nightMin(start)` to `nightMin(end)`) and from naps of 5 minutes or more whose minutes fall in the frame (via `tsAtNight`). Compare each pair of consecutive logged nights (w and w+1 both logged) minute by minute. SRI = `Math.round(-100 + 200 * matches / compared)`. Null when fewer than 4 nights in the last n are logged or no pair exists.
  - `debt(days, endDate, needH, n = 14) -> number` (sum of `max(0, needH - hrs)` over logged nights, 1 decimal; unlogged nights skipped).
  - `usualBed(days, endDate) -> number | null` (median night minute of the last 7 logged nights with wake dates in the 14 days to endDate; null under 3).
  - `manyShortNights(days, endDate) -> boolean` (5 or more of the last 7 logged nights under 5 hours).
  - `nightRows(days, naps, endDate, step, n = 14) -> [{ date, bed, up, hrs, good, nap }]` oldest first; bed/up night minutes or null; `good = hrs >= 7 && bed <= step + 30`; `nap` true when a nap of 5 minutes or more started on that calendar date.
  - `sleepAdvance(plan, days, night, T, cfg, debtH) -> { plan, offerGentler, reached }`, pure, returns a new object (caller `touch`es). Rules:
    - unchanged (same object, both flags false) when `!plan || !plan.on || plan.at === night`;
    - nights considered: logged w with `plan.moved <= w < night`; on plan when `nightMin(start) <= plan.step + 30`;
    - `base = Math.max(T.bed, plan.step)`; if the last three considered nights exist and are all on plan and `base > T.bed`: `step = Math.max(T.bed, base - cfg.stepMin)`, `moved = night`, `held = 0`, `last = step === T.bed ? 'done' : 'moved'`, `reached = last === 'done'`;
    - else if `base <= T.bed`: `step = T.bed`, `held = 0`, `last = 'target'`;
    - else `held + 1`, `last = 'held'`; when `held >= 7 && cfg.stepMin > 10`: `offerGentler = true`, `held = 0`;
    - repay: `debtH > 4 && (repay || 0) < 3` gives `extra = 30, repay + 1`; otherwise `extra = 0`, `repay = debtH > 4 ? repay : 0`;
    - `prev = tonightBed(plan, T)` (before the change), `at = night`.

- [ ] **Step 1: Failing tests.** Helper `nights(map)` builds `days` from `{ '2026-12-10': ['23:00', '07:00', 8], ... }`.

```js
test('SRI against a hand-worked example', () => {
  const d = nights({ '2026-12-10': ['23:00', '07:00', 8], '2026-12-11': ['00:00', '08:00', 8], '2026-12-12': ['00:00', '08:00', 8], '2026-12-13': ['00:00', '08:00', 8] });
  assert.equal(regularity(d, [], '2026-12-13'), 94);            // 120 of 4320 minutes differ
  const nap = [{ start: at(2026, 12, 12, 14, 0), end: at(2026, 12, 12, 14, 30) }];
  assert.equal(regularity(d, nap, '2026-12-13'), 93);           // the nap sits in the 13th's frame
  const tiny = [{ start: at(2026, 12, 12, 14, 0), end: at(2026, 12, 12, 14, 3) }];
  assert.equal(regularity(d, tiny, '2026-12-13'), 94);          // under 5 minutes is ignored
  delete d['2026-12-10']; assert.equal(regularity(d, [], '2026-12-13'), null);
});
test('debt skips unlogged nights; usual bedtime is the median', () => {
  const d = nights({ '2026-12-10': ['23:30', '07:00', 7.5], '2026-12-11': ['01:00', '07:00', 6], '2026-12-13': ['22:30', '07:00', 8.5] });
  assert.equal(debt(d, '2026-12-13', 8), 2.5);
  assert.equal(usualBed(d, '2026-12-13'), nightMin('23:30'));
  assert.equal(usualBed(nights({ '2026-12-12': ['01:00', '07:00', 6] }), '2026-12-13'), null);
});
test('ladder moves after three on-plan nights since the last move', () => {
  const T = { wake: 1140, bed: 645 }, cfg = { stepMin: 20 };
  const plan = { on: true, from: 750, step: 750, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 750, last: 'start' };
  const d = nights({ '2026-12-11': ['00:40', '07:00', 6.3], '2026-12-12': ['00:55', '07:00', 6.1], '2026-12-13': ['00:20', '07:00', 6.7] });
  const r = sleepAdvance(plan, d, '2026-12-14', T, cfg, 0);
  assert.equal(r.plan.step, 730); assert.equal(r.plan.last, 'moved'); assert.equal(r.plan.moved, '2026-12-14'); assert.equal(r.plan.at, '2026-12-14'); assert.equal(r.plan.prev, 750);
  assert.equal(sleepAdvance(r.plan, d, '2026-12-14', T, cfg, 0).plan, r.plan);                  // once a night
  const late = nights({ '2026-12-11': ['00:40', '07:00', 6.3], '2026-12-12': ['01:30', '07:00', 5.5], '2026-12-13': ['00:20', '07:00', 6.7] });
  const h = sleepAdvance(plan, late, '2026-12-14', T, cfg, 0).plan;
  assert.equal(h.step, 750); assert.equal(h.last, 'held'); assert.equal(h.held, 1);
});
test('ladder clamps at the target, offers smaller steps after a week held, repays debt', () => {
  const T = { wake: 1140, bed: 645 }, on = { '2026-12-11': ['23:00', '07:00', 8], '2026-12-12': ['23:00', '07:00', 8], '2026-12-13': ['23:00', '07:00', 8] };
  const p = { on: true, from: 750, step: 655, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 655, last: 'moved' };
  const r = sleepAdvance(p, nights(on), '2026-12-14', T, { stepMin: 20 }, 0);
  assert.equal(r.plan.step, 645); assert.equal(r.plan.last, 'done'); assert.equal(r.reached, true);
  const g = sleepAdvance({ ...p, step: 750, held: 6, moved: '2026-12-14' }, nights(on), '2026-12-14', T, { stepMin: 20 }, 0);
  assert.equal(g.offerGentler, true); assert.equal(g.plan.held, 0);
  assert.equal(sleepAdvance({ ...p, step: 750, held: 6, moved: '2026-12-14' }, nights(on), '2026-12-14', T, { stepMin: 10 }, 0).offerGentler, false);
  const debtPlan = sleepAdvance({ ...p, step: 750 }, nights({}), '2026-12-14', T, { stepMin: 20 }, 5.5).plan;
  assert.equal(debtPlan.extra, 30); assert.equal(debtPlan.repay, 1);
  assert.equal(sleepAdvance({ ...p, step: 750, repay: 3 }, nights({}), '2026-12-14', T, { stepMin: 20 }, 5.5).plan.extra, 0);
});
test('a very late sleeper: 05:00 bedtimes still ladder', () => {
  const T = { wake: 1140, bed: 645 }, p = { on: true, from: 1020, step: 1020, at: '2026-12-13', moved: '2026-12-11', held: 0, extra: 0, repay: 0, prev: 1020, last: 'start' };
  const d = nights({ '2026-12-11': ['04:50', '11:00', 6.2], '2026-12-12': ['05:10', '11:30', 6.3], '2026-12-13': ['05:20', '11:00', 5.7] });
  assert.equal(sleepAdvance(p, d, '2026-12-14', T, { stepMin: 20 }, 0).plan.step, 1000);
});
test('chart rows: good nights, gaps and naps', () => {
  const d = nights({ '2026-12-12': ['00:20', '07:30', 7.2], '2026-12-13': ['01:30', '07:00', 5.5] });
  const rows = nightRows(d, [{ start: at(2026, 12, 13, 14, 0), end: at(2026, 12, 13, 14, 25) }], '2026-12-13', 750, 3);
  assert.deepEqual(rows.map(r => [r.date, r.bed, r.good, r.nap]), [['2026-12-11', null, false, false], ['2026-12-12', 740, true, false], ['2026-12-13', 810, false, true]]);
  assert.equal(manyShortNights(nights({ '2026-12-09': ['03:00', '07:00', 4], '2026-12-10': ['03:00', '07:00', 4], '2026-12-11': ['03:00', '07:00', 4], '2026-12-12': ['03:00', '07:00', 4], '2026-12-13': ['03:00', '07:00', 4] }), '2026-12-13'), true);
});
```

- [ ] **Step 2:** run, see the new tests fail for missing exports.
- [ ] **Step 3:** implement. Comment the SRI frame choice in one line.
- [ ] **Step 4:** `node --test` all pass.
- [ ] **Step 5:** commit: "Sleep: regularity, debt and the bedtime ladder (pure)".

### Task 3: Cues, lines and push rows (sleepcalc)

**Files:** Modify `app/js/sleepcalc.js`; Test `tests/sleepcalc.test.mjs`.

**Context lookup first:** `graphify explain "buildPlan()"`, `graphify explain "fingerprint()"`, `graphify query "what does the island show for a notice with buttons"`.

**Interfaces:**
- Produces:
  - `sleepState(st, ts) -> { T, night, tonight, plan, inBed, bedAt, forgot }` reading a state object only: `T = sleepTargets(st.settings.window, st.settings.sleep)`, `plan = st.sleep.plan && st.sleep.plan.on ? st.sleep.plan : null`, `bedAt = st.sleep.now && st.sleep.now.at || null`, `inBed = !!bedAt`, `forgot = inBed && ts - bedAt > 16 h`.
  - `routineNames(names: string[]) -> string` ('' | 'a' | 'a, then b'; first letter lowercased unless the second letter is a capital; trailing full stop removed).
  - `windLine(clockMin, bedMin, names, h24)` (C-wind; clockMin and bedMin are night minutes, shown with `fmtMinOfDay((n + 720) % 1440, h24)`).
  - `sleepCues({ night, tonight, cfg, names, h24 }) -> [{ kind, at, text, button }]` in time order: `caf` (only `cfg.caffeine`, at `tonight - cfg.cafH * 60`), `wind` (only `cfg.windDownMin > 0`, at `tonight - windDownMin`, button `'habits'` when names), `bed` (at tonight, button `'bed'`), `late` (at `tonight + 90`, button `'bed'`); `at` in ms via `tsAtNight(night, ...)`; button is `'habits' | 'bed' | null`.
  - `dueCue(cues, ts, said: {kind: nightKey}, night) -> cue | null`: take the latest cue with `at <= ts`; return it only if `ts < at + 60 min` and `said[kind] !== night`, otherwise null (an earlier cue is never shown once a later one is due).
  - `upLine(upTs, wakeTs, wakeMin, h24, { rest, winter }) -> string` (C-up-on within 30 minutes after the wake time or earlier; C-up-late after; '' on a rest day).
  - `isWinter(date) -> boolean` (`// shortcut: northern months Nov to Feb, no location; upgrade when the app knows where he is`).
  - `planSay(state, ctx) -> string` (header line; order: forgot, inBed, `extra > 0` repay, then by `plan.last`; ctx = `{ debtH, stepMin, h24 }`).
  - `sleepPushRows(st, ts, names, nap: { lastStart } | null, h24) -> [{ dedupe_key, send_at, title, body, tag }]`: only cues with `at > ts`, none when no plan, `!st.settings.sleep.push` or in bed; `dedupe_key: 'sleep' + kind + ':' + night`, `title: 'Sleep'`, `body: text`, `tag: 'hq-sleep'`. Plus, when `nap`, `{ dedupe_key: 'napalarm:' + nap.lastStart, send_at: lastStart + 25 min, title: 'Nap', body: C-nap-alarm body, tag: 'hq-sleep' }` if still in the future.

- [ ] **Step 1: Failing tests:**

```js
test('the wind-down line names the before bed routine', () => {
  assert.equal(windLine(705, 750, ['Screens off an hour before bed', 'Read a book'], true),
    'It is 23:45. Bed is at 00:30. Time for your before bed routine: screens off an hour before bed, then read a book.');
  assert.equal(windLine(705, 750, ['Read a book'], true), 'It is 23:45. Bed is at 00:30. Time for your before bed routine: read a book.');
  assert.equal(windLine(705, 750, [], true), 'It is 23:45. Bed is at 00:30. Dim the lights and put the phone down.');
  assert.equal(routineNames(['Call Mum', 'TV off.']), 'call Mum, then TV off');
});
test('cues for an after-midnight bedtime land on the right dates', () => {
  const cfg = { windDownMin: 45, caffeine: true, cafH: 8 };
  const c = sleepCues({ night: '2026-12-17', tonight: 750, cfg, names: ['Read a book'], h24: true });
  assert.deepEqual(c.map(x => x.kind), ['caf', 'wind', 'bed', 'late']);
  assert.equal(c[1].at, at(2026, 12, 16, 23, 45)); assert.equal(c[2].at, at(2026, 12, 17, 0, 30)); assert.equal(c[3].at, at(2026, 12, 17, 2, 0));
  assert.equal(c[0].at, at(2026, 12, 16, 16, 30)); assert.equal(c[1].button, 'habits'); assert.equal(c[2].button, 'bed');
  assert.deepEqual(sleepCues({ night: '2026-12-17', tonight: 750, cfg: { windDownMin: 0, caffeine: false }, names: [], h24: true }).map(x => x.kind), ['bed', 'late']);
});
test('one cue at a time: the latest due, once a night', () => {
  const c = sleepCues({ night: '2026-12-17', tonight: 750, cfg: { windDownMin: 45 }, names: [], h24: true });
  assert.equal(dueCue(c, at(2026, 12, 16, 23, 50), {}, '2026-12-17').kind, 'wind');
  assert.equal(dueCue(c, at(2026, 12, 17, 0, 40), {}, '2026-12-17').kind, 'bed');
  assert.equal(dueCue(c, at(2026, 12, 17, 0, 40), { bed: '2026-12-17' }, '2026-12-17'), null);
  assert.equal(dueCue(c, at(2026, 12, 16, 22, 0), {}, '2026-12-17'), null);
});
test('push rows: future only, next-day dates, none while in bed', () => {
  const st = { settings: { window: { start: '07:00', end: '22:30' }, sleep: { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8 } },
    sleep: { now: null, plan: { on: true, step: 750, extra: 0 } } };
  const rows = sleepPushRows(st, at(2026, 12, 16, 22, 0), [], null, true);
  assert.deepEqual(rows.map(r => r.dedupe_key), ['sleepwind:2026-12-17', 'sleepbed:2026-12-17', 'sleeplate:2026-12-17']);
  assert.equal(new Date(rows[1].send_at).getDate(), 17);
  assert.equal(rows[0].body, 'It is 23:45. Bed is at 00:30. Dim the lights and put the phone down.');
  assert.deepEqual(sleepPushRows({ ...st, sleep: { ...st.sleep, now: { at: 1, _m: 1 } } }, at(2026, 12, 16, 22, 0), [], null, true), []);
  assert.deepEqual(sleepPushRows({ ...st, settings: { ...st.settings, sleep: { ...st.settings.sleep, push: false } } }, at(2026, 12, 16, 22, 0), [], null, true), []);
  const nap = sleepPushRows(st, at(2026, 12, 16, 14, 0), [], { lastStart: at(2026, 12, 16, 13, 50) }, true).find(r => r.dedupe_key.startsWith('napalarm'));
  assert.equal(Date.parse(nap.send_at), at(2026, 12, 16, 14, 15));
});
test('lines when he gets up and in the window header', () => {
  const wake = at(2026, 12, 16, 7, 0);
  assert.equal(upLine(at(2026, 12, 16, 7, 20), wake, 1140, true, { rest: false, winter: false }), 'On time. Get outside for ten minutes of daylight.');
  assert.equal(upLine(at(2026, 12, 16, 7, 20), wake, 1140, true, { rest: false, winter: true }), 'On time. Switch on the brightest light you have.');
  assert.equal(upLine(at(2026, 12, 16, 8, 10), wake, 1140, true, { rest: false, winter: false }), 'You are up. The clock has been running since 07:00.');
  assert.equal(upLine(at(2026, 12, 16, 8, 10), wake, 1140, true, { rest: true, winter: false }), '');
  // planSay: one assertion per Copy row C-say-*, built with sleepState on small state objects
});
```

Write the `planSay` assertions for every C-say row (start, moved with stepMin 20, held at 00:30, done at 22:45, target, repay with debt 5.5, in bed, forgot with bedAt 23:40).

- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** all pass. **Step 5:** commit "Sleep: cues, lines and push rows (pure)".

### Task 4: Sleep state, settings defaults, merge, radar goal

**Files:**
- Modify: `app/js/store.js` (`defaultSettings`, `defaultState`), `app/js/merge.js` (`mergeStates`), `app/js/engine.js` (`homeMeasures`)
- Test: `tests/sleep-state.test.mjs` (create), `tests/engine.test.mjs` (add one test)

**Context lookup first:** `graphify explain "mergeStates()"`, `graphify explain "normalize()"`, `graphify affected "homeMeasures()"`, `graphify explain "newerOf()"`.

**Interfaces:**
- Produces: `S().sleep` and `S().settings.sleep` always present after `normalize`; merge rule `out.sleep = { now: stamped(p.now, s.now), plan: stamped(p.plan, s.plan) }` where the copy with the larger `_m` wins and a missing one loses; `homeMeasures` sleep share uses `Number(st.settings.sleep && st.settings.sleep.needH) || 8`.

- [ ] **Step 1: Failing tests** in `tests/sleep-state.test.mjs`:

```js
test('old backups load with sleep defaults', () => {
  const st = normalize({ settings: { window: { start: '07:00', end: '23:00' } }, habits: [{ id: 'h1', name: 'Walk', history: {} }] });
  assert.deepEqual(st.sleep, { now: null, plan: null });
  assert.deepEqual(st.settings.sleep, { needH: 8, stepMin: 20, windDownMin: 45, push: true, caffeine: false, cafH: 8, napMax: 30, napFrom: '13:00', napBy: '15:00' });
  assert.equal(st.habits.length, 1);
  assert.deepEqual(defaultState().habits, []);
});
test('two devices: getting up wins over an older Going to bed', () => {
  const a = defaultState(), b = defaultState();
  b.sleep.now = { at: 1000, _m: 1000 };                 // B still thinks he is in bed
  a.sleep.now = { at: null, _m: 2000 };                 // A tapped I'm up later
  assert.equal(mergeStates(a, b, 'x').sleep.now.at, null);
  assert.equal(mergeStates(b, a, 'x').sleep.now.at, null);
  const c = defaultState(); c.sleep.plan = { on: true, step: 750, _m: 5 };
  assert.equal(mergeStates(defaultState(), c, 'x').sleep.plan.step, 750);
});
```

In `tests/engine.test.mjs`, next to the `homeMeasures` test (around line 641): with `st.settings.sleep.needH = 7.5` and 7.5 hours slept, `by('sleep').share === 1`. Keep the existing `share = 7.5 / 8` assertion green.

- [ ] **Step 2:** fail. **Step 3:** implement: `sleep: { needH: 8, ... }` in `defaultSettings()`; `sleep: { now: null, plan: null }` in `defaultState()` after `halfReviews`; the merge rule after `halfReviews`; the `sleepGoal` line in `homeMeasures`. **Step 4:** all pass. **Step 5:** commit "Sleep: state, settings defaults and merge".

### Task 5: Habit groups data and default habits

**Files:**
- Modify: `app/js/engine.js` (near `HABIT_DIFF`), `app/js/store.js` (`starterContent`), `app/js/assistant.js` (`gather`)
- Test: `tests/engine.test.mjs`, `tests/assistant.test.mjs`

**Context lookup first:** `graphify explain "starterContent()"`, `graphify explain "habitsDue()"`, `graphify explain "gather()"`.

**Interfaces:**
- Produces:
  - `export const HABIT_GROUPS = [['morning', 'Morning'], ['evening', 'Evening'], ['bed', 'Before bed'], ['none', 'Unscheduled']]`
  - `export const groupOf = h => (HABIT_GROUPS.some(g => g[0] === h.group) ? h.group : 'none')`
  - `export const groupRank = h => HABIT_GROUPS.findIndex(g => g[0] === groupOf(h))`
  - `export const bedRoutine = date => habitsDue(date).filter(h => groupOf(h) === 'bed' && h.history[date] !== 'done').map(h => h.name)` (list order)
  - `starterContent().habits`, seven habits in this order, each `{ id: slug('hab', name), name, emoji: '', difficulty, color, schedule: { type: 'daily' }, startDate: today(), history: {}, group, notes? }`:

| name | group | difficulty | color | notes |
|---|---|---|---|---|
| Get morning sunlight | morning | easy | #F0A44B | 10 minutes outside within an hour of waking. |
| Move for 20 minutes | morning | medium | #F26D63 | |
| Plan tomorrow | evening | easy | #8B7CF6 | |
| Tidy up for 10 minutes | evening | easy | #56CFB2 | |
| Screens off an hour before bed | bed | medium | #6FB1F0 | |
| Read a book | bed | easy | #2BC4E0 | |
| Drink 2 litres of water | none | easy | #5FCB8B | |

  - `gather().habitsLeft` sorted by `groupRank` (stable), so the orb's "habits left today" line follows Morning, Evening, Before bed, Unscheduled.

- [ ] **Step 1: Failing tests:** `groupOf({})` is `'none'`, `groupOf({ group: 'bed' })` is `'bed'`, `groupOf({ group: 'x' })` is `'none'`; `starterContent().habits.map(h => [h.name, h.group])` equals the table; every id starts with `hab`; `bedRoutine(T)` on a state seeded with the starter habits returns `['Screens off an hour before bed', 'Read a book']`, and after ticking Read a book returns only the first; in `assistant.test.mjs`, a state with habits `[{name:'Read', group:'bed'}, {name:'Walk', group:'morning'}, {name:'Water'}]` (daily, due today) gives `gather().habitsLeft` `['Walk', 'Read', 'Water']`.
- [ ] **Step 2:** fail. **Step 3:** implement (extend the `hab()` helper to take `group` and `notes`). **Step 4:** pass. **Step 5:** commit "Habits: groups and good default habits for a new dashboard".

### Task 6: Habits tab by group, drag between groups, the When switch

**Files:**
- Modify: `app/js/views/habits.js` (`render`, `mount`, `openHabit`, actions), `app/js/bus.js` (`ui.habScroll: null`), `app/css/views.css` (habits section)

**Context lookup first:** `graphify explain "makeSortable()"`, `graphify explain "reorderWithin()"`, `graphify query "track activities drag between kinds"` (the pattern to copy: `track.js` `wireSort` and `views.css` `html.dragging-on .tier.is-empty`), `graphify explain "swHtml()"`. Register lines to respect: habits rows (to-do tinted like tasks, done quiet), group labels mono 11-12px uppercase tracked.

**Interfaces:**
- Consumes: `E.HABIT_GROUPS`, `E.groupOf` (Task 5).
- Produces: section markup `<section class="hab-grp${n ? '' : ' is-empty'}" data-group="{key}"><div class="hab-sec-row"><span class="eyebrow hab-sec">{Label}</span><span class="hab-cnt">{done}/{total}</span></div><div class="habs">...</div></section>` inside `#hab-lists`; `ui.habScroll = 'bed'` scrolls to that section on the next mount, then is cleared.

- [ ] **Step 1:** Replace the four status sections in `render()` with the four group sections in `HABIT_GROUPS` order. Inside a group, keep list order but sink done-today habits to the end (stable): to do, frozen today, not due today, done. Count: `done` = habits in the group done today; `total` = habits in the group due today plus those done on a day off. The "Every habit due today is done." card stays above the groups when it shows today. Empty groups render with `is-empty`.
- [ ] **Step 2:** CSS: `.hab-grp.is-empty { display: none }`, `html.dragging-on .hab-grp.is-empty { display: block }`, an empty group's `.habs` gets `min-height: 64px`, a dashed `var(--line-2)` 1px border and `var(--r-ctl)` radius; `.hab-sec-row` is a flex row with the count right-aligned in `var(--font-mono)` 11px `var(--text-3)`.
- [ ] **Step 3:** `mount`: `makeSortable(lists, { item: '.hab', container: '.habs', zone: '.hab-grp', group: true, onDrop({ el, to }) {...} })`. On drop read `S()` fresh, find the habit by `el.dataset.id`, set `group = to.closest('.hab-grp').dataset.group` and `touch()` only when it changed, then `st.habits = reorderWithin(st.habits, ids of to's .hab children)`, `E.invalidate(); save()`. After the existing mount work: if `ui.habScroll`, `root.querySelector('[data-group="' + ui.habScroll + '"]')?.scrollIntoView({ block: 'start', behavior: motion off ? 'auto' : 'smooth' })`, then `ui.habScroll = null`.
- [ ] **Step 4:** `openHabit`: `let group = E.groupOf(cur)`; add a field `When` before Difficulty in `body()`: `<div data-g="grp">${swHtml(segHtml('habit.grp', E.HABIT_GROUPS, group), 'habit-grp')}</div>`; the click handler sets `group = v` for `g === 'grp'`; `fields.group = group`.
- [ ] **Step 5:** `node --test` passes. Browser check (own server and tab, demo data): Habits tab shows the groups in order; the four labels' `getBoundingClientRect().left` agree within 1px; an empty group has height 0; start a drag (mouse down on a row, move 10px) and the empty groups appear; drop a habit into Before bed and after reload it is there with `group: 'bed'` in `S().habits`; the editor switch's pill sits under the chosen option (pill rect inside the button rect within 2px) and saving moves the habit.
- [ ] **Step 6:** commit "Habits: Morning, Evening, Before bed and Unscheduled, drag between them".

### Task 7: The focus field's night tone (opt-in)

**Files:** Modify `app/js/focusfield.js`; Test `tests/focusfield.test.mjs` (create).

**Context lookup first:** `graphify explain "fieldHtml()"`, `graphify affected "fieldHtml()"`, register lines 162-185 (field endings, paced clocks, no racing).

**Interfaces:**
- Produces: `fieldHtml(pct, goal, live, label, { tone } = {})`. With `tone: 'night'` the markup gains `data-tone="night"`; without it the output is byte-identical to today's.
- In `draw()`, only for a canvas whose box has `data-tone="night"`: speed factor `k = .35` applied to `t` and to the `clk.sweep`, `clk.spark`, `clk.load` reads (never change the global clocks); `cv._wig = 0`; palette fixed `{ h: 228, s: .55, l: .5, h2: 258 }`; `g.globalAlpha = .45` for the points and sparks; no hour marks. The loop keeps its 33 ms frame and still frame under motion off.

- [ ] **Step 1: Failing test:** `fieldHtml(.5, 6, false, 'x')` equals `'<div class="ff" data-pct="0.5000" data-goal="6" data-live="0" role="img" aria-label="x"><canvas class="ff-cv" aria-hidden="true"></canvas></div>'`; `fieldHtml(.5, 8, false, '', { tone: 'night' })` contains `data-tone="night"`.
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** pass; Home's Focus today field looks the same as before (browser glance).
- [ ] **Step 5:** commit "Focus field: a slow, dim night tone for a backdrop".

### Task 8: The night chart (charts.js)

**Files:** Modify `app/js/charts.js`; Test `tests/charts.test.mjs`.

**Context lookup first:** `graphify explain "weekColumns()"` (house SVG-string style), mockup `sleep-v1.html` lines 156-187 (the geometry to port).

**Interfaces:**
- Consumes: rows from `nightRows` (Task 2).
- Produces: `nightChart(rows, { target, wake, h24 }) -> string` (SVG, `viewBox="0 0 544 230"`, `preserveAspectRatio="none"`). Geometry from the mockup: top 4, bottom 206, left 40, right 78; y range from `y0 = Math.floor(Math.min(600, target - 30, ...beds - 30) / 60) * 60` to `y1 = 1440` (12:00); grid hairlines `rgba(200,212,255,.06)` with mono labels at y0 and at 720, 960, 1200, 1440 (00:00, 04:00, 08:00, 12:00); plan line dashed `var(--accent)` labelled `{target} plan`; wake line `#E8ECF5` at .35 labelled `{wake} wake`; one column per row, bar `x = left + i*cw + cw*.24`, width `cw*.52`, `rx="3"`, `class="nb"`, `style="animation-delay:{i*35}ms"`; good bars fill a cyan gradient (`#36D6F5` to 12%), others amber (`#F5B84B` to 12%), each with a 2px solid cap; a missing night is a dashed outline from 00:00 to the wake line; a nap is a `#FF4FD8` circle r 3.5 at `bottom - 6`; day label is the weekday's first letter (en-GB). Gradient ids `slg-c` and `slg-a`.

- [ ] **Step 1: Failing test:** for 14 rows with 12 logged, 1 nap: `(svg.match(/class="nb"/g) || []).length === 12`; contains `22:45 plan` and `07:00 wake`; contains one `stroke-dasharray="2 3"` per missing night; contains `#FF4FD8` once; no `NaN`; with a 21:00 bedtime the y0 label is `20:00`.
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** pass. **Step 5:** commit "Charts: the night chart for the Sleep window".

### Task 9: One-tap logging, the plan tick, Home logbook and radar

**Files:**
- Create: `app/js/sleep.js`
- Modify: `app/js/flows.js` (`openSleep` exported with a prefill), `app/js/main.js` (import, `housekeeping`), `app/js/views/home.js` (`logbookHtml`, `todayBodyHtml` sleep action, `tick`), `app/js/engine.js` (`napActivity`, used in Task 13 but defined here with its test)
- Test: `tests/engine.test.mjs` (`napActivity`)

**Context lookup first:** `graphify explain "openSleep()"`, `graphify explain "logbookHtml()"`, `graphify explain "housekeeping()"`, `graphify explain "breakActivity()"`, `graphify explain "toast()"`, `graphify query "which actions open the sleep log"`.

**Interfaces:**
- Consumes: Tasks 1 to 5.
- Produces (sleep.js):
  - `export function now(ts = Date.now())` returns `sleepState(S(), ts)` (Task 3).
  - `export function phaseNow(ts = Date.now()) -> 'inbed' | 'evening' | 'day'`.
  - `export function goToBed()`: if `S().sleep.now?.at` is set and under 4 hours old, do nothing; else `S().sleep.now = touch({ at: Date.now() })`, `save()`, `toast(C-say-bed)`.
  - `export function wakeUp()`: `at = S().sleep.now?.at`; return when none; `night = nightFromTaps(at, Date.now())`; always clear with `S().sleep.now = touch({ at: null })`; if null: `save()`, `toast(C-tap-bad)`, `openSleep(nightOfTs(at), { start: clock(at), end: clock(now) })`; else write `S().days[night.date].sleep = { start, end, hrs, via }` (create the day object if missing), `E.invalidate(); save()`, toast `upLine(...)` when not empty (rest from `E.isRest(night.date)`, winter from `isWinter`).
  - `export function tick(ts = Date.now())`: advance the plan once a night (`sleepAdvance` with `debt(S().days, addDays(night, -1), needH)`; when it returns a new object, write `S().sleep.plan = touch(next)` and `saveQuiet()`; on `reached` toast C-say-done; on `offerGentler` toast C-gentler with button `Smaller steps` that sets `settings.sleep.stepMin` to the next lower of 30, 20, 10 and saves; when `manyShortNights` and `game.notif.sleepDoc !== month`, toast C-doctor and stamp). Cues and naps are added in Tasks 12 and 13.
  - actions: `'sleep.open'` (no plan: `openSleepSetup()`, else `openSleepWindow()`; Tasks 10 and 11 add these, so until then `'sleep.open'` calls `openSleep()`), `'sleep.bed'`, `'sleep.up'`, `'sleep.forgotYes'` (read `S().sleep.now?.at` first; clear the stamp, open manual entry prefilled with the stamp's clock and the wake time), `'sleep.forgotNo'` (clear the stamp).
- flows.js: `export function openSleep(date = today(), pre = null)`; `pre = { start, end }` fills the two time fields instead of the stored values or defaults.
- engine.js: `export function napActivity(create = false)` mirrors `breakActivity` (id `slug('act', 'Nap')`, else the first escape named Nap, else a new tracked escape `{ name: 'Nap', color: '#7C86C8' }`, with the tombstone branch).
- Home logbook Sleep item: `phaseNow()` decides it. inbed: label `I'm up`, icon `sun`, `data-act="sleep.up"`, class `log act`; evening: `Going to bed`, icon `moon`, `sleep.bed`, class `log act`; day: as today but `data-act="sleep.open"` and the hours value. `.log.act` is tinted like `.btn.primary` (accent 12-18% over black, accent hairline). The logbook header gains `<button class="btn sm ghost" data-act="sleep.open">Sleep</button>`. Home `tick` re-renders when `phaseNow()` differs from the phase it rendered.
- Radar: the sleep measure's action becomes `{ act: 'sleep.open', to: 'sleep' }` in `todayBodyHtml`.
- main.js: `import * as Sleep from './sleep.js'`; `Sleep.tick()` in `housekeeping()` after `nudgeTick()`.

- [ ] **Step 1: Failing test:** `napActivity(false)` is null on an empty state; `napActivity(true)` creates one escape named Nap with id `slug('act','Nap')`; a second call returns the same; with a tombstone on that id it gets a fresh uid.
- [ ] **Step 2:** fail. **Step 3:** implement all of the above. **Step 4:** `node --test` passes.
- [ ] **Step 5: Browser check** (own server and tab, demo data): import `store.js` and `sleep.js` in the page. In the evening phase (`Sleep.phaseNow(<a ts at 23:00>)` is `'evening'`) the logbook reads Going to bed; tap it: `S().sleep.now.at` is set and the island says C-say-bed. Set `S().sleep.now.at` to 7.5 hours ago, `save()`, tap I'm up: last night appears in `S().days[<wake date>].sleep` with `via: 'tap'` and the logbook shows the hours. Set it to 30 minutes ago and tap I'm up: no night is written and manual entry opens prefilled. Radar sleep spoke opens manual entry (until Task 10).
- [ ] **Step 6:** commit "Sleep: Going to bed and I'm up from the logbook, nightly plan tick".

### Task 10: The Sleep window

**Files:**
- Create: `app/js/sleep-view.js`
- Modify: `app/js/sleep.js` (`'sleep.open'`, `'sleep.edit'`; the Nap button's `'sleep.nap'` action arrives in Task 13), `app/css/views.css` (new `.slm` block)

**Context lookup first:** `graphify explain "openModal()"`, `graphify query "modal window class lvm effm"` (how a window adds its own class in onMount), `graphify explain "wakeField()"`, `graphify explain "rollHtml()"`. Load `alien-pixels`; open the mockup in your own tab next to the build.

**Interfaces:**
- Consumes: `nightChart` (Task 8), `fieldHtml` with tone (Task 7), `regularity`, `debt`, `nightRows`, `etaDays`, `etaPhrase`, `planSay`, `sleepState` (Tasks 1 to 3), `E.napActivity`.
- Produces: `export function openSleepWindow()`; window class `slm`; element ids `sl-fig`, `sl-lbl`.

- [ ] **Step 1:** `openSleepWindow()` = `openModal({ title: 'Sleep', say: planSay(...), body, footer: '', onMount, onClose })`. Body, top to bottom, as the mockup's first card:
  - label (`C-lbl-bed`, or `C-lbl-in` from the wind-down time to bed, or `C-lbl-asleep` in bed), figure in mono 44px (`00:30`, or `38m` / `1h 5m`, or `6<small>h</small>48<small>m</small>`), delta `C-md` only when `plan.prev !== tonight`, as `-{prev - tonight}m` in green with the grey suffix;
  - eta line: `C-eta` / `C-eta-on` / `C-eta-in`;
  - chart (`nightChart(nightRows(days, naps, today, step), {...})` in `.sl-chart`, the key `C-key` under it, `C-empty` over the chart when no night is logged), hidden in bed;
  - two-up: Regularity value (`C-reg-null` in place of the number when null) and Sleep debt `{debt}<small>h</small>`, each with a delta against the same number 7 days earlier (green when regularity rises or debt falls, else red, grey `C-vs`; no delta in bed or when either side is null);
  - actions row: `Going to bed` (`.btn primary`, `sleep.bed`) or, in bed, a full-width `I'm up` (`.btn primary`, 56px high on phones); `Nap` / `Stop nap` (`.btn`, `sleep.nap`); text link `Edit nights` (`sleep.edit`: close, then `openSleep(today())`). When `forgot`: `Yes` (`sleep.forgotYes`) and `Not tonight` (`sleep.forgotNo`) replace Going to bed.
  - in bed: `<div class="sl-night" aria-hidden="true">${fieldHtml(asleepMin / (needH * 60), needH, false, '', { tone: 'night' })}</div>` absolutely behind the label and figure (inset 0 0 auto 0, 190px high, `mask-image: linear-gradient(#000 55%, transparent)`, `pointer-events: none`); label, figure and eta sit above it (`position: relative; z-index: 1`).
  - Naps for the numbers: sessions of `E.napActivity(false)` as `{ start, end }`.
- [ ] **Step 2:** `onMount`: `el.classList.add('slm')`, `wakeField()`, a 30 s interval that updates only `#sl-lbl`, `#sl-fig` and the night field (`setField`), cleared in `onClose`. Buttons that change state (`sleep.bed`, `sleep.up`, `sleep.nap`, forgot ones) close the window first.
- [ ] **Step 3:** CSS `.modal.slm { width: min(600px, 100%) }` and the mockup's rules for `.lbl`, `.figrow`, `.eta`, `.chart`, `.key`, `.two`, `.acts` (mockup lines 11-33) scoped under `.slm`, mapped to the house tokens in `app/css/tokens.css` (`--font-mono`, `--text`, `--text-2`, `--text-3`, `--line`, `--line-2`, `--accent`). Bars build once: `.slm .nb { transform-box: fill-box; transform-origin: top; animation: sl-drop .7s cubic-bezier(.2,.8,.2,1) both }`, `:root[data-motion="off"] .slm .nb { animation: none }`.
- [ ] **Step 4:** `'sleep.open'` now opens the window when a plan is on (setup comes in Task 11; until then with no plan it opens the window with the target as the figure).
- [ ] **Step 5:** `node --test` passes. Browser check: seed 14 nights (12 logged, one nap) and a plan; open from the radar spoke and from the logbook header. Measure: window width at most 600 CSS px; the figure, chart and two-up stay inside the window (`rect.right <= modal.right`); the two-up columns are equal width within 2px; the action buttons share a top within 2px; 12 `.nb` bars. Set `sleep.now.at` 6 hours ago: the window shows Asleep for, the night field draws behind it (canvas width > 0, `.sl-night` top equals the body top within 2px) and I'm up. Toggle motion off: still frame, no bar animation.
- [ ] **Step 6:** commit "Sleep: the Sleep window".

### Task 11: The setup window, Settings row, onboarding sentence

**Files:**
- Modify: `app/js/sleep-view.js` (`openSleepSetup`), `app/js/sleep.js` (`'sleep.setup'`, `'sleep.open'` routing), `app/js/views/settings.js` (`dayHtml`), `app/js/views/onboarding.js` (step 3), `app/css/views.css`

**Context lookup first:** `graphify explain "dayHtml()"`, `graphify explain "startOnboarding()"`, `graphify explain "switchHtml()"`, `graphify explain "pushState()"`, `graphify explain "resyncClock()"`.

**Interfaces:**
- Consumes: `sleepTargets`, `usualBed`, `etaDays`, `etaPhrase`, `nightOfTs`.
- Produces: `export function openSleepSetup()`; window class `slm slm-set` (`width: min(560px, 100%)`).

- [ ] **Step 1:** Body as the mockup's second card, one `.q` block each (copy rows C-set-*): conflict block first when `sleepTargets(...).conflict` and not dismissed (styled like the mockup's conflict card: its title `C-conf-title` in 17px 600, sentence, three buttons; `End my day at {target}` sets `S().settings.window.end = nightClock(bed)`, `E.invalidate()`, `resyncClock()`, `save()`; `Plan for 7 hours` sets the draft need to 7; `Keep both` hides the block for this window); need stepper (7 to 9 by 0.5, mono `8h`, buttons labelled `Less` and `More` for screen readers); day sentence with the `Change your day hours` link (`nav.go` to settings, closing the window); start question (hidden when editing an existing plan); pace switch (`swHtml(segHtml('sleep.pace', [['10','Gentle'],['20','Steady'],['30','Fast']], ...), 'sleep-pace')`) with the eta sentence under it; three toggle rows with `switchHtml`. Every draft value lives in the window's closure and redraws with `redrawSegs` so the pill survives.
- [ ] **Step 2:** Submit (`Start the plan`, or `Save` when a plan is on): write `S().settings.sleep` fields (`needH`, `stepMin`, `windDownMin` 45 or 0, `push`, `caffeine`), then for a new plan `S().sleep.plan = touch({ on: true, from, step: Math.max(from, T.bed), at: nightOfTs(Date.now()), moved: nightOfTs(Date.now()), held: 0, extra: 0, repay: 0, prev: Math.max(from, T.bed), last: 'start' })`; editing keeps the plan and only `touch`es it if the target changed. `E.invalidate(); save()`. Left button when editing: `Stop the plan` sets `S().sleep.plan = touch({ ...plan, on: false })`.
- [ ] **Step 3:** `'sleep.open'`: no plan on, open setup; else the window. `'sleep.setup'` opens setup.
- [ ] **Step 4:** Settings > Your day: after the Productive window row, `row('Sleep plan', C-settings hint, '<button class="btn sm" data-act="sleep.setup">Set it up | Edit the plan</button>')`.
- [ ] **Step 5:** Onboarding step 3: after the form row, `<p class="muted" id="onb-bed">C-onb</p>`; on `input` of `#onb-start` update its text from `sleepTargets({ start, end }, { needH: 8 })`.
- [ ] **Step 6:** `node --test` passes. Browser check: with no plan, Sleep opens setup; with window 07:00 to 23:30 the conflict block shows; `Plan for 7 hours` changes the bed to 23:45 and hides the 7 hours button; the pace pill's rect sits inside the Steady button within 2px and slides on Fast; the eta sentence updates; Start the plan writes `S().sleep.plan` with `last: 'start'`; reopening shows the window with C-say-start; Settings row button opens setup with `Save`.
- [ ] **Step 7:** commit "Sleep: the plan setup window, Settings row and onboarding line".

### Task 12: Cues through the orb and push

**Files:** Modify `app/js/sleep.js` (`tick`), `app/js/notify.js` (`buildPlan`, `fingerprint`), `app/js/main.js` (nothing new if `tick` is already wired).

**Context lookup first:** `graphify explain "buildPlan()"`, `graphify explain "fingerprint()"`, `graphify explain "notice()"`, `graphify query "island holds notices while a timer runs"`. Register lines: island while a timer runs shows only the timer; queued items show after it stops.

**Interfaces:**
- Consumes: `sleepCues`, `dueCue`, `sleepPushRows`, `E.bedRoutine`, `E.runningActivity`.
- Produces: cues as `toast('Sleep', cue.text, { ms: 9000, buttons })` (the island shows the title small and bold and types the body word by word; every other sleep notice in this plan uses the same `'Sleep'` title with the line as the body); buttons: `'habits'` gives `{ label: 'Show me', run: () => { ui.habScroll = 'bed'; runAction('nav.go', { tab: 'habits' }); } }`, `'bed'` gives `{ label: 'Going to bed', run: goToBed }`.

- [ ] **Step 1:** In `tick(ts)`: when a plan is on and he is not in bed, `const said = { caf: n.sleepCaf, wind: n.sleepWind, bed: n.sleepBed, late: n.sleepLate }`; `const c = dueCue(sleepCues({ night, tonight, cfg, names: E.bedRoutine(today()), h24 }), ts, said, night)`; if one: stamp it and every earlier passed cue of this night in `game.notif` (`sleepCaf`, `sleepWind`, `sleepBed`, `sleepLate` = night), `saveQuiet()`, then toast it. The island already holds it while a timer runs.
- [ ] **Step 2:** Morning: in bed, `ts >= tsAtNight(night of the bed stamp, T.wake)` and under 2 hours past it, and `n.sleepUp !== that night`: stamp, toast C-morning with button `I'm up` (runs `wakeUp`).
- [ ] **Step 3:** `buildPlan()`: after the subs block and outside the `if (!rest) { ... }` block (cues go out on rest days too), `sleepPushRows(st, Date.now(), E.bedRoutine(t), napRun, st.settings.clock24 !== false).forEach(r => add(r))` where `napRun` is the running activity when it is the Nap activity with `runPlan === 'nap'`, else null. `fingerprint()`: append `JSON.stringify(st.settings.sleep)`, the plan's `on:step:extra`, `st.sleep.now && st.sleep.now.at ? 'bed' : '-'`, `nightOfTs(Date.now())` (so a held night still replans after noon), and `E.bedRoutine(t).join(',')`.
- [ ] **Step 4:** `node --test` passes (push rows are pinned in Task 3). Browser check: plan on with tonight 00:30; call `Sleep.tick(<ts 23:50 tonight>)`: the island shows C-wind with the two default Before bed names and Show me; Show me opens Habits scrolled so the Before bed section's top is within 80px of the top bar's bottom; a second `tick` at 23:55 shows nothing; `tick(<00:40>)` shows C-bedcue with Going to bed; start any timer and `tick(<02:05>)`: the island keeps the timer and the orb pulses; stop the timer and the late line appears.
- [ ] **Step 5:** commit "Sleep: wind-down, bed and morning cues on the orb and by push".

### Task 13: Naps

**Files:** Modify `app/js/sleep.js` (`'sleep.nap'`, `tick`), Test `tests/engine.test.mjs` (split behaviour on a planned nap).

**Context lookup first:** `graphify explain "splitSession()"`, `graphify explain "stopAndRate()"`, `graphify explain "comboWalk()"`, `graphify query "activity.toggle escape challenge"`.

**Interfaces:**
- Consumes: `napAllowed`, `NAP_ALARM_MIN`, `E.napActivity(true)`, `E.startActivity(id, { plan: 'nap' })`, `E.splitSession`, `runAction('activity.toggle' | 'track.stop')`, `notify()` from notify.js.

- [ ] **Step 1: Failing test:** with a Nap activity and a recorded session `{ start, end: start + 40 min, plan: 'nap' }`, `E.splitSession(nap.id, start, start + 30 min)` leaves two sessions, the first with `plan: 'nap'` and 30 minutes, the second without `plan`. (Pins the reuse; no engine change expected.)
- [ ] **Step 2:** `'sleep.nap'`: if the Nap activity is running, remember its `lastStart` and `runPlan`, `runAction('track.stop')`; afterwards, if it was planned and ran past `settings.sleep.napMax` minutes, `E.splitSession(id, start, start + napMax * 60000)` and `save()`; if it ran past 90 minutes, toast C-nap-long with `Log it as a night` (`openSleep(nightOfTs(start), { start: clock(start), end: clock(end) })`). If not running: when `napAllowed(Date.now(), cfg)`, `E.startActivity(napActivity(true).id, { plan: 'nap' })` and toast C-nap-on (known gap: a deep session it interrupts gets no rating offer, because `offerRating` is private to flows.js; the session stays unrated and pays the unrated rate, rateable later from the logbook); otherwise `runAction('activity.toggle', { id })` (the existing break challenge and escape voice).
- [ ] **Step 3:** `tick`: a running planned nap past `NAP_ALARM_MIN` with `game.notif.napAlarm !== lastStart`: stamp, `notify('Nap', C-nap-alarm body, { tag: 'hq-sleep', planned: true, buttons: [{ label: 'Stop the nap', run: () => runAction('sleep.nap') }] })`.
- [ ] **Step 4:** `node --test` passes. Browser check: at a faked 14:00 (`Date.now` stubbed in the console for the click), Nap starts with no challenge and the island says C-nap-on; at 16:00 Nap shows the existing break challenge; a planned nap stopped at 40 minutes is split at 30.
- [ ] **Step 5:** commit "Sleep: planned naps with an alarm, others keep the break challenge".

### Task 14: HOW-TO-USE

**Files:** Modify `HOW-TO-USE.md` (section 6b after 6a Pomodoro; the logbook line at ~216; the Habits tab paragraph).

**Context lookup first:** HOW-TO-USE.md is excluded from the graph (`.graphifyignore`): grep it for `## 6a`, `logbook` and `Habits`, then read those three places.

- [ ] **Step 1:** Add "6b. Sleep": wake fixed to the start of your day, bed worked back from your sleep need plus 15 minutes; the ladder (three nights on plan within 30 minutes, then one step earlier; never later by itself; smaller steps offered after a week held); Going to bed and I'm up; manual entry; Regularity (the chance of being asleep or awake at the same minute on consecutive days, -100 to 100, from four logged nights); sleep debt over 14 logged nights, repaid by up to three nights 30 minutes earlier, never by a lie-in; planned naps 13:00 to 15:00 up to 30 minutes with a 25 minute alarm; cues and their push limits (sign-in, iPhone Home Screen install); not a medical tool. Logbook line: Sleep logs with one tap at night and one in the morning. Habits: the four groups, drag between them, Before bed is the routine the wind-down names. UK English, no em dashes.
- [ ] **Step 2:** commit "How to use: the sleep plan and habit groups".

### Task 15: Browser walkthrough

**Files:** none changed unless a check fails (then fix in the owning task's files and commit separately).

**Context lookup first:** common.md BROWSER TABS and demo data recipe.

- [ ] **Step 1:** `node --test`: every test passes; count it against the count before Task 1 (expect about 30 more).
- [ ] **Step 2:** Own server on a free port in 6750-6799, `tabs_create_mcp`, demo data, unregister the service worker, hard reload.
- [ ] **Step 3: Habits.** Four sections in order; labels' left edges equal within 1px; counts read done/total; empty section height 0; dragging shows it; a drop into Before bed persists after reload; the When switch pill inside its button within 2px.
- [ ] **Step 4: Fresh dashboard.** In a second origin of your own server (`127.0.0.1:<port>` vs `localhost:<port>`), clear its `hq.v5.state`, run onboarding with the starter box ticked: seven habits in their groups; step 3 shows C-onb and it changes when Day starts changes. Import the demo backup into it afterwards: no example habit is added to it.
- [ ] **Step 5: Plan and window.** Seed 14 nights with bedtimes around 00:30 to 01:30 and one nap; Sleep from the logbook header opens setup; usual bedtime offered; Start the plan; the window: figure, eta, 14 columns (`.nb` count equals logged nights), key, two-up; all inside the window rect; two-up columns equal within 2px; action buttons on one row within 2px; header orb and title tight to the border (house window rules).
- [ ] **Step 6: Logging.** Evening phase: logbook Going to bed; tap; window shows Asleep for with the night field behind the figure (canvas width > 0, `.sl-night` behind label and figure by z-index, figure rect fully inside the window); `data-motion="off"` leaves a still frame. I'm up after a stubbed 7.5 hours writes the night with `via: 'tap'`.
- [ ] **Step 7: Cues.** `Sleep.tick(ts)` at wind-down, bed and late: one line each, once each; Show me lands on Before bed; with a timer running the island shows only the timer until it stops.
- [ ] **Step 8: Radar and calendar.** Radar sleep spoke opens the window; the spoke fills to `hrs / needH`; calendar day Sleep button still opens manual entry for that date.
- [ ] **Step 9:** Close your tab with `tabs_close_mcp`, stop your server. Report: every rect measured with its numbers, and say plainly that phone widths cannot be checked with the Chrome tool here.
