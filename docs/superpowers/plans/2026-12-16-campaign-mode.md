# Campaign mode v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A campaign becomes a signed contract: rules picked from a list or a preset (Normal, Hard, War, Custom), locked until the end, judged every day, with slips, force majeure, a 7-day easing delay, a Campaign window, orb lines and a record.

**Architecture:** Pure rule logic in a new DOM-free module `app/js/campcalc.js` (like `pomocalc.js` / `fincalc.js`), Node-tested. Thin wrappers that read `S()` in the CAMPAIGN section of `engine.js`. Views in a new `app/js/campaign-view.js` (start flow, Campaign window, ease and force majeure windows, record), all built on the house `openModal`. The strip (`main.js renderStrip`), Settings card, break challenge, island and notification rows are edited in place.

**Tech Stack:** Plain ES modules, no build step, no new dependencies, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-campaign-mode-design.md`. Mockup (look): `.superpowers/brainstorm/batch7/campaign-v1.html`. Research: vault `Projects/Personal Dashboard/campaign-mode-research.md`.

**Open questions (spec section 8): every answer is the spec's recommended one, approved by him ("You absolutely cooked with campaign mode. Go ahead with it."):** 1. a full slip forces the day to L and costs reputation, as 5.4. 2. Easing and ending early take 7 days; free exit once past the line. 3. Hard and War are red; Normal (and Custom) keep his theme with a red strip. 4. The strip shows Held and Slips instead of Record W-L. 5. Rest days in a campaign: declared before a third of the window has gone, never for past dates. 6. Force majeure 2 / 1 / 1, yesterday allowed.

**Spec decisions this plan makes (the code or the mockup forced them; listed again in the task 74 report):**
- `start`, `long` and `food` read non-manual Deep sessions directly (`s.manual` already exists); `ttfbFor` counts manual entries, so it is not used.
- `breaks` and `food` ignore planned breaks (`s.plan` set: Pomodoro breaks, and planned naps once the sleep build lands). Otherwise a Pomodoro user breaks the 45 to 90 minute cap on planned breaks alone. The overrun part of a Pomodoro break is already split off unplanned and counts.
- Rest cap per preset: Normal 2, Hard 1, War 1, Custom 1 (in force: `min(snapshot restPerWeek, cap)`).
- Softest number for a rule that is off in Normal is its Hard value (`long` 50, `exec` 70, `habits` 90, `social` 30).
- Custom preset: slips 15% of length, force majeure 1, own theme (the mockup shows 5 slips at 30 days and no red).
- Starting tomorrow does not move `game.start` past today, so today still settles (the old code would leave today unscored for ever).
- A forced loss also costs the level XP of a loss, because `levelDay` reads `game.days[d].v`. Day XP and the Shadow are untouched, as the spec says.
- Rules stay immutable after signing; every later change (harder at once, easier after 7 days, ending early) is an entry in `eased`. The ease window offers both directions.
- Day one signed today: a deadline that had already passed at signing is not judged that day, and `food` counts only breaks after signing.
- Force majeure: today at any time; yesterday only until today's start deadline. It does not set `days[date].rest`, so it never uses the weekly rest cap.
- Settled campaign days are already frozen in `game.days`; editing an old session cannot change a settled campaign day, so no extra block on Track. Rest and force majeure are the only paths that re-settle, and both are guarded.
- Campaign lines are the assistant's, not the rival's: with the voice set to Silent they still speak, in the Direct register.
- Spoken lines use words up to twenty ("Five rules today"), digits above and in labels and figures ("Day 12 of 30").
- The register beats the mockup: the window title is the orb's line (`.wt`), the mockup's small "New campaign · 2 of 4" line is a quiet status line in the body, and the strip keeps its settled look (no accent outline).
- `exec` requires the critical objective only in the War preset. The `lock` setting rule does not count toward the three-rule minimum.
- The strip drops its "N days left" text (Day N of len says it; the bar stays). Home's campaign button opens the Campaign window instead of concluding at once.
- Timed orb cues (ten minutes left, evening risk, half slip, out of slips) are pushed into the island from `housekeeping()` through a new `Island.speak()`.

## Global Constraints

- Worktree `D:\Claude Projects\Personal Dashboard (product)`, branch `product`. Never touch `main`. Never push, deploy or open a PR. Commit only your own files: `git add <paths>`, never `-A` or `.`; if `index.lock` exists, wait and retry.
- Read first: `.superpowers/sdd/2026-12-16-batch8/common.md` (rules, context lookup, BROWSER TABS), vault `agent-briefing.md`, `home-edit-register.md` (never undo a line), `Global/kamalesh-working-preferences.md`, `codebase-map.md`. Load the skill `alien-pixels` for any UI task.
- Context lookup is mandatory: graph first (`graphify query/explain/affected` from the worktree, add `--budget 4000` when a result says TRUNCATED), then the vault, then grep. The graph lags the newest commits (tasks 70 to 78 land before this build): confirm every location with grep before editing. Anchor edits by function name, never by line number.
- Copy: no em dashes anywhere (code comments and commit messages too), UK English, no emoji, never the product name, spoken full sentences, no explanatory captions. Every user-facing line is in the Copy sheet below or in the task; use it verbatim. Times go through `fmtMinOfDay(min, S().settings.clock24 !== false)`, dates through `fmtDate`.
- Look: black neon windows, colour only in data, numbers `var(--font-mono)` tabular, labels sans, tinted buttons (never solid), glows hug their edge (shared `--glow-*` tokens), transitions not keyframes for anything interruptible, `:root[data-motion="off"]` stops every animation, press `scale(.97)`, hover behind `@media (hover:hover)`.
- House rules: store facts, derive the rest; never keep a reference to `S()` or an item across an await, a dialog, a timer or a callback (find by id at write time); anything new in the document gets a merge rule and a test; `save()` for user actions, `saveQuiet()` for housekeeping; call `E.invalidate()` after changing facts.
- Clock in tests: there is no clock mock in this repo. Every time-gated engine function in this plan takes a last parameter `now = Date.now()` (a timestamp; the minute of the day is `minOfDay(now, date)`), like `lockLeftMs` already does, and the tests pass it. Test helpers sign for tomorrow and then rewrite `c.start` and `c.pledge.at`, as the seeding snippet does, so no test depends on the hour it runs at.
- Tests: `node --test` must pass after every task. Expected counts are written as "previous count + N": read the count before you start.
- Browser checks (tasks 7 to 12): BROWSER TABS rule from common.md: your first browser call is `tabs_create_mcp`, use only the tab id it returns, never the ids 460762744, 460762747, 460762748, 460762749, never `navigate` without a tabId, close the tab with `tabs_close_mcp` at the end. Server: `PORT=<free port 6750-6799> node tools/dev-server.mjs`, stopped when you finish. Never use ports 6731 or 6720. Demo data: on your page run `const j = await fetch('/t60-tmp.json').then(r => r.json()); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); localStorage.setItem('hq.v5.state', JSON.stringify(j.state || j)); location.reload()`. The page is drawn at CSS zoom 0.9 on a computer: divide `getBoundingClientRect` values by `fx.zoom()` before comparing with CSS pixels. The Chrome tool cannot test phone widths here: say so in your report.
- Seeding a running campaign (tasks 7 to 12), after the demo data is loaded, in the page console:

```js
const U = await import(new URL('js/util.js', location.href).href), St = await import(new URL('js/store.js', location.href).href), E = await import(new URL('js/engine.js', location.href).href);
const t = U.today(), T = Math.round(St.S().settings.targets.hours * 60);
const err = E.startCampaign({ preset: 'hard', len: 30, start: U.addDays(t, 1), name: 'Hard campaign',
  rules: { start: 30, food: true, mission: 30, floor: T, long: 50, breaks: 60, folds: 1, debrief: true, exec: 70, habits: 90, lock: 300 },
  pledge: { text: 'I will lock in, even when I am tired or hungry.', ifThen: 'stand up, drink water, and begin with five minutes.' } });
const g = St.S().game, c = g.campaign; c.start = U.addDays(t, -11); c.pledge.at -= 12 * 86400000; g.start = c.start;
Object.keys(g.days).forEach(d => { if (d >= c.start) delete g.days[d]; });
E.invalidate(); E.settlePending(); St.save(); console.log(err || 'seeded'); location.reload();
```

## Review Focus

1. **Pomodoro breaks against the `breaks` cap:** a Pomodoro day with eight planned 5 to 10 minute breaks must hold `breaks` and `food`; only unplanned escape time counts (Task 2 test `breaks ignores planned sessions`, Task 4 test through real sessions).
2. **A legacy campaign already running** (`{on, name, start, len, no}`, no `rules`, his real data): the strip, Settings, Home and conclude keep their old behaviour, nothing throws (Task 4 test `legacy campaign settles as before`, Task 7 browser check).
3. **Starting tomorrow:** today's verdict still settles and the scoreboard keeps today (Task 4 test `signing for tomorrow keeps today scored`).
4. **Voice set to Silent:** campaign lines still speak, in the Direct register (Task 6 test `campaign lines speak when the rival is silent`).
5. **A window that runs past midnight and days the app was never opened:** deadlines sit on the working day (`minOfDay(ts, date)`), and a gap of unopened days settles once each with the right slip cost, idempotently (Task 4 tests `past-midnight window deadlines` and `settling twice changes nothing`).

---

## Copy sheet (verbatim)

Rule labels, `campcalc.RULES` (pick = start flow and ease window; daily = Campaign window, Settings summary, record; `{clock}` = `fmtMinOfDay(w0 + n)`):

| id | pick | daily |
|---|---|---|
| start | Start your first block within | Start your first block by {clock} |
| food | No break before your first block | No break before your first block |
| mission | Declare your mission within | Declare your mission by {clock} |
| floor | Focus at least | Focus at least {h} (e.g. `6h`, `4h 30`) |
| long | One block of at least | One block of at least {n} min |
| breaks | Breaks at most | Breaks at most {n} min |
| folds | Fold the break challenge at most | n=0 `Never fold the break challenge`, 1 `Fold at most once`, 2 `Fold at most twice`, else `Fold at most {n} times` |
| debrief | Save the evening debrief | Save the evening debrief |
| exec | Deliver your mission to at least | Deliver at least {n}% of your mission (War adds `, the critical objective included`) |
| habits | Habits done, at least | Do at least {n}% of your habits |
| social | Social media at most, by your own count | Social media at most {n} min, by your own count |
| lock | Leaving a timer takes | Leaving a timer takes {n/60} min |
| bed (Task 11) | In bed by your sleep plan | In bed by {clock(goal + 30)} last night |

Stepper values `fmtVal(id, n)`: minutes `30 min`; floor `6h 00` / `4h 30`; folds `1 a day`; percent `70%`; lock `3 min`. Pill on a core rule: `CORE`. Pill when minus is pressed at the bound: `Too soft`. Row states: `Held`, `Open`, `At risk`, `Broken`. Locked settings pill: `Locked by your campaign`.

Preset status line: `{Label}: {n} rules, {slips} slips, {len} days. {Theme}` with Theme `Your own theme stays.` (Normal) or `The theme turns red.` (Hard, War). Custom: `Custom: your own picks, at least three rules and never softer than Normal.` Invalid: `Keep at least three rules, and one of them must be Focus at least or Deliver your mission.` Step status: `New campaign · {k} of 4`.

Start flow titles (the orb asks): 1 `How hard should this be?` 2 `These are your rules. Take out the ones you will not keep, and raise the ones you will.` 3 `How long, and when do you begin?` 4 `Write it down. This is the line I will read back to you when it gets hard.` Summary: big `{slips}` + `slips`; rows `Rules`, `Length` (`30 days`), `Force majeure`, `Starts`, `Ends`; line `Easing a rule or ending early takes seven days to come into effect.` Buttons `Back`, `Next`. Step 3 labels `Length`, `Starts` (`Today` / `Tomorrow`), `Ends {Wed 14 Jan}`, `Name` (default `{Label} campaign`). Step 4 labels `Your pledge` (default `I will lock in, even when I am tired or hungry.`), `When I feel hungry or tired at the start, I will` (default `stand up, drink water, and begin with five minutes.`), chips `stand up, drink water, and begin with five minutes.` / `eat after the first block, not before.` / `open the task and write one line.`; status `{Label}. {n} rules, {slips} slips, {len} days. Locked until {14 January}.`; empty fields: `Write your pledge and your if-then line first.`; button `Hold to sign`; signed: `Signed. Day one starts tomorrow at {clock(w0)}.` or `Signed. Day one is today, and your rules count from now.`

Campaign window: title `Day {d} of {len}. {Held} of {total} rules held so far.` or `Day {d} of {len}. All {total} rules held.`; line, first that applies: past the line `You are past the line. This ends as a defeat, so finish it honestly.`; live cost 1 `Today already costs a slip. Hold the rest anyway, because the record shows everything.`; live cost 0.5 `{Daily label of the broken rule} broke, so today costs half a slip. The day is not lost.`; an open core rule `Your focus floor is still open.` / `Your mission is still open.`; another open rule `{Daily label} is still open.`; else `That is the day done right.` Figure `{left}` + `of {allowed} slips left`; delta `-0.5` / `-1` (red) or `Held` (green) or `Rest` / `Excused` (grey), each followed by grey `yesterday`. Axis: start date, `Today`, end date. Pending changes: `{Daily label} eases to {value} on {Wed 23 Dec}.` / `The campaign stands down on {Wed 23 Dec}.` Buttons `Declare force majeure`, `Ask to ease a rule`, `Conclude campaign` (when allowed).

Ease window: title `Which rule do you want to change?`; line `Harder takes effect now. Easier takes effect on {date}.` or, when immediate, `Every change takes effect now.`; extra row `End the campaign early`; submit `Ask`. Toasts: harder only `Done` / `Your rules are harder from now on.`; easier `Asked` / `That takes effect on {date}. Until then, the rules stand.`; stand down `Asked` / `The campaign stands down on {date}. Until then, every rule still counts.`

Force majeure window: title `Force majeure is for real emergencies. What happened?`; line `You have {one} left in this campaign.`; switch `Today` / `Yesterday`; field label `What happened`; submit `Excuse the day`; empty `Write what happened first.`; none left: button disabled, `title="No force majeure left"`.

Rest guard toasts: `A campaign day that has ended cannot change.` / `In a campaign, rest days are declared before {clock}. Today counts.` / existing cap toast with the campaign cap.

Conclude confirm: title `Conclude {name}?`, body `{held} of {len} days held, {used} of {allowed} slips used. It goes to Review and your own theme returns.`, ok `Conclude`. Record: title = `campaign-end` line; status `Campaign {n} · {Victory|Defeat|Stood down}`; figure `{held}` + `of {len} days held`; tiles `Locked in`, `Longest run` (`{n} days`), `Slips` (`{used} of {allowed}`), `Rest`, `Force majeure`; lists `{Wed 23 Dec}: {reason}` and `{Daily label} eased on day {n}.`; pledge with `Signed {16 December}`.

Break challenge in a campaign: footer status `Folds today {n} of {limit}`; buttons `Take the break` and `Start five minutes`.

Voice lines (new kinds; cold = Direct, harsh = Ruthless). Vars are filled by the engine.

| kind | Direct | Ruthless |
|---|---|---|
| campaign-open | Day {day} of {len}. {N} rules today, and the first one is {first}. Shall we start now? | Day {day} of {len}. You signed {n} rules. The first is {first}. Stop reading and start. |
| campaign-risk | Ten minutes left to start your first block. Food can wait until after it. | Ten minutes. Then the first rule breaks, and you will know exactly why. |
| campaign-mrisk | Ten minutes left to declare your mission. One line is enough. | Ten minutes to say what today is for. If you cannot name it, you will not do it. |
| campaign-escape | You asked for a break before your first block. You wrote that when you feel hungry or tired you would {ifthen} Begin now. | You wrote this yourself: when you feel hungry or tired you would {ifthen} So do it. |
| campaign-fold | You took the break anyway. That is {fold} today, and your limit is {limit}. | You folded. {Fold} today against a limit of {limit}. The record has it. |
| campaign-half | {broke}, so today costs half a slip. The day is not lost. Your focus floor is still open, and that is the rule that matters most. | {broke}. Half a slip, gone. Do not throw the other half after it. |
| campaign-evening | You have {tleft} left in the window and {need} still to log. It is possible. Start now. | {Tleft} left and {need} to go. Possible, if you stop negotiating. Start. |
| campaign-held | Yesterday held. All {n} rules{streak}. | Yesterday held{streak}. Do not get comfortable. |
| campaign-broken | Yesterday broke {rule}. That is {cost}, and you have {left} of {allowed} left. Same rules today. You wrote: {pledge} | Yesterday broke {rule}. {Cost} gone, {left} of {allowed} left. You wrote: {pledge} Prove it. |
| campaign-late | {Days} days left. You have used {used}. You can still win this. | {Days} days left and {used} used. Finish it properly. |
| campaign-out | You are out of slips. This will end as a defeat, but finish it and the record will show the truth. | Out of slips. It ends as a defeat. Finish anyway, or prove {rival} right. |
| campaign-fm | Noted. Rest, and come back tomorrow. | Noted. Use it for what it is for. |
| campaign-end | Campaign over. {held} days held out of {len}. {verdict} | It is over. {held} of {len} days held. {verdict} |

Var rules: `{N}`/`{Fold}`/`{Tleft}`/`{Cost}`/`{Days}` are the capitalised forms of `{n}`/`{fold}`/`{tleft}`/`{cost}`/`{days}`. `{left}` and `{allowed}` count slips and are spoken by `spokenNum(x)`: `none` for 0, `a half` for 0.5, `three`, `two and a half`. `{first}`: `a block started by {clock}` (start rule), else `your mission declared by {clock}`, else `{h} of focus` (spoken hours). `{fold}`: `one fold` / `two folds` (words). `{limit}`: words, 0 = `zero`. `{broke}` per rule: start `The start window has closed`, mission `The mission deadline has passed`, food `You took a break before your first block`, breaks `Your breaks went over the limit`, folds `You folded past your limit`, social `Social media went over the limit`, long `No block reached the length you set`, debrief `The debrief was not saved`, habits `Your habits fell short`, bed `You went to bed after the plan`. `{tleft}`/`{need}` in campaign-evening: spoken durations (`1 hour 40 minutes`, `2 hours 10`, `45 minutes`). `{streak}`: `, {eleven} days in a row` when the held run is at least 2, else empty. `{rule}`: one broken rule `the focus floor` (floor), `your mission` (exec), else its daily label lowercased at the first letter; two or more: `{two} rules`. `{cost}`: `a slip` / `half a slip`. `{used}`: `no slips`, `half a slip`, `one slip`, `one slip and a half`, `two slips`, `two slips and a half`, ... `{verdict}`: Victory `That is a victory.`, Defeat `That is a defeat, and the record shows the truth.`, Stood down `You stood down on day {n}.`. `{ifthen}` always ends with a full stop (the engine adds one).

`VOICE_KINDS` rows (Settings > Notifications): `['campaign-open', 'A campaign day opens', 'Said when you open the app on a campaign day.']`, `['campaign-risk', 'Ten minutes to the start rule', 'Said ten minutes before your first block is due.']`, `['campaign-mrisk', 'Ten minutes to the mission rule', 'Said ten minutes before your mission is due.']`, `['campaign-escape', 'A break before the first block', 'Shown in the break challenge during a campaign. {ifthen} is your own line.']`, `['campaign-fold', 'A fold in a campaign', 'Said when you take the break anyway.']`, `['campaign-half', 'Half a slip', 'Said when one small rule breaks.']`, `['campaign-evening', 'Focus floor at risk', 'Said 90 minutes before your window closes with focus still to log.']`, `['campaign-held', 'Yesterday held', 'Said the morning after a clean day.']`, `['campaign-broken', 'Yesterday broke a rule', 'Said the morning after a slip.']`, `['campaign-late', 'The last three days', 'Said on each of the last three days.']`, `['campaign-out', 'Out of slips', 'Said once, when the slips run out.']`, `['campaign-fm', 'Force majeure', 'Said when you excuse a day.']`, `['campaign-end', 'Campaign over', 'The first line of the record.']`.

---

## File map

- Create `app/js/campcalc.js`: rule table, presets, bounds, validation, judgement, slips, eases, standing, day kinds, words and labels. Pure, imports only `util.js`.
- Create `app/js/campaign-view.js`: start flow, Campaign window, ease window, force majeure window, record window, their actions. Imported once from `main.js`.
- Modify `app/js/engine.js` (CAMPAIGN section, `settleDay`, `lockMs`, `needsEscapeChallenge`, `voice`, VOICE, VOICE_KINDS), `app/js/store.js` (`defaultState` game), `app/js/merge.js` (`mergeStates` game, new `mergeCampaign`), `app/js/flows.js` (break challenge, `escape.fold`, `toggleRest`), `app/js/pomo.js` (`overran`), `app/js/assistant.js` (`buildMessages`, `gather`), `app/js/island.js` (new `speak` export), `app/js/main.js` (`renderStrip`, `housekeeping`, actions), `app/js/notify.js` (`buildPlan`, `fingerprint`), `app/js/theme.js` (`applyTheme`), `app/js/views/settings.js` (`gameHtml`, `dayHtml`, focus card, actions), `app/js/views/home.js` (`home.campaign`), `app/js/views/review.js` (campaign history list), `app/css/views.css` (new `/* Campaign */` block), `app/css/app.css` (`.strip.red`).
- Tests: create `tests/campcalc.test.mjs`, `tests/campaign.test.mjs` (engine + merge, uses `_setStateForTests` like `tests/engine.test.mjs`).

## State (all additive)

```
game.campaign = { on, no, name, start, len,                       // as today
  preset: 'normal'|'hard'|'war'|'custom', rules: { id: number|true },   // immutable after signing
  slips: <allowed>, fm: <allowed>, restCap: <n>, red: bool,
  fmUsed: { date: reason }, pledge: { text, ifThen, at }, snap: { hours, tasks, winStart, winEnd, restPerWeek, lockSecs, breakCheck, shadow, mission },
  eased: [{ id: <rule id>|'end', to: number|true|false, at: <ts>, eff: 'YYYY-MM-DD' }] }
game.days[date].cr = { b: [rule ids], c: 0|0.5|1, fm?: 1 }          // frozen at settlement
game.foldDay = { date: n }
game.campaigns[] entries gain: len, preset, rules, slips {allowed, used}, held, half, broken, rest, fm, byRule {id: {held, n}}, pledge, outcome, eased, fmUsed, day; `verdict` kept ('Victory'|'Defeat')
```
`isV2 = c.on && !!c.rules`. A campaign without `rules` is legacy and keeps every old behaviour.

---

### Task 1: campcalc rule table, presets, bounds, validation, words

**Files:**
- Create: `app/js/campcalc.js`
- Test: `tests/campcalc.test.mjs`

**Interfaces:**
- Produces:
  - `RULES: Array<{ id, pick, unit: 'min'|'hm'|'n'|'%'|'s'|null, vals: [normal, hard, war] (null = off), dir: 1|-1 (1 = higher is harder), core?: true, needs?: 'mission'|'habits'|'sleep', step, min, max, daily?: false }>` in this order: start, food, mission, floor, long, breaks, folds, debrief, exec, habits, social, lock. `floor.vals` are shares `[0.75, 1, 1.25]`; `lock.daily = false`.
  - `PRESETS = { normal: { label: 'Normal', pct: .2, fm: 2, len: 30, red: false, restCap: 2 }, hard: { label: 'Hard', pct: .12, fm: 1, len: 30, red: true, restCap: 1 }, war: { label: 'War', pct: .07, fm: 1, len: 60, red: true, restCap: 1 }, custom: { label: 'Custom', pct: .15, fm: 1, len: 30, red: false, restCap: 1 } }`
  - `floorMin(hours: number, share: number) -> minutes` (round to 15, at least 60)
  - `slipsFor(len: number, preset: string) -> number` (`max(2, round(len * pct))`)
  - `offered(ctx) -> rule[]` where `ctx = { hours, mission: bool, habits: bool, sleep: bool }` (hides rules whose `needs` is false)
  - `softest(id, ctx) -> number|true` (Normal value, else Hard value; floor via `floorMin(ctx.hours, .75)`)
  - `presetRules(preset, ctx) -> { id: value }` (Hard: every offered rule but social; War: all; Normal: non-null Normal column; Custom starts as Hard)
  - `validate(rules, ctx) -> ''|copy` (at least 3 daily rules, one of floor/exec, no value softer than `softest`, numbers inside min/max)
  - `numWord(n) -> 'no'|'one'...'twenty'|digits`, `cap(s)`, `spokenMins(min) -> '1 hour 40 minutes'|'2 hours 10'|'2 hours'|'45 minutes'`, `spokenSlips(x)` (Copy sheet `{used}`), `spokenNum(x)` (Copy sheet `{left}`), `fmtVal(id, n)`, `dailyLabel(id, n, { w0, h24, crit, goal })`

- [ ] **Step 0: Look up**

Run from the worktree: `graphify explain "pomocalc.js" --budget 4000`, `graphify query "fmtMinOfDay and fmtDate in util.js"`. Read `app/js/pomocalc.js` header and one test in `tests/pomo.test.mjs` for the house pattern. The graph lags: confirm with grep.

- [ ] **Step 1: Write the failing tests** in `tests/campcalc.test.mjs`:

```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../app/js/campcalc.js';
const ctx = { hours: 6, mission: true, habits: true, sleep: false };
test('slips follow the spec table', () => {
  assert.deepEqual(['normal', 'hard', 'war'].map(p => C.slipsFor(30, p)), [6, 4, 2]);
  assert.deepEqual(['normal', 'hard', 'war'].map(p => C.slipsFor(60, p)), [12, 7, 4]);
  assert.equal(C.slipsFor(7, 'war'), 2); assert.equal(C.slipsFor(30, 'custom'), 5);
});
test('the floor is a share of the target, in quarter hours, at least an hour', () => {
  assert.equal(C.floorMin(6, .75), 270); assert.equal(C.floorMin(3, .75), 135); assert.equal(C.floorMin(1, .75), 60);
});
test('presets pick the spec rules', () => {
  assert.deepEqual(Object.keys(C.presetRules('normal', ctx)).sort(), ['breaks', 'debrief', 'floor', 'folds', 'lock', 'mission', 'start']);
  assert.equal(Object.keys(C.presetRules('hard', ctx)).length, 11);
  assert.ok(!('social' in C.presetRules('hard', ctx)));
  assert.equal(Object.keys(C.presetRules('war', ctx)).length, 12);
  assert.equal(C.presetRules('hard', ctx).floor, 360);
});
test('rules a user cannot meet are not offered', () => {
  const r = C.presetRules('war', { ...ctx, mission: false, habits: false });
  assert.ok(!('mission' in r) && !('exec' in r) && !('habits' in r));
});
test('validation refuses a campaign about nothing, too few rules, and soft numbers', () => {
  assert.equal(C.validate(C.presetRules('hard', ctx), ctx), '');
  assert.match(C.validate({ start: 30, debrief: true, breaks: 60 }, ctx), /at least three rules/);
  assert.match(C.validate({ floor: 360, debrief: true, lock: 300 }, ctx), /at least three rules/);   // lock does not count
  assert.notEqual(C.validate({ floor: 200, debrief: true, start: 30 }, ctx), '');                    // softer than 270
  assert.notEqual(C.validate({ floor: 360, debrief: true, long: 40 }, ctx), '');                     // softer than Hard's 50
  assert.notEqual(C.validate({ floor: 360, debrief: true, start: 90 }, ctx), '');                    // later than 60 is softer
});
test('spoken numbers and durations', () => {
  assert.equal(C.numWord(5), 'five'); assert.equal(C.numWord(0), 'no'); assert.equal(C.numWord(27), '27');
  assert.equal(C.spokenMins(100), '1 hour 40 minutes'); assert.equal(C.spokenMins(130), '2 hours 10'); assert.equal(C.spokenMins(45), '45 minutes');
  assert.equal(C.spokenNum(2.5), 'two and a half'); assert.equal(C.spokenNum(0), 'none'); assert.equal(C.spokenNum(0.5), 'a half');
  assert.equal(C.spokenSlips(1.5), 'one slip and a half'); assert.equal(C.spokenSlips(0.5), 'half a slip'); assert.equal(C.spokenSlips(0), 'no slips');
  assert.equal(C.fmtVal('floor', 270), '4h 30'); assert.equal(C.fmtVal('lock', 300), '5 min'); assert.equal(C.fmtVal('folds', 1), '1 a day');
  assert.equal(C.dailyLabel('start', 30, { w0: 540, h24: true }), 'Start your first block by 09:30');
  assert.equal(C.dailyLabel('folds', 0, {}), 'Never fold the break challenge');
});
```

- [ ] **Step 2: Run** `node --test tests/campcalc.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `app/js/campcalc.js`** with the table values from the spec 5.3 and the Copy sheet. Steps and limits: start/mission step 5, min 5, max 180; floor step 15, max 960; long step 5, max 180; breaks step 5, min 0, max 240; folds step 1, min 0, max 5; exec/habits step 5, max 100; social step 5, min 0, max 240; lock step 60, max 3600. "Softer" means `dir * (value - softest) < 0`.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 6.
- [ ] **Step 5: Commit** `git add app/js/campcalc.js tests/campcalc.test.mjs && git commit -m "Campaign: pure rule table, presets, bounds and validation (campcalc)"` (end with your attribution lines).

### Task 2: campcalc judgement, slips, eases, standing, day kinds

**Files:**
- Modify: `app/js/campcalc.js`
- Test: `tests/campcalc.test.mjs`

**Interfaces:**
- Consumes: Task 1 `RULES`, `softest`, `dailyLabel`.
- Produces:
  - `facts` shape (built by the engine in Task 4): `{ now: minute of day (Infinity when final), w0, wEnd, final: bool, signedMin: number|null (day one only), firstDeep: min|null, firstDeep15: min|null, firstEscape: min|null, missionAt: min|null, focusMin, longestMin, escapeMin, folds, debrief: bool, exec: number|null, critDone: bool|null, crit: bool, habitsPct: number|null, social: number }`. Deep values come from non-manual Deep sessions; escape values ignore sessions with `plan` set and manual ones.
  - `ruleState(id, n, f) -> { state: 'held'|'open'|'risk'|'broken', now: number|null, goal: number|null, skip?: true }`
  - `judgeDay(rules, f) -> { b: string[] }` (final judgement over daily rules, `lock` excluded)
  - `slipCost(b) -> 0|0.5|1` (0 none; 0.5 exactly one and not floor/exec; else 1)
  - `rulesOn(c, date) -> { id: value }` (c.rules with `eased` entries whose `eff <= date` applied in `at` order; `to === false` removes; id `'end'` ignored)
  - `endEff(c) -> date|null`
  - `easeEffective({ today, now, signedAt, end, past }) -> date` (today when within 24 h of signing, past the line, or fewer than 7 days to `end`; else today + 7)
  - `standing(rows, allowed) -> { held, half, broken, rest, fm, used, left, past, run, best }` with `past = used > allowed` (using exactly the allowance still wins) where `rows` = `[{ date, v, cr }]` of settled campaign days in order; `run` = current held run ending at the last row, `best` = longest
  - `dayKinds(c, days, today) -> [{ date, k: 'h'|'hs'|'s'|'r'|'t'|'f' }]` one per campaign day (`r` covers rest and force majeure)

Judgement rules (spec 5.3 and 5.4; deadlines are `w0 + n`):
- Deadline rules (start, mission): held when the fact is at or before the deadline; broken once `now > deadline` without it; risk from `deadline - max(10, .15 * n)`; open before. Day one: when `signedMin > deadline`, `{ state: 'held', skip: true }`.
- food: broken when `firstEscape != null` and (`firstDeep15 == null` or `firstEscape < firstDeep15`); held when `firstDeep15 != null`, or when final; else open. On day one `firstEscape` only counts after `signedMin` (the engine filters).
- floor, long, exec, habits, debrief: held when met (`focusMin >= n`, `longestMin >= n`, `exec >= n` and, when `crit`, `critDone`, `habitsPct == null || habitsPct >= n`, `debrief`); else broken when final; risk from `w0 + .85 * (wEnd - w0)`; else open.
- breaks, folds, social: broken when over (`escapeMin > n`, `folds > n`, `social > n`); risk when `escapeMin >= .85 * n` / `n > 0 && folds === n`; else held.

- [ ] **Step 0: Look up** `graphify explain "settleDay()" --budget 4000`, `graphify explain "comboWalk()"` (how `plan` breaks are treated). Confirm with grep.
- [ ] **Step 1: Write the failing tests** (append):

```js
const base = { now: 600, w0: 540, wEnd: 1380, final: false, signedMin: null, firstDeep: null, firstDeep15: null, firstEscape: null, missionAt: null, focusMin: 0, longestMin: 0, escapeMin: 0, folds: 0, debrief: false, exec: null, critDone: null, crit: false, habitsPct: null, social: 0 };
test('start: held, at risk, broken', () => {
  assert.equal(C.ruleState('start', 30, { ...base, firstDeep: 560 }).state, 'held');
  assert.equal(C.ruleState('start', 30, { ...base, now: 562 }).state, 'risk');
  assert.equal(C.ruleState('start', 30, { ...base, now: 571 }).state, 'broken');
  assert.deepEqual(C.ruleState('start', 30, { ...base, now: 700, signedMin: 650 }), { state: 'held', now: null, goal: 570, skip: true });
});
test('food breaks on a break before the first 15 minute block, not after', () => {
  assert.equal(C.ruleState('food', true, { ...base, firstEscape: 550 }).state, 'broken');
  assert.equal(C.ruleState('food', true, { ...base, firstEscape: 620, firstDeep15: 560 }).state, 'held');
  assert.equal(C.ruleState('food', true, { ...base, final: true, now: Infinity }).state, 'held');
});
test('breaks ignores planned sessions (the engine leaves them out) and breaks once over', () => {
  assert.equal(C.ruleState('breaks', 60, { ...base, escapeMin: 52 }).state, 'risk');
  assert.equal(C.ruleState('breaks', 60, { ...base, escapeMin: 61 }).state, 'broken');
});
test('a volume rule is open, then at risk late, then broken only when final', () => {
  assert.equal(C.ruleState('floor', 360, { ...base, focusMin: 100 }).state, 'open');
  assert.equal(C.ruleState('floor', 360, { ...base, now: 1300, focusMin: 100 }).state, 'risk');
  assert.equal(C.ruleState('floor', 360, { ...base, final: true, now: Infinity, focusMin: 100 }).state, 'broken');
  assert.equal(C.ruleState('exec', 80, { ...base, exec: 90, crit: true, critDone: false }).state, 'open');
});
test('slip cost: none, half for one small rule, full otherwise', () => {
  assert.equal(C.slipCost([]), 0); assert.equal(C.slipCost(['start']), 0.5);
  assert.equal(C.slipCost(['floor']), 1); assert.equal(C.slipCost(['start', 'mission']), 1);
});
test('eases apply from their date, harder entries at once, removal drops the rule', () => {
  const c = { rules: { floor: 360, breaks: 60, start: 30 }, eased: [{ id: 'breaks', to: 90, at: 2, eff: '2026-12-30' }, { id: 'floor', to: 420, at: 1, eff: '2026-12-20' }, { id: 'start', to: false, at: 3, eff: '2026-12-31' }] };
  assert.deepEqual(C.rulesOn(c, '2026-12-25'), { floor: 420, breaks: 60, start: 30 });
  assert.deepEqual(C.rulesOn(c, '2026-12-31'), { floor: 420, breaks: 90 });
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 10 * 864e5, signedAt: 0, end: '2027-01-30', past: false }), '2026-12-27');
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 3600e3, signedAt: 0, end: '2027-01-30', past: false }), '2026-12-20');
  assert.equal(C.easeEffective({ today: '2026-12-20', now: 10 * 864e5, signedAt: 0, end: '2026-12-24', past: false }), '2026-12-20');
});
test('standing counts slips, rest and force majeure, runs, and the line', () => {
  const rows = [{ v: 'W', cr: { b: [], c: 0 } }, { v: 'L', cr: { b: ['floor'], c: 1 } }, { v: 'W', cr: { b: ['start'], c: 0.5 } }, { v: 'R', cr: { b: [], c: 0, fm: 1 } }, { v: 'R', cr: { b: [], c: 0 } }, { v: 'W', cr: { b: [], c: 0 } }, { v: 'W', cr: { b: [], c: 0 } }];
  const s = C.standing(rows, 2);
  assert.deepEqual([s.held, s.half, s.broken, s.rest, s.fm, s.used, s.left, s.past, s.run, s.best], [3, 1, 1, 1, 1, 1.5, 0.5, false, 2, 2]);
  assert.equal(C.standing([...rows, { v: 'L', cr: { b: ['start'], c: 0.5 } }], 2).past, false);   // used === allowed
  assert.equal(C.standing([...rows, { v: 'L', cr: { b: ['exec'], c: 1 } }], 2).past, true);
});
test('every other rule has its check', () => {
  assert.equal(C.ruleState('mission', 30, { ...base, missionAt: 500 }).state, 'held');          // declared the night before
  assert.equal(C.ruleState('mission', 30, { ...base, now: 575 }).state, 'broken');
  assert.equal(C.ruleState('long', 50, { ...base, longestMin: 52 }).state, 'held');
  assert.equal(C.ruleState('long', 50, { ...base, final: true, now: Infinity, longestMin: 38 }).state, 'broken');
  assert.equal(C.ruleState('folds', 1, { ...base, folds: 1 }).state, 'risk');
  assert.equal(C.ruleState('folds', 0, { ...base, folds: 0 }).state, 'held');
  assert.equal(C.ruleState('folds', 1, { ...base, folds: 2 }).state, 'broken');
  assert.equal(C.ruleState('debrief', true, { ...base, final: true, now: Infinity }).state, 'broken');
  assert.equal(C.ruleState('habits', 90, { ...base, final: true, now: Infinity, habitsPct: null }).state, 'held');   // none due
  assert.equal(C.ruleState('habits', 90, { ...base, final: true, now: Infinity, habitsPct: 80 }).state, 'broken');
  assert.equal(C.ruleState('social', 30, { ...base, social: 31 }).state, 'broken');
});
```

(Rest and force majeure neither break nor extend a held run.)

- [ ] **Step 2: Run** `node --test tests/campcalc.test.mjs`. Expected: FAIL, functions missing.
- [ ] **Step 3: Implement** the functions with the signatures above. `dayKinds`: `t` for today, `f` after today, else from `days[d]`: `R` with or without `cr.fm` is `r`, `cr.c` 1 `s`, 0.5 `hs`, 0 `h`; a day with no verdict yet before today is `f`.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 8.
- [ ] **Step 5: Commit** `git add app/js/campcalc.js tests/campcalc.test.mjs && git commit -m "Campaign: rule judgement, slip cost, eases and standing (campcalc)"`.

### Task 3: State defaults and merge

**Files:**
- Modify: `app/js/store.js` (`defaultState`, game), `app/js/merge.js` (`mergeStates` game block, new `mergeCampaign`)
- Test: `tests/campaign.test.mjs` (create)

**Interfaces:**
- Produces: `game.foldDay = {}` in `defaultState`; `mergeCampaign(a, b) -> campaign` (exported for tests): a missing side gives the other; different `no` -> higher `no` wins whole; same `no` -> the side with the later `pledge.at` (a signed one beats an unsigned one) is the base, `eased` = union keyed `id + '@' + at` sorted by `at`, `fmUsed` = `{ ...older, ...newer }` keyed by date. `foldDay` merges with the existing `mergeMax`.

- [ ] **Step 0: Look up** `graphify explain "mergeStates()" --budget 4000`, `graphify query "mergeVerdicts mergeMax in merge.js"`. Confirm with grep.
- [ ] **Step 1: Write the failing tests** in `tests/campaign.test.mjs` (copy the `fresh`, `activity`, `at`, `session` helpers from `tests/engine.test.mjs`):

```js
test('two devices: the later signing wins, eased and force majeure are unions, folds by max', () => {
  const a = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'floor', to: 420, at: 11, eff: 'x' }], fmUsed: { '2026-12-01': 'ill' } };
  const b = { on: true, no: 3, rules: { floor: 360 }, pledge: { at: 10 }, eased: [{ id: 'breaks', to: 90, at: 12, eff: 'y' }], fmUsed: { '2026-12-02': 'train' } };
  const m = mergeCampaign(a, b);
  assert.equal(m.eased.length, 2); assert.deepEqual(Object.keys(m.fmUsed).sort(), ['2026-12-01', '2026-12-02']);
  assert.equal(mergeCampaign({ on: false, no: 4 }, a).no, 4);                       // concluded on one device
  const l = fresh(st => { st.game.foldDay = { [T]: 1 }; }), r = deepClone(l); r.game.foldDay[T] = 2; r._rev = l._rev + 1;
  assert.equal(mergeStates(l, r).game.foldDay[T], 2);
  assert.equal(mergeStates(r, l).game.foldDay[T], 2);
});
test('a settled campaign day keeps its cost through a merge', () => {
  const l = fresh(st => { st.game.days[Y] = { v: 'L', x: 10, s: 20, cr: { b: ['floor'], c: 1 } }; }), r = deepClone(l); r._rev = 5;
  assert.deepEqual(mergeStates(l, r).game.days[Y].cr, { b: ['floor'], c: 1 });
});
```

- [ ] **Step 2: Run** `node --test tests/campaign.test.mjs`. Expected: FAIL (`mergeCampaign` not exported).
- [ ] **Step 3: Implement**: `foldDay: {}` beside `holds, folds` in `defaultState().game`; `campaign: mergeCampaign(pg.campaign, sg.campaign)` and `foldDay: mergeMax(pg.foldDay, sg.foldDay)` in the `out.game` object.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 2.
- [ ] **Step 5: Commit** `git add app/js/store.js app/js/merge.js tests/campaign.test.mjs && git commit -m "Campaign: fold counts per day and a merge rule for the signed campaign"`.

### Task 4: Engine: facts, signing, settlement, standing

**Files:**
- Modify: `app/js/engine.js` (CAMPAIGN section, `settleDay`)
- Test: `tests/campaign.test.mjs`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces (all exported from engine.js):
  - `isV2() -> bool`; `campCtx() -> { hours, mission, habits, sleep }` (hours from `c.snap.hours` when signed, else settings)
  - `campEnd(c = S().game.campaign) -> date` (`start + len - 1`)
  - `campCovers(date) -> bool` (v2, `start <= date <= end`)
  - `campaignRules(date = today()) -> { id: value }` (`rulesOn`)
  - `campaignFacts(date, final = false, now = Date.now()) -> facts` (Task 2 shape; `now` = `nowMinutes()` for today, Infinity when final; minutes via `minOfDay(ts, date)`; deep = `isDeep(a) && !s.manual`; escape = `isEscape(a) && !s.plan && !s.manual`; `missionAt` from `missions[date].at`; `debrief` = `S().journal[date] !== undefined`; `folds` = `game.foldDay[date] || 0`; `exec` = `execScoreFor(date)`; `critDone` = `!!(m && m.c && m.c.t && m.c.done)`; `crit` = `c.preset === 'war'`; `habitsPct` from `habitsDue(date)` done share, null when none due; `social` = `socialMinsOn(date)`; `signedMin` when `date === dateOf(c.pledge.at)`: `minOfDay(c.pledge.at, date)`; on day one `firstEscape` only counts escapes starting after signing)
  - `ruleStatus(id, date = today(), now = Date.now()) -> ruleState result` plus `{ id, n, label }` (`label` = `dailyLabel`)
  - `campaignToday(now = Date.now()) -> { day, len, rows: ruleStatus[], held, total, cost }` (rows exclude `lock`; `cost` = `slipCost` of rows already broken)
  - `campaignStanding() -> standing(...)` over settled campaign days from `start` to `min(end, yesterday)`, `allowed = c.slips`
  - `startCampaign({ preset, rules, len, start, name, pledge: { text, ifThen } }, now = Date.now()) -> ''|copy` replacing the old function: refuses (returns the copy) when a campaign is already on (`A campaign is already running.`), when `validate` fails, when `start` is not today or tomorrow, when start is today and `nowMinutes() >= w0 + total / 3` (`Today has passed its first third, so the campaign starts tomorrow.`), when `len` is outside 7 to 120, or when pledge text or if-then is empty (`Write your pledge and your if-then line first.`). On success writes the State block above (snap from settings, `slips = slipsFor`, `fm`, `restCap`, `red` from PRESETS, `pledge.at = Date.now()`, `fmUsed: {}`, `eased: []`), sets `g.start = start <= today() ? start : today()`, `invalidate(); save(); settlePending()`.
  - In `settleDay(date)`: when `campCovers(date)`, after the row is built and before it is written: force majeure (`c.fmUsed[date]`) settles as `{ ...base, v: 'R', s: 0, ex: null, rd: 0, cr: { b: [], c: 0, fm: 1 } }` (checked before the rest branch); a rest day gets `cr: { b: [], c: 0 }`; otherwise `cr = { b, c: slipCost(b) }` from `judgeDay(campaignRules(date), campaignFacts(date, true))`; `c === 1`: `v = 'L'` when `modules.shadow`, `rd -= 2`; `c === .5`: `rd -= 1`; `c === 0`: `rd += 1`.

- [ ] **Step 0: Look up** `graphify affected "settleDay()" --budget 4000`, `graphify affected "startCampaign()"`, `graphify explain "sessionsOn()"`, `graphify explain "execScoreFor()"`, `graphify query "what reads game.days v for level XP"` (`levelDay`). Confirm with grep.
- [ ] **Step 1: Write the failing tests** (append to `tests/campaign.test.mjs`; window 09:00 to 23:00, target 6 h, a deep activity `work` and an escape `brk`):

```js
// window 09:00 to 23:00, target 6 h, settings.modules.mission = false (so the base rd is 0)
const sign = (from = Y, over = {}) => { const err = E.startCampaign({ preset: 'hard', len: 30, start: addDays(T, 1), name: 'Hard campaign', rules: { start: 30, food: true, floor: 360, breaks: 60, folds: 1, debrief: true, lock: 300 }, pledge: { text: 'I will.', ifThen: 'begin.' }, ...over });
  const g = S().game; g.campaign.start = from; g.campaign.pledge.at = at(addDays(from, -1), 20); g.start = from; E.invalidate(); return err; };
test('a held day costs nothing and earns reputation; a broken floor forces a loss', () => { /* sign(); give Y a 09:10 to 15:30 deep session, journal[Y] = {}; settlePending(); assert days[Y].cr deep-equals { b: [], c: 0 } and days[Y].rd === 1. Again with a 09:10 to 10:00 session: cr.b includes 'floor', c === 1, v === 'L', rd === -2. */ });
test('manual time counts for the floor but never for the start', () => { /* Y: manual 09:05 to 15:30 deep session plus a real 11:00 to 11:20 one: cr.b includes 'start', not 'floor' */ });
test('breaks ignores planned breaks', () => { /* Y: eight 10-minute brk sessions with plan: 'p1' after a 09:10 deep block: 'breaks' and 'food' not in cr.b */ });
test('force majeure and rest days cost nothing', () => { /* fmUsed[Y] = 'ill': v 'R', cr.fm 1; days[Y].rest = true instead: v 'R', no fm */ });
test('settling twice changes nothing', () => { /* settlePending() twice over a three-day gap: identical game.days and scoreboard().rep */ });
test('past-midnight window deadlines sit on the working day', () => { /* window 10:00 to 02:00, start rule 30: a deep block at 10:20 holds, one at 00:30 the same working day does not */ });
test('signing for tomorrow keeps today scored', () => { /* E.startCampaign({ ...hard fields, start: addDays(T, 1) }); S().game.start === T; a second startCampaign returns 'A campaign is already running.' */ });
test('signing today after the first third is refused; day one skips deadlines that had passed', () => { /* startCampaign({ start: T, ... }, at(T, 15)) returns the copy; sign(T) then c.pledge.at = at(T, 9, 50): ruleStatus('start', T, at(T, 10)) is { state: 'held', now: null, goal: 570, skip: true } */ });
test('legacy campaign settles as before', () => { /* game.campaign = { on: true, name: 'War Mode', start: Y, len: 60, no: 1 }: settlePending gives days[Y] with no cr; isV2() false */ });
```

Write each body out in full from its comment, with `assert` calls on the values named.

- [ ] **Step 2: Run** `node --test tests/campaign.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above in the CAMPAIGN section (import from `./campcalc.js`). Keep `campaignDay`, `campaignStats` and the legacy branch of `concludeCampaign` working.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 9; the existing engine and pomo tests stay green.
- [ ] **Step 5: Commit** `git add app/js/engine.js tests/campaign.test.mjs && git commit -m "Campaign: sign a campaign, judge each day at settlement, slips force the loss"`.

### Task 5: Engine: the law (locks, lock rule, break check, folds, rest, force majeure, easing, conclude)

**Files:**
- Modify: `app/js/engine.js` (`lockMs`, `needsEscapeChallenge`, CAMPAIGN section), `app/js/flows.js` (`escape.fold`), `app/js/pomo.js` (`overran`)
- Test: `tests/campaign.test.mjs`

**Interfaces:**
- Produces:
  - `LOCKED_PATHS = ['settings.targets.hours', 'settings.targets.tasks', 'settings.window.start', 'settings.window.end', 'settings.restPerWeek', 'settings.lockSecs', 'settings.breakCheck', 'settings.modules.shadow', 'settings.modules.mission']`; `lockedPath(path) -> bool` (v2 on and listed)
  - `lockMs()`: `max(settings value, campaignRules().lock)` seconds, times 1000, while v2 is on
  - `breakCheckOn() -> bool`: `always`, or `campaign` while any campaign is on, or v2 with `folds` or `food` in today's rules
  - `foodOpen() -> bool`: v2, `food` in today's rules, no non-manual Deep session of 15 minutes or more today (a running one counts once it reaches 15 minutes)
  - `needsEscapeChallenge(a)`: `if (!isEscape(a) || isRest(t) || !breakCheckOn()) return false; if (foodOpen()) return true;` then the existing hold-grace and `breakEarned` checks
  - `addFold()`: `g.folds++`, `breakWeek().folds++`, `g.foldDay[today()]++` (no save); replaces the three-part increments in flows.js `escape.fold` and pomo.js `overran` (which keeps its own `modules.shadow` and rest conditions and now uses `E.breakCheckOn()`)
  - `restBlock(date, on, now = Date.now()) -> ''|copy`: inside `campCovers(date)`: past date -> `A campaign day that has ended cannot change.`; turning today on after `w0 + total / 3` -> `In a campaign, rest days are declared before {clock}. Today counts.`; over `min(c.snap.restPerWeek, c.restCap)` in the 7 days -> the existing cap toast text with that number
  - `fmLeft() -> number`; `fmYesterdayOpen(now = Date.now()) -> bool` (minute of `now` at or before `w0 + (campaignRules().start || 60)`)
  - `declareForceMajeure(date, reason, now = Date.now()) -> ''|copy`: today, or yesterday while `fmYesterdayOpen()`; inside the campaign; `fmLeft() > 0`; reason trimmed, 3 to 140 characters; not already used that date. Writes `c.fmUsed[date]`; for yesterday deletes `g.days[date]`; `invalidate(); save(); settlePending()`
  - `requestChange(changes: { id: number|false }, end: bool, now = Date.now()) -> { err: ''|copy, eff: date|null, harder: bool }`: the resulting rule set must pass `validate`; each change is harder (`eff = today`) or easier/removed (`eff = easeEffective(...)`); `end` adds `{ id: 'end', to: true, eff }`; pushes into `c.eased` with `at: Date.now()`; `save()`
  - `canConclude() -> bool`: v2 and (`today() > campEnd()` or `endEff(c) <= today()`); legacy: `campaignDay() > c.len` as before
  - `concludeCampaign() -> outcome`: legacy branch unchanged; v2: outcome `Defeat` when `standing.past`, `Stood down` when ended before `campEnd()`, else `Victory`; archives the fields listed in State (`byRule` counts per rule over judged days where the rule was in `rulesOn(c, d)`; `hours` sums `days[d].h`; `day` = day number at conclusion; `verdict` = outcome === 'Victory' ? 'Victory' : 'Defeat'); the entry also keeps every old field review.js reads (`n, name, start, end, w, l, execAvg, hours, verdict`, from `campaignStats()`); then `g.campaign = { on: false, name: c.name, start: today(), len: c.len, no: c.no + 1 }`, `g.start = today()`, `invalidate(); save()`

- [ ] **Step 0: Look up** `graphify affected "lockMs()" --budget 4000`, `graphify affected "needsEscapeChallenge()"`, `graphify query "what increments game.folds"`, `graphify affected "setRest()"`, `graphify explain "overran()"`. Confirm with grep.
- [ ] **Step 1: Write the failing tests** (append):

```js
test('the lock rule raises the exit gate and locked paths refuse while signed', () => { /* sign(); lockMs() === 300000; lockedPath('settings.targets.hours') true; legacy or off: false */ });
test('the campaign forces the break challenge on, and food challenges even an earned break', () => { /* settings.breakCheck = 'off'; sign(); needsEscapeChallenge(brk) true; after a 20 minute deep session today and a task just completed, still true while foodOpen() */ });
test('a fold counts for the day and the week', () => { /* addFold() twice: game.foldDay[T] === 2, folds === 2, breakWeek().folds === 2 */ });
test('rest in a campaign: not for past days, not late, capped', () => { /* sign(addDays(T, -3)); restBlock(Y, true) matches /cannot change/; restBlock(T, true, at(T, 15)) matches /declared before/; restBlock(T, true, at(T, 10)) === '' */ });
test('force majeure excuses yesterday until the start deadline, once on Hard', () => { /* sign(addDays(T, -3)); declareForceMajeure(Y, 'Fever', at(T, 9, 20)) === '', days[Y].cr.fm === 1; a second call refuses; with a fresh campaign, declareForceMajeure(Y, 'Fever', at(T, 9, 40)) refuses */ });
test('easing waits seven days, hardening is instant, ending early is allowed', () => { /* sign(addDays(T, -3)): requestChange({ breaks: 90 }).eff === addDays(T, 7); requestChange({ floor: 420 }).harder === true and campaignRules().floor === 420; requestChange({}, true) then canConclude() false (its eff is a week away) */ });
test('concluding judges by what was signed', () => { /* c.len 30, c.start addDays(T, -30), days with cr costs summing 4 of 4 allowed: canConclude() true and 'Victory' (used === allowed is not past the line); archive entry has slips.used 4, outcome, verdict, w, l, byRule.floor.n; one more full slip: 'Defeat'; a stand-down mid-way: 'Stood down' */ });
```

Write each body out in full from its comment.

- [ ] **Step 2: Run** `node --test tests/campaign.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above; update the callers in flows.js (`escape.fold`: `closeModal(); E.addFold(); save();` then as before) and pomo.js (`overran`).
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 7; `tests/engine.test.mjs` "needsEscapeChallenge" and `tests/pomo.test.mjs` fold tests unchanged and green.
- [ ] **Step 5: Commit** `git add app/js/engine.js app/js/flows.js app/js/pomo.js tests/campaign.test.mjs && git commit -m "Campaign law: locked settings, lock rule, forced break check, daily folds, rest guard, force majeure, easing delay, conclude by the contract"`.

### Task 6: Voices, orb lines, island cues, notification rows

**Files:**
- Modify: `app/js/engine.js` (VOICE both registers, VOICE_KINDS, `voice`, CAMPAIGN section), `app/js/assistant.js` (`buildMessages`, `gather`), `app/js/island.js` (new export `speak`), `app/js/main.js` (`housekeeping`), `app/js/notify.js` (`buildPlan`, `fingerprint`)
- Test: `tests/campaign.test.mjs`, `tests/assistant.test.mjs`

**Interfaces:**
- Produces:
  - VOICE `cold` and `harsh` entries for every kind in the Copy sheet (one line each); the thirteen VOICE_KINDS rows appended.
  - `voice(kind, vars)`: for kinds starting `campaign-`, a Silent voice uses the `cold` register instead of returning `''`.
  - `campaignVars() -> object` with every var in the Copy sheet worked out from the live state (Task 1 word helpers).
  - `campaignLines() -> [{ text, card }]` for `buildMessages` (spoken in this order, each through `say(kind, vars)` so one line a day): `campaign-broken` or `campaign-held` (yesterday's `cr`, from day 2), `campaign-open` (card = the top Today card id, so the island shows Start it), `campaign-late` (last three days). Empty when not v2 or today is rest or force majeure.
  - `campaignCue(now = Date.now()) -> { kind, text, card: null } | null`, the first due and not yet said today (`g.notif['cmp:' + kind] !== today()`, set when returned, `saveQuiet()`): `campaign-out` (standing.past just became true), `campaign-risk` (start open and `now >= deadline - 10`), `campaign-mrisk` (same for mission), `campaign-half` (live `cost === .5`), `campaign-evening` (floor not met and `now >= wEnd - 90`).
  - `assistant.buildMessages(f)`: `f.campaign` (array) goes first in the output; `gather()` sets `campaign: E.campaignLines()`.
  - `Island.speak({ text, card = null })`: the private `say(auto)` path with a given message: queued while a timer runs (`hold()`), held off Home with an orb pulse, shown on Home.
  - `housekeeping()`: after `nudgeTick()`, `const cue = E.campaignCue(); if (cue) Island.speak(cue);`
  - `buildPlan()`: while v2, not rest or force majeure: rows `cstart:${t}` at `w0 + n - 10` (start rule, no non-manual deep block yet), `cmission:${t}` at `w0 + n - 10` (mission rule, no mission), `cfloor:${t}` at `wEnd - 90` (floor not met): title `Ten minutes left` / `Ten minutes left` / `Your focus floor is still open`, body the `campaign-risk` / `campaign-mrisk` / `campaign-evening` line, `tag: 'hq-campaign'`. `fingerprint()` adds `c.no`, `isV2()` and the states of start, mission and floor.

- [ ] **Step 0: Look up** `graphify explain "say()" --budget 4000`, `graphify explain "buildMessages()"`, `graphify explain "buildPlan()"`, `graphify explain "fingerprint()"`, `graphify query "island say auto hold msgQ"`, `graphify explain "housekeeping()"`. Task 70 changed island.js today: read the current `say`, `hold` and `mode` before adding `speak`. Confirm with grep.
- [ ] **Step 1: Write the failing tests**:

```js
// tests/campaign.test.mjs
test('every campaign kind has a line in both registers', () => { for (const [k] of E.VOICE_KINDS.filter(([k]) => k.startsWith('campaign-'))) for (const r of ['cold', 'harsh']) assert.ok(E.voicePreset(r, k).length, `${r} ${k}`); });
test('campaign lines speak when the rival is silent', () => { /* settings.shadow.voice = 'off'; E.voice('campaign-fm') === 'Noted. Rest, and come back tomorrow.'; E.voice('idle') === '' */ });
test('the morning line reads yesterday back', () => { /* days[Y].cr = { b: ['floor'], c: 1 }, slips 4: campaignLines()[0].text === 'Yesterday broke the focus floor. That is a slip, and you have three of four left. Same rules today. You wrote: I will.' */ });
test('a cue is said once a day', () => { /* sign(T) style helper with the start rule, no block today: campaignCue(at(T, 9, 22)).kind === 'campaign-risk'; the second call returns the next due cue or null, never campaign-risk again */ });
// tests/assistant.test.mjs
test('campaign lines come first', () => { const out = buildMessages({ today: '2026-12-16', task: { id: 'c1', text: 'Write', deadline: '' }, late: [], habitsLeft: [], shadow: null, taskXp: 10, campaign: [{ text: 'Day 2 of 30.', card: 'c1' }] }); assert.equal(out[0].text, 'Day 2 of 30.'); });
```

- [ ] **Step 2: Run** `node --test`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** the list above. `campaign-escape` is not in `campaignLines`; Task 10 uses it in the break challenge.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 5.
- [ ] **Step 5: Commit** `git add app/js/engine.js app/js/assistant.js app/js/island.js app/js/main.js app/js/notify.js tests/campaign.test.mjs tests/assistant.test.mjs && git commit -m "Campaign voice: orb lines in both registers, timed island cues, deadline notifications"`.

### Task 7: Theme, strip, Settings card and locks, Home button

**Files:**
- Modify: `app/js/theme.js` (`applyTheme`), `app/js/main.js` (`renderStrip`, actions), `app/js/views/settings.js` (`gameHtml`, `dayHtml`, the focus card, actions `set.num`, `set.pick`, `set.toggle`, `set.window`, `set.range`; remove `set.campStart`, the `form[data-campaign]` submit in `mount`), `app/js/views/home.js` (`home.campaign`), `app/css/app.css`
- Create: `app/js/campaign-view.js` (empty module with a header comment; Tasks 8 to 10 fill it), imported from `main.js` beside the other view-side modules

**Interfaces:**
- Consumes: Tasks 4 and 5.
- Produces: buttons that already name the actions `campaign.new` (Task 8), `campaign.open` (Task 9) and `campaign.conclude` (existing name; v2 branch in Task 10). Until those tasks register them, ui.js ignores a click on an unknown action, so do not register placeholders.

Behaviour:
- `applyTheme`: `const campaign = !!c.on && (!c.rules || c.red)` (legacy stays red; Normal and Custom keep his theme). boot-theme.js reads the cached `look.campaign`, so it needs no change. Export it from engine.js as `campaignRed()` and use it in theme.js and in `lookHtml` (Settings > Look), whose red-theme notice must only show when the theme really is red.
- `renderStrip`: legacy unchanged. v2: spans `st-n` name, `st-d` `Day <b>{d}</b> of {len}`, `st-m` `Held <b>{held}</b>`, `st-m` `Slips <b>{used}</b> of {allowed}`, `st-m` `Today <b>{held}</b> of {total}` (from `campaignToday`), `Conclude campaign` button (`data-act="campaign.conclude"`) when `canConclude()`, `st-bar`. No days-left text. The `.strip` gets `data-act="campaign.open" role="button" tabindex="0" aria-label="Open the campaign"`, and class `red` when `!c.red`. CSS in app.css: `.strip.red { --accent: #FF3B30; }` and `.strip[data-act] { cursor: pointer; }`.
- Settings Game card `Campaign`: off: the hint `A campaign is a set of rules you sign for a fixed number of days. They lock until it ends, and every day is judged against them.` and a `Start a campaign` button (`campaign.new`). v2 on: the pill `Day {d} of {len}`, one row per rule with its daily label (no controls), buttons `Open the campaign` (`campaign.open`), and `Conclude campaign` when `canConclude()`. Legacy on: the old card without the Started row and without `set.campStart`.
- Locks: rows whose control writes a `LOCKED_PATHS` path render the control `disabled` and the pill `<span class="pill">Locked by your campaign</span>` beside it while `isV2()`: Productive window, Target focus hours, Target tasks, Allowed in any 7 days, How long Lock in holds, Challenge a break, The rival, Missions and execution. The actions return early when `E.lockedPath(d.path)` (for `set.window` the path is `d.path`).
- Home `home.campaign`: off -> `runAction('campaign.new')`; v2 on -> `runAction('campaign.open')`; legacy on -> `runAction('campaign.conclude')` as before. Its label when on reads `Campaign` (no `End campaign`).

- [ ] **Step 0: Look up** `graphify explain "renderStrip()" --budget 4000`, `graphify explain "applyTheme()"`, `graphify explain "gameHtml()"`, `graphify query "set.num set.pick set.toggle actions in settings.js"`, `graphify query "home.campaign action"`. Tasks 73, 77 and 78 changed main.js, settings.js and review.js today: read the current functions. Confirm with grep.
- [ ] **Step 1: Write the failing test** (append to `tests/campaign.test.mjs`): `test('settings writes to locked paths are refused while signed', ...)` covering `E.lockedPath` for each of the nine paths and `settings.currency` false. (The action guards themselves are checked in the browser.)
- [ ] **Step 2: Run** `node --test tests/campaign.test.mjs`. Expected: PASS if Task 5 already covers it fully, else FAIL; fix in engine.js.
- [ ] **Step 3: Implement** the behaviour above.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 1.
- [ ] **Step 5: Browser check** (BROWSER TABS rule, own port 6750-6799, demo data, then the seeding snippet). Check: the strip reads `Hard campaign  Day 12 of 30  Held ..  Slips .. of 4  Today .. of ..`, its rect width / `fx.zoom()` is at most 560 and its centre is within 1px of the top bar's centre; the theme is red; Settings > Game shows the rule rows and the locked pills, and typing a new target in Day & scoring does not change `S().settings.targets.hours`. Then set `S().game.campaign.red = false; St.save()`: own theme, red strip. Then load a legacy campaign (`S().game.campaign = { on: true, name: 'War Mode', start: U.addDays(t, -3), len: 60, no: 1 }; St.save()`): the old strip with Record W-L, no errors in the console.
- [ ] **Step 6: Commit** `git add app/js/theme.js app/js/main.js app/js/views/settings.js app/js/views/home.js app/js/campaign-view.js app/css/app.css tests/campaign.test.mjs && git commit -m "Campaign: Held and Slips on the strip, Normal keeps your theme, settings locked while signed"`.

### Task 8: The start flow (four steps, hold to sign)

**Files:**
- Modify: `app/js/campaign-view.js`, `app/css/views.css` (new block `/* ── Campaign (campaign-view.js) ── */`)

**Interfaces:**
- Consumes: `campcalc` (`offered`, `presetRules`, `validate`, `softest`, `fmtVal`, `RULES`, `PRESETS`, `slipsFor`), `E.startCampaign`, `E.campCtx`, `openModal`, `segHtml`, `switchHtml` (ui.js), `swHtml`, `redrawSegs` (segslide.js), `Orb.speak`.
- Produces: action `campaign.new` opening one wide house window (`openModal({ wide: true, footer: ..., onMount: f => f.classList.add('lvm', 'cmp') })`) whose body is redrawn per step from a module-level `draft = { step, preset, rules, len, start, name, pledge, ifThen }` (not in `S()`; nothing is written until signing).

Layout and look (mockup sections 1 and 2, adapted to product tokens: `--text`, `--text-2`, `--text-3`, `--line`, `--line-2`, `--font-mono`, `--accent`; check tokens.css for exact names):
- Header: the house header. Title = the step's question from the Copy sheet (on step change set the `h3.wt` text and the form's `aria-label`, and call `Orb.speak(words, 40)` unless motion is off). First body line: the step status, mono 11px, uppercase, tracked .12em, `--text-3`.
- Step 1: the preset sliding switch (`swHtml(segHtml('cmp.preset', [['normal','Normal'],['hard','Hard'],['war','War'],['custom','Custom']], draft.preset), 'cmp-preset')`) and under it the status line (mono 13px `--text-2`).
- Step 2: the same switch and status line, then two columns (`1.5fr 1fr`, gap 28px; one column under 760px): rule rows (grid `1fr 150px 44px`, 11px padding, hairline between rows): the pick label 14px with the `CORE` pill on floor and exec; the stepper (`.cmp-step`: 28px minus, value mono 500 13px, 28px plus, 32px tall, radius 9, `#05060A`, `--line-2` border; an empty cell for boolean rules); the house switch (`switchHtml('cmp.rule', on, 'data-id="..."')`). A row that is off dims its label and stepper to .4. Minus at the bound does nothing and swaps the value for the tinted pill `Too soft` for 1.2 s. Any toggle or step that departs from the preset moves the switch to Custom. Right column: the summary (left hairline, 28px padding): big slips figure mono 500 56px with small 18px `slips`, the definition list, the easing line pinned to the bottom, then `Back` and `Next` (tinted primary). Invalid: the status line shows the invalid copy and Next is disabled.
- Step 3: `Length` as the sliding switch 14 / 30 / 60 / 90 plus a number field (7 to 120); `Starts` switch Today / Tomorrow (Today only before a third of the window has gone; otherwise only Tomorrow, preselected); `Ends {date}` in mono; `Name` field.
- Step 4 (narrower: `.cmp.s4 { width: min(620px, 100%) }`): two fields (44px, radius 11, `#05060A`, focus border accent 70%), the three chips (tap to fill the if-then field), the status line, and the hold button.
- Hold to sign: a `<button type="button">` (inside the window's form, so Enter never submits), 54px, tinted (accent 12% over black, accent 50% border, radius 13) with an SVG rect along its own edge (`pathLength="1"`, `stroke-dasharray: 1 1`, `vector-effect: non-scaling-stroke`, a 4px accent drop-shadow on the stroke). `pointerdown` (and `keydown` Space/Enter, ignoring repeats) starts a rAF fill over 1500 ms; `pointerup`, `pointerleave`, `pointercancel`, `keyup` before the end drain it over .3 s and do nothing else; `touch-action: none; user-select: none`. With motion off the fill still tracks the hold (it is progress, not decoration) but the drain is instant. At 100%: call `E.startCampaign(draft fields)`; on an error string show it as the status line and drain; on '' set the button text to the signed line, add `.signed` (accent 24%), close the window after 1200 ms and `toast(signedLine, '')`.

- [ ] **Step 0: Look up** `graphify explain "openModal()" --budget 4000`, `graphify explain "swHtml()"`, `graphify explain "redrawSegs()"`, `graphify query "switchHtml usage in windows"`, `graphify query "lvm window class session-view"`. Load `alien-pixels`; for the hold gesture read the `gestures` skill. Confirm with grep.
- [ ] **Step 1: Implement** the flow above. No new tests (the pure parts are tested in Tasks 1 and 4).
- [ ] **Step 2: Run** `node --test`. Expected: PASS, previous count + 0.
- [ ] **Step 3: Browser check** (BROWSER TABS rule, own port, demo data, no campaign running): Settings > Game > Start a campaign. Step through all four steps: the pill slides between presets; Hard shows the status line `Hard: 11 rules, 4 slips, 30 days. The theme turns red.`; toggling a rule off switches to Custom; pressing minus on Focus at least at 4h 30 shows `Too soft`; the stepper columns of every row share one left edge (rects within 0.5px after `/ fx.zoom()`); nothing is cropped (each row's `scrollWidth <= clientWidth`); releasing the hold at 1 s signs nothing (`S().game.campaign.on` still false); a full hold signs, the window closes, the island says the signed line, and the theme turns red. Keyboard: Tab to the hold button, hold Space for 1.5 s, it signs.
- [ ] **Step 4: Commit** `git add app/js/campaign-view.js app/css/views.css && git commit -m "Campaign: the four-step start window with presets, rule steppers and hold to sign"`.

### Task 9: The Campaign window, easing and force majeure windows

**Files:**
- Modify: `app/js/campaign-view.js`, `app/css/views.css`

**Interfaces:**
- Consumes: `E.campaignToday`, `E.campaignStanding`, `E.campaignRules`, `E.requestChange`, `E.declareForceMajeure`, `E.fmLeft`, `E.fmYesterdayOpen`, `E.canConclude`, `campcalc.dayKinds`, `campcalc.endEff`.
- Produces: actions `campaign.open`, `campaign.ease`, `campaign.fm`.

Layout (mockup section 3):
- `campaign.open` (v2 only; legacy falls back to `campaign.conclude`): `openModal({ wide: true, footer, onMount: f => f.classList.add('lvm', 'cmp', 'cw') })`, width `min(760px, 100%)`. Title and orb line per the Copy sheet. Body: the figure row (slips left mono 52px + small 18px `of {allowed} slips left`, the yesterday delta beside it); the day bars: a grid with one `<i>` per campaign day (`repeat(len, 1fr)`, gap 4px, 70px tall, bars aligned to the bottom, 3px top corners): `h` gradient from `var(--accent)` to transparent (under the red theme `:root[data-campaign="on"] .cmp i.h { --c: var(--good) }`), `hs` `--warn`, `s` `#FF3B4E` full height, `r` `--text-3` at 40% height, `t` outlined in the accent with no fill, `f` a 1px hairline at the base; bars grow from the base once on open (scaleY 0 to 1, 600 ms `cubic-bezier(.2,.8,.2,1)`, 25 ms stagger, transform only), no animation under `data-motion="off"`; the axis (start date, `Today` centred over today's bar, end date) mono 11px `--text-3`. Then one row per rule from `campaignToday().rows` (grid `1fr 130px 92px`, hairline above): the daily label; the middle cell: a 4px progress bar for floor, long, breaks (in `--warn`), folds, exec and habits, the first-block clock for start, blank otherwise; the right cell: the value (`3h 10`, `25m`, `0 of 1`, `40%`) and the state word (mono 11px uppercase tracked .1em; Held `--good`, Open `--text-2`, At risk `--warn`, Broken `#FF3B4E`). Pending eases as quiet lines under the rows. Footer: `Declare force majeure` (disabled with its title when `fmLeft() === 0`), `Ask to ease a rule`, and `Conclude campaign` (primary) when `canConclude()`.
- `campaign.ease`: house window with the step 2 rule rows for today's rules (stepper bounds from `softest`; a rule turned off counts as removal), plus a row `End the campaign early` with a switch. Submit `Ask` calls `E.requestChange(changes, end)`; an error shows as the orb line and keeps the window open; success toasts per the Copy sheet.
- `campaign.fm`: house window per the Copy sheet: the Today / Yesterday switch (Yesterday only while `fmYesterdayOpen()`), a reason field (`maxlength="140"`, required). Submit `Excuse the day` calls `E.declareForceMajeure`; on '' close and `toast(E.say('campaign-fm'), '')`; on an error string keep the window open and show it as the orb line.

- [ ] **Step 0: Look up** `graphify query "level window lvm week bars"` (reuse its bar CSS), `graphify explain "openModal()"`, `graphify query "progress bar shared 4px gradient"` (the shared progress bar from the all-tabs restyle). Confirm with grep.
- [ ] **Step 1: Implement**.
- [ ] **Step 2: Run** `node --test`. Expected: PASS, previous count + 0.
- [ ] **Step 3: Browser check** (BROWSER TABS rule, own port, demo data, seeding snippet): click the strip: the window opens with the orb in its header; bar count equals 30 (`querySelectorAll('.cmp-bars i').length`); today's bar is the 12th and outlined; every rule row's right edge is within 0.5px of the others; the figure digits are not cropped (`scrollHeight <= clientHeight` on the figure). Ask to ease: raise Focus at least, submit: `Done` toast and the row shows the new number at once. Ask to ease Breaks to 90: `Asked` toast and the pending line appears. Declare force majeure for today with a reason: toast, and `S().game.campaign.fmUsed[today]` is set; the button is now disabled.
- [ ] **Step 4: Commit** `git add app/js/campaign-view.js app/css/views.css && git commit -m "Campaign window: slips, a bar per day, today's rules, easing and force majeure"`.

### Task 10: Break challenge, conclude, record, Review link

**Files:**
- Modify: `app/js/flows.js` (`escapeChallenge`, `escape.fold`, new action `escape.start5`, `toggleRest`), `app/js/campaign-view.js`, `app/js/views/settings.js` (`concludeCampaign` stays for legacy), `app/js/main.js` (`campaign.conclude` action), `app/js/views/review.js` (campaign history list), `app/css/views.css`

**Interfaces:**
- Consumes: `E.foodOpen`, `E.campaignRules`, `E.restBlock`, `E.concludeCampaign`, `E.say`, `E.campaignVars`.
- Produces: actions `campaign.conclude` (v2: confirm, conclude, open the record; legacy: the old Settings `concludeCampaign`) and `campaign.record` (`data-n` = archive `n`).

Behaviour:
- `escapeChallenge(a)` while v2 and (`foodOpen()` or `folds` in today's rules): keep the title `Taking a break already?`; `say` = `E.say('campaign-escape', E.campaignVars())` when `foodOpen()`, else the existing escape line; body: the existing `esc-meta` line only (no week score); footer: left status `Folds today {n} of {limit}` (mono 12px `--text-3`, only when `folds` is a rule), buttons `Take the break` (`escape.fold`) and `Start five minutes` (`escape.start5`: runs the `escape.hold` steps, then `lockIn()` with no card so the focus activity starts).
- `escape.fold` in a campaign: after `E.addFold()` and the start, the toast is `toast('Break started', E.voice('campaign-fold', E.campaignVars()))` when `folds` is a rule (`voice`, not `say`: `say` keeps one line a day, and a second fold must say two).
- `toggleRest(date)`: `const why = E.restBlock(date, !E.isRest(date)); if (why) { toast(why, '', { kind: 'bad' }); return; }` before the existing budget check.
- `campaign.conclude` (v2): `confirmDialog` per the Copy sheet; then `const outcome = E.concludeCampaign()` and open the record for the new archive entry.
- Record window (mockup section 5): house window, `lvm cmp rec`, width `min(640px, 100%)`. Title = `E.voice('campaign-end', vars)` with the archive entry's numbers (`voice`, not `say`, so each record shows its own numbers); first body line the status; the figure; one horizontal bar per rule (`130px 1fr 48px`; 8px bar, gradient from transparent to `--good`, `--bad` under 70%, grows from the left once on open, transform only); the tiles row (reuse the Level window's tile CSS if one exists, else mono figures over sans labels); the force majeure reasons and eased lines; the pledge (14px) with `Signed {date}` (mono 12px `--text-3`) under a hairline.
- Review: in the campaign history list, rows of entries with `outcome` get `data-act="campaign.record" data-n="{n}"`; their summary text reads `{held} of {len} days held, {outcome}`; old entries unchanged.

- [ ] **Step 0: Look up** `graphify explain "escapeChallenge()" --budget 4000`, `graphify explain "toggleRest()"`, `graphify query "campaign history list in review.js"` (task 77 rebuilt Review: find where the list lives now), `graphify explain "lockIn()"`. Confirm with grep.
- [ ] **Step 1: Write the failing test** (append to `tests/campaign.test.mjs`): `test('the escape line reads the if-then back', ...)`: sign with `ifThen: 'stand up, drink water, and begin with five minutes'` (no full stop); `E.say('campaign-escape', E.campaignVars())` equals `You asked for a break before your first block. You wrote that when you feel hungry or tired you would stand up, drink water, and begin with five minutes. Begin now.`
- [ ] **Step 2: Run** `node --test tests/campaign.test.mjs`. Expected: PASS if Task 6 already handles the full stop, else FAIL; fix in `campaignVars`.
- [ ] **Step 3: Implement** the behaviour above.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 1.
- [ ] **Step 5: Browser check** (BROWSER TABS rule, own port, demo data, seeding snippet, then a fresh day so no deep block is logged yet): start the Break activity: the challenge shows the if-then line and `Folds today 0 of 1`; `Start five minutes` starts Lock in; take the break anyway on a second try: the toast is the fold line and `S().game.foldDay[today]` is 1. Try to make yesterday a rest day from the calendar: refused with the toast. Set `S().game.campaign.len = 11` (the campaign started 11 days ago, so it ended yesterday) and save; `Conclude campaign` shows on the strip: confirm, then the record opens with 10 rule bars (the seeded set has 11 rules and `lock` is not daily) and the pledge; Review lists it and the row reopens the record. The theme returns to his own.
- [ ] **Step 6: Commit** `git add app/js/flows.js app/js/campaign-view.js app/js/views/settings.js app/js/main.js app/js/views/review.js app/css/views.css tests/campaign.test.mjs && git commit -m "Campaign: the break challenge reads your line back, rest guard, conclude and the record"`.

### Task 11: The `bed` rule (gated)

**Build only if** `app/js/sleepcalc.js` exists and `'plan' in (defaultState().sleep || {})` (the default plan is `null`, so do not test it for truthiness). If not, skip this task and say so in your report.

**Files:**
- Modify: `app/js/campcalc.js` (`RULES` gains `bed`, `needs: 'sleep'`, `vals: [null, true, true]`, label rows from the Copy sheet; `ruleState('bed', true, f)` with `f.bedMin`, `f.bedGoal`), `app/js/engine.js` (`campCtx().sleep` = `!!S().sleep?.plan?.on`; `campaignFacts` adds `bedMin` and `bedGoal`), the sleep code that writes `sleep.now` and the night log (from the sleep plan: find the "Going to bed" and "I'm up" handlers)
- Test: `tests/campcalc.test.mjs`, `tests/campaign.test.mjs`

Behaviour: the night logged under `days[D].sleep` is the night before day D. Held when its bedtime (`days[D].sleep.start`, an `HH:MM` string, compared through the same bedtime-to-minutes helper `sleepcalc.js` uses so times after midnight sort after 23:59) is at or before `goal + 30`. `goal` is the plan step that was in force that night: when "Going to bed" sets `sleep.now`, also store `goal: S().sleep.plan.step`, and the "I'm up" write copies it into `days[D].sleep.goal`; a manual entry stores the current step. Fall back to the current step when `goal` is missing. No log for D: open during D, broken when final. Hard now has 12 rules and War 13 (status lines are computed, nothing to change).

- [ ] **Step 0: Look up** `graphify query "sleep plan step sleepAdvance" --budget 4000`, `graphify query "Going to bed I'm up sleep.now"`, and read the sleep plan `docs/superpowers/plans/2026-12-16-sleep-and-habit-groups.md` for the exact field names. Confirm with grep.
- [ ] **Step 1: Write the failing tests**: `ruleState('bed', ...)` held at goal + 30, broken at goal + 31, a bedtime of `00:20` against a goal of 23:45 (as day minutes) is held; engine: presets with a sleep plan on give Hard 12 rules and War 13; `days[Y].sleep = { start: '00:40', goal: <23:45> }` breaks `bed` even after the plan step has advanced.
- [ ] **Step 2: Run** `node --test`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `node --test`. Expected: PASS, previous count + 3.
- [ ] **Step 5: Commit** only the files you changed, message `Campaign: In bed by your sleep plan, judged against the step in force that night`.

### Task 12: Browser walkthrough

**Files:** none changed (fixes found here go back to the owning task's files, committed separately).

- [ ] **Step 0: Look up** nothing new; reread the Copy sheet and Review Focus.
- [ ] **Step 1: Start** your own server on a free port in 6750-6799. BROWSER TABS rule: `tabs_create_mcp` first, only that tab, close it at the end. Load the demo data.
- [ ] **Step 2: Start flow, desktop.** Home's campaign button opens the start window. For each step measure: the window's rect `/ fx.zoom()` fits inside the viewport; the orb sits inside the header with at least 12px to the window border; on step 2 the two columns' tops are within 1px; the stepper left edges are within 0.5px across rows; no element has `scrollWidth > clientWidth`. Sign War for 60 days by holding.
- [ ] **Step 3: Seed a campaign 11 days in.** Load the demo data again first (the War campaign from step 2 is running, and `startCampaign` refuses a second one), then run the snippet in Global Constraints. Check the strip: width `/ fx.zoom()` at most 560, centred within 1px of the top bar's centre, tucks on scroll down and returns near the top, hidden on Settings. Open the Campaign window: 30 bars, today the 12th, every state word visible, the figure uncropped.
- [ ] **Step 4: Orb.** Reload on Home: the island shows the first message by itself (the morning line). Click the orb: the next message is `campaign-open` with Start it. Start a timer: no campaign line breaks into the island while it runs (only the timer shows); stop it: queued lines play after.
- [ ] **Step 5: Locks and law.** Settings > Day & scoring: the locked pills show; changing Target focus hours leaves `S().settings.targets.hours` unchanged. Set `breakCheck` to off in the console, then start the Break activity: the challenge still appears.
- [ ] **Step 6: Motion off.** Settings motion off: the bars and record bars appear without animation; the hold still signs after 1.5 s.
- [ ] **Step 7: Legacy.** Replace the campaign with `{ on: true, name: 'War Mode', start: <3 days ago>, len: 60, no: 1 }`: old strip, old Settings card, Home button concludes as before, no console errors.
- [ ] **Step 8: Report** each check with its measured numbers, what could not be checked (phone widths cannot be tested with the Chrome tool here), and stop your server. `node --test` passes with the final count.
