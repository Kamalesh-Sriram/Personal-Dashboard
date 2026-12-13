# Home redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved neon Home (glass windows, stroked-gauge dial, radar Today window, month of dots, column week chart, rolling numbers) in the product on real data, following the theme.

**Architecture:** Restyle `app/js/views/home.js` section by section. Pure data and SVG builders go in DOM-free modules (`engine.js`, `charts.js`) with Node tests; markup in `home.js`; styles in `app/css/views.css` (Home, Lock in key, focus view) and `app/css/app.css` (header, top-bar pill). A tiny DOM module `app/js/roll.js` does rolling digits.

**Tech Stack:** plain ES modules, no build, no dependencies; `node --test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-13-home-redesign-design.md`. Visual reference: `.superpowers/brainstorm/1465-1797176629/content/home-v4.html` (open the file in a browser; read its CSS and `dial()`, `radar()`, calendar and week code for exact geometry and values, but take every colour from the product's tokens, never its hex values).

## Global Constraints

- Read the vault notes first: `D:\Claude Projects\Memory\Business Memory\Projects\Personal Dashboard\agent-briefing.md`, then `codebase-map.md`. House rules there apply (lost-edits rule, pure logic tested in Node, `save()` vs `saveQuiet()`).
- Work in `D:\Claude Projects\Personal Dashboard (product)` on branch `product`. Never push, merge, rebase or deploy. Never commit `.superpowers/`, `.impeccable/`, `plan.md`, secrets.
- Colours: accent = `var(--accent)` (and `--accent-soft`, `--accent-glow`, `--line`, `--text*`, `--card*`, `--good`, `--bad`); day and rival colours = whatever `duelDial` receives today from the dial settings. A "pink derived from the accent" = `oklch(from var(--accent) l c calc(h + 70))`; "cyan side" = `oklch(from var(--accent) l c calc(h - 60))`. No hardcoded violet `#8B7CF6`, `#FF4FD8` (except where it already exists), `#36D6F5`.
- Copy: UK English, no em dashes, spoken sentence case, no explanatory captions, no emoji.
- Motion: every animation off when `fx.motion() === 'off'` (check how fx.js exposes this; mirror it with a root class or a check in JS) and under `@media (prefers-reduced-motion: reduce)`.
- Desktop renders at `zoom: .9`; measure in the product.
- `npm test` must pass after every task (baseline 188).
- Commit messages end with the attribution lines your own system reminder gives you.
- Test the UI on a fresh origin you start yourself (`PORT=<free port, not 5174/5190/5191> node tools/dev-server.mjs`); never touch an origin that already holds `localStorage['hq.v5.state']` you did not create.

## Review Focus

1. **The one-second tick redraws the dial** (`home.js tick()` sets `#home-duel` innerHTML every second). With particles, rolling digits and build-in animations this restarts every animation each second. Expected: the dial SVG is replaced only when its inputs change (compare a key string of you/shadow/pace/lit-bar count/rest), and figures update through `roll.js` without rebuilding. Test: Task 2 pins `duelDial` output as a pure function of its inputs (same inputs, same string); Task 4 checks in the browser that a particle's animation is not restarted over 3 s.
2. **Modules switched off** (`modules.shadow`, `modules.mission`, `modules.rank`): no Shadow arc, scoreboard, message, month or week Shadow line; no Mission axis; no Level XP axis; radar keeps at least 3 axes. Test: Task 1 `homeMeasures` with each module off.
3. **Days with no data** (fresh dashboard, yesterday empty, efficacy or mission null, no habits due, month starting on any weekday, today = the 1st or the last day): nothing shows `NaN`, `undefined` or a negative size. Tests in Tasks 1 and 2.
4. **Rest day, day not started, day closed**: hours figure, dial centre and lead read sensibly (rest: no lead, "It's a rest day" line; not started: "starts in ..."; closed: "Your day has ended"). Test: Task 4 helper `dayLeft()` cases.
5. **Theme and War Mode**: XP gradient, window edges, header line, radar and Lock in rim change with `--accent`. Check in Task 3 and Task 4 by switching theme in Settings.

---

### Task 1: Today's measures (engine)

**Files:**
- Modify: `app/js/engine.js` (add after `levelState`)
- Test: `tests/engine.test.mjs`

**Interfaces:**
- Produces: `homeMeasures(date = today()) -> Array<{ key, label, tab, today, yesterday, share, shown, delta }>`
  - `key`: `'habits' | 'tasks' | 'focus' | 'mission' | 'level' | 'efficacy'` in that order; only modules that are on (mission needs `modules.mission`, level needs `modules.rank`).
  - `label`: `'Habits' | 'Tasks today' | 'Focus today' | 'Mission' | 'Level XP today' | 'Efficacy'`; `tab`: `'habits' | 'board' | 'track' | null | null | null`.
  - `today` / `yesterday`: raw numbers (habits = done count, tasks = `tasksDoneOn`, focus = ms, mission = `execScoreFor` or null, level = that day's level total, efficacy = `days[d].efficacy` or null).
  - `share`: 0..1 for the radar. habits done/due (0 if none due), tasks / `settings.targets.tasks`, focus ms / (`targets.hours` h), mission % / 100, level today / max(1, best total of the last 7 days incl. today, from `levelState().days`), efficacy % / 100. Clamp 0..1; null -> 0.
  - `shown`: display string: habits `'3/5'` (done/due), tasks `'2/5'` (done/target), focus `fmtDur(ms)`, mission `'60%'` or `'-'`, level `'+42'` / `'-10'` / `'0'`, efficacy `'80%'` or `'-'`.
  - `delta`: today minus yesterday as a number, or null if either side is null.

- [ ] **Step 1: Write the failing tests** `homeMeasures: six measures in order with everything on`, `homeMeasures: mission and rank off drop their axes`, `homeMeasures: empty dashboard gives zeros and dashes, never NaN`, `homeMeasures: delta is null when yesterday's efficacy is missing`. Build state with `fresh()`; seed a done card for today and yesterday (`doneAt`), a habit done today, `days[T].efficacy = 80`. Assert keys, `shown` strings, `share` within 0..1, `Number.isFinite` on every non-null number.
- [ ] **Step 2: Run** `npm test` and see the four fail (`homeMeasures is not a function`).
- [ ] **Step 3: Implement** `homeMeasures` in `engine.js` using `habitsDue`, `tasksDoneOn`, `focusMsOn`, `execScoreFor`, `levelDay` (yesterday) / `levelState()` (today and the 7-day best), `S().days`. Rest days count like any other day.
- [ ] **Step 4: Run** `npm test`: all pass (188 + 4).
- [ ] **Step 5: Commit** `Engine: today's six measures against yesterday for the Home radar`.

### Task 2: Chart builders (dial, radar, month dots, week columns)

**Files:**
- Modify: `app/js/charts.js` (rewrite `duelDial`, add three builders)
- Create: `tests/charts.test.mjs`

**Interfaces:**
- Produces (all pure, return SVG/HTML strings, Node-safe):
  - `duelDial({ you, shadow, pace, dayFrac, showShadow = true, rest = false, id = 'd' })`: viewBox `0 0 300 250`, centre (150,150), sweep 135° to 405°. 60 bars (0..60), every 5th from r 129 else r 136, to r 149, stroke 4.5 round; lit bars `i <= round(60 * clamp(dayFrac))` in `var(--dial-day, var(--accent))` with glow filter, unlit in `var(--card-3)`. 70 particles seeded (`seed = 7; seed = seed * 16807 % 2147483647`) at r 126..160 across the lit angle, each `<circle>` with inline `--dx --dy`, duration 2.5..5.5 s, negative delay (class `parts`). XP track r 108 w 12 `var(--card-2)`; XP arc class `xparc` `pathLength="1"` stroke `url(#a{id})`, gradient stops `var(--dial-xp, oklch(from var(--accent) l c calc(h - 60)))`, `var(--dial-xp, var(--accent))`, `var(--dial-xp, oklch(from var(--accent) l c calc(h + 70)))` set via `style="stop-color:..."` (a user's own XP colour makes it solid). Keep today's meaning: rest day = solid `var(--info)`, behind the Shadow (shown, not rest) = solid `var(--bad)`; otherwise the gradient. Rival track r 90 w 3, rival arc to `pace`, rival marker line r 94..122 at `shadow`, all in `var(--dial-rival, var(--text-2))`; omitted when `!showShadow`. Scale `max(shadow*1.18, you*1.06, 1)`. No text inside the SVG (the centre is HTML, Task 4). `aria-label` like today's. Keep exporting the same name so `home.js` keeps working until Task 4 (pass `--dial-day/--dial-rival` from wherever `duelDial` currently gets them; read the current function first).
  - `radarChart(measures, { id = 'd' })`: `measures` = Task 1 array. viewBox `0 0 300 272`, centre (150,136), R 96, hub r 27, zero ring `H = 32`: a value v maps to radius `H + (R - H) * clamp(v)`. Guide rings at v = 0, 1/3, 2/3, 1; spokes; labels at 1.2 R (anchor by cos). Closed Catmull-Rom curve as cubic Béziers through the points (copy the mockup's loop), class `rad-you`, fill radial gradient accent 0 -> .4, stroke `var(--accent)` 3 with glow. Hub circle r 27 black with an accent-tinted stroke; text = rounded mean share as `N%`. Fewer than 3 measures: return `''`.
  - `monthDots(board, { xpOf, today })`: `board` = `E.monthBoard(month)`; `xpOf(date)` returns that day's XP (number). Sunday-first grid: leading days of the previous month and trailing days to fill the last week as faint numbers (`.cc.out`); each day `<span class="cc {W|L|R|T|F}" style="--s:{size}px;--i:{index}" title="...">`; size: F (future, v `''`) 4, R 10, W/L/T `round(7 + min(xp,135)/135*13)`; days with v `'-'` (past, unscored) treated as F. Title copy: `"12 Dec: won, 112 XP"`, `"rest day"`, `"today"`.
  - `weekColumns(rows, { showShadow })`: `rows` = 7 `{ d, x, s, v }` as `home.js weekHtml` builds them; returns the `.wk` grid: per day a column with a bar `height: max(2, x/max*100)%` (`--c` by verdict: W `var(--dial-day)`, L `var(--bad)`, T `var(--accent)`, other `var(--card-3)`), the Shadow line at `s/max*100%` when `showShadow`, a value label positioned above `max(x, s)`, `·` for rest/empty, day as `fmtDate(d, { weekday: 'short' })`.

- [ ] **Step 1: Write failing tests** in `tests/charts.test.mjs`:
  - `duelDial is a pure function of its inputs` (two calls, equal strings).
  - `duelDial lights 60 * dayFrac bars and none when dayFrac is negative or NaN`.
  - `duelDial without the Shadow has no rival arc` (no `--dial-rival` in output).
  - `duelDial colours the XP arc for rest and behind` (rest: `var(--info)`; you < pace with the Shadow shown: `var(--bad)`; ahead: the gradient id).
  - `radarChart keeps the curve off the hub`: parse the path's numbers, every on-curve point's distance from (150,136) >= 32 - 0.01 for all-zero measures and <= 96 + 0.01 for all-one.
  - `radarChart returns nothing for fewer than three measures`.
  - `monthDots starts on the right weekday`: for `2026-12` (1st is a Tuesday) the first two cells are `.out` 29 and 30; cell count is a multiple of 7; for a month starting on Sunday there are no leading `.out` cells.
  - `monthDots sizes`: a W day with 135 XP has `--s:20px`, a future day `--s:4px`, never `NaN`.
  - `weekColumns never divides by zero` (all x and s zero: heights finite).
- [ ] **Step 2: Run** `npm test`; new tests fail.
- [ ] **Step 3: Implement** the four builders. Import `fmtDate` from util if needed (check util is Node-safe; charts.js already imports util).
- [ ] **Step 4: Run** `npm test`: all pass.
- [ ] **Step 5: Commit** `Charts: stroked-gauge dial, radar, month dots and week columns`.

### Task 3: Glass neon windows, header line, top-bar pill, Lock in key

**Files:**
- Modify: `app/css/views.css` (Home cards, `.lock-row`), `app/css/app.css` (top bar line, running pill), `app/js/views/home.js` (Lock in key markup only), `app/js/main.js` (only if the pill needs a class hook)

**Interfaces:** none new.

- [ ] **Step 1: Home windows.** `.home .card` (and `.home .hud`-replacement in Task 5) get the glass neon look: background `linear-gradient(180deg, rgb(255 255 255 / .06), transparent 90px), radial-gradient(110% 48px at 50% 100%, color-mix(in srgb, var(--accent) 8%, transparent), transparent), #000`; border `1px solid color-mix(in srgb, var(--accent) 30%, rgb(255 255 255 / .04))`, top border `color-mix(in srgb, var(--accent) 35%, rgb(255 255 255 / .32))`; shadow `inset 0 1px 0 rgb(255 255 255 / .12), inset 0 -1px 0 color-mix(in srgb, var(--accent) 35%, transparent), 0 0 26px -10px color-mix(in srgb, var(--accent) 50%, transparent), 0 24px 48px -24px rgb(0 0 0 / .9)`. `.home-goals` uses `linear-gradient(180deg, rgb(255 255 255 / .035), transparent 60%), #000`. Window titles 600 17px sans.
- [ ] **Step 2: Header.** A 1 px line under the top bar: `linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 60%, transparent) 30%, color-mix(in srgb, oklch(from var(--accent) l c calc(h + 70)) 45%, transparent) 60%, transparent)`. The running-timer pill (built from `main.js` line ~72, `cls: 'run'`): find where it renders; style it as a notch hanging from the header: background `var(--bg)`, `border: 1px solid color-mix(in srgb, var(--accent) 50%, transparent)`, no top border, radius `0 0 16px 16px`, `box-shadow: 0 6px 16px -6px color-mix(in srgb, var(--accent) 45%, transparent)`. It must stay a button that runs `focus.show` (already true; verify).
- [ ] **Step 3: Lock in key.** In `lockHtml()` remove `${icon('zap')} ` and `${icon('lock')} ` from the two labels; nothing else changes. In `views.css` the resting rim (`.lock-row` border-box background) becomes a conic gradient that turns slowly: `conic-gradient(from var(--lk), rgb(255 255 255 / .14) 0 30%, var(--accent) 50%, rgb(255 255 255 / .14) 70%)` with `animation: lk-spin 14s linear infinite`; hover keeps today's `--neon` at 2.6 s. Motion off: no animation (rim rests at 0deg).
- [ ] **Step 4: Check** `npm test` (unchanged count). Serve on a fresh origin, open Home, switch theme in Settings (default and War Mode), screenshot: windows, header line, pill while a timer runs, the key's rim moving. 
- [ ] **Step 5: Commit** `Home: glass neon windows, neon header line, notch pill, Lock in key without icons and a turning rim`.

### Task 4: You vs the Shadow window and rolling numbers

**Files:**
- Create: `app/js/roll.js`
- Modify: `app/js/views/home.js` (`duelHtml`, `statsHtml`, render, mount, tick), `app/css/views.css`
- Test: `tests/engine.test.mjs` or a new `tests/home-calc.test.mjs` for `dayLeft`

**Interfaces:**
- Consumes: `duelDial`, `monthDots` (Task 2).
- Produces:
  - `roll.js`: `rollHtml(key: string, value: string|number) -> string` (`<span class="roll" data-k data-v>value</span>`), `rollIn(root: Element) -> void` (for each `.roll` whose value changed since last seen, build one column of 0-9 per digit, translate from the old digit to the new, 70 ms stagger, `.9s cubic-bezier(.2,.8,.2,1)`; first sight rolls from 0 only during Home's entrance; non-digits shown as is; a visually hidden copy of the value for screen readers; motion off: plain text). Copy the mockup's `roll`/`rollIn` approach.
  - `dayLeft(now, w) -> { figure: string, label: string, title: string }` exported from a DOM-free place (put it in `engine.js` next to `winMinutes`, or a small pure helper module): in day: figure `fmtMins(left)`, label `'left today'`; before start: figure `fmtMins(start - now)`, label `'until your day starts'`; after end: figure `''`, label `'Your day has ended'`.
- [ ] **Step 1: Failing tests** `dayLeft before, during and after the working day` with `w = { start: 540, end: 1260, total: 720 }` at now 480, 600, 1300.
- [ ] **Step 2: Run** `npm test`; fails.
- [ ] **Step 3: Implement** `dayLeft`; run tests; pass.
- [ ] **Step 4: Duel window markup** (keep ids `home-duel`, `home-ops`, `home-stats` where JS needs them):
  - Hours row: 3-column grid (`1fr auto 1fr`) so the figure sits on the centre line; figure mono 24 px in `var(--dial-day)`, label grey 14 px.
  - Dial wrapper with the HTML centre overlay: "XP today" (or "Today" when the Shadow is off), `rollHtml('xp', total)` 54 px mono, sub line `N to beat` / rest line.
  - Scoreboard (shadow on, not rest): hairline above, 30 px below the dial; You (rolling), lead chip ("Ahead +25" / "Behind -12" / "Level"), Shadow pace (rolling). The current pace sentences under the dial go.
  - Shadow message: keep `opsHtml()`/`channel()` and `startTyping`; restyle its container to the mockup's terminal box (accent-tinted border, `#05060A`-like dark from tokens, header row mono 11 px). Read `channel.js` for its classes; do not change its behaviour.
  - Month: header (month name, `need` + "to win", or "Won" / "Out of reach"), `monthDots(E.monthBoard(month), { xpOf: d => (S().game.days[d] || {}).x || (d === today() ? E.dayXP(d) : 0), today })`, legend with the won/lost/rest counts. `monthHtml` in flows.js is no longer called from Home; leave it for its other callers. The month header is a link to the same place `monthHtml(..., { link: true })` linked to.
  - Remove the win streak and the old `mini-stats`.
- [ ] **Step 5: Tick without restarts.** `tick()` rebuilds the dial SVG only when `[you, him, pace, litBars, show, rest].join()` changed (keep the key on the element's dataset); every second it updates the hours figure text and calls `rollIn` on the duel window. Build-in classes apply only while `root.classList.contains('entering')` (Home's existing entrance flag; check main.js for how it is set).
- [ ] **Step 6: Check** in the browser on a fresh origin with a seeded month (use `tools/demo-state.mjs` if it seeds `game.days`): particles keep moving across ticks (screenshot twice 2 s apart, compare), XP rolls after ticking a habit, rest day toggle, Shadow module off in Settings. `npm test` passes.
- [ ] **Step 7: Commit** `Home: duel window with the stroked dial, rolling numbers and the month of dots`.

### Task 5: Today window, goals row and the lower row

**Files:**
- Modify: `app/js/views/home.js` (`goalsHtml` layout, replace `hudHtml` with `todayHtml`, `weekHtml`, `logbookHtml` markup), `app/css/views.css`

**Interfaces:**
- Consumes: `homeMeasures` (Task 1), `radarChart`, `weekColumns` (Task 2), `rollHtml`/`rollIn` (Task 4).

- [ ] **Step 1: Goals row.** Desktop (over 760 px): one row: title, the inputs (each with its x after it), the XP pill, Add goal; inputs flex to share the width. Same actions and `data-fk` values.
- [ ] **Step 2: Today window** (`<section class="card home-today" id="home-today">`): header "Today" with "against yesterday" as quiet meta; body grid `300px 1fr`, gap 32: `radarChart(homeMeasures())` and a 3-column grid of measures: label, `rollHtml('m-'+key, shown)` 26 px mono, delta line `↑ 1 vs yesterday` / `↓ 1 vs yesterday` (good tone up, bad tone down; for focus show the delta with `fmtMins`; `null` delta: no line), chevron + `data-act="nav.go" data-tab` when `tab`. Hairline dividers between items. `hudHtml` and its 15-second refresh go; refresh `#home-today` every 15 s instead (rolling handles the change).
- [ ] **Step 3: Last 7 days**: header KPI `won/played` + "days won" (played = W + L verdicts) with `↑/↓ N vs last week` (same count over the 7 days before), then "Today is still open: N XP ahead/behind/level" (only when the Shadow is on and today is not rest), then `weekColumns(rows, { showShadow })`. Bars grow on entrance only.
- [ ] **Step 4: Logbook** list rows like the mockup (icon, label, value right, hairline between rows); same items, actions and the `N of 4` pill and streak flame.
- [ ] **Step 5: Check** in the browser (desktop): every module off/on combination for shadow, mission, rank; a fresh dashboard with no data; measures roll when a habit is ticked. Measure that the Today grid and the lower row align to the windows above (`getBoundingClientRect`). `npm test` passes.
- [ ] **Step 6: Commit** `Home: Today radar window, goals in one row, column week chart and the logbook list`.

### Task 6: Phone: collapse goals and the duel details

**Files:**
- Modify: `app/js/views/home.js`, `app/css/views.css`

**Interfaces:**
- Produces: localStorage keys `hq.home.goalsOpen` and `hq.home.duelOpen` (`'1'` / `'0'`, absent = closed on phones). Not in `S()`.

- [ ] **Step 1:** At 760 px and below, the goals window shows only its header with a count ("Main goals · 3", count = non-empty goals) and a chevron button (`data-act="home.fold" data-k="goals"`, `aria-expanded`); tapping toggles the inputs. Desktop always open, no chevron.
- [ ] **Step 2:** At 760 px and below, everything in the duel window under the dial (scoreboard, Shadow message, month) sits behind a "Details" toggle (`data-k="duel"`) right under the dial; closed by default.
- [ ] **Step 3:** The fold state survives re-renders and reloads (localStorage), and the 1 s tick never reopens or closes it.
- [ ] **Step 4: Check** what you can: Chrome here cannot resize to phone width, so check the logic with the media query forced in DevTools-free ways (e.g. temporarily read the class toggling in JS) and say plainly that the phone layout is for Kamalesh's phone pass. `npm test` passes.
- [ ] **Step 5: Commit** `Home on phones: goals and the duel details fold away so the dial and Lock in come first`.

### Task 7: Focus view and Pomodoro session look

**Files:**
- Modify: `app/js/flows.js` (`renderFocus` markup only), `app/css/app.css` (`#focus`, `.focus-*`), `app/css/views.css` (session surfaces if they live there), `app/js/session-view.js` only for class hooks if needed

**Interfaces:** keep every id and `data-act` (`focus-timer`, `focus-mult`, `focus-hint`, `focus-stop`, `focus-hide`, `focus.sub`, `focus.done`, `focus.stop`, `focus.hide`).

- [ ] **Step 1: Lock in focus view.** Overlay: `background: rgb(4 5 8 / .9)` with `backdrop-filter: blur(10px)` over the app; eyebrow (activity), task title 18-20 px, the timer mono 600 `clamp(64px, 14vw, 120px)` with `text-shadow: 0 0 40px var(--accent-glow)`, the combo line under it (`E.dayScore(today()).combo`: `1.2× · 2 in a row`, or just `1.0×`) in `var(--good)` when above 1. Estimate and multiplier row, hint, subtasks and Mark task as done stay. Stop = tinted red button (`color-mix(in srgb, var(--bad) 12%, transparent)` fill, `var(--bad)` 45% border), Hide = tinted neutral. No solid colour buttons.
- [ ] **Step 2: Pomodoro session.** Same overlay background, the same timer type and glow inside its ring, panels as glass neon surfaces (Task 3 recipe), Stop/Hide buttons as above. Layout, rings, Up next, This cycle and every control stay exactly as they are.
- [ ] **Step 3: Check** on a fresh origin: Lock in from Home opens the view at once; stop is locked for `lockSecs`; Mark task as done works; Hide keeps the timer and the top-bar pill reopens it; start a Pomodoro session and compare against before (screenshots) to confirm nothing moved. `npm test` passes.
- [ ] **Step 4: Commit** `Focus view and Pomodoro session take the neon look`.

### Task 8: Whole-branch review and his review copy

- [ ] Run a final code review of all commits since the plan's first commit (superpowers:requesting-code-review), fix every finding, `npm test`.
- [ ] Serve for Kamalesh on a fresh origin (not :5190, which holds his review data, unless he asks) and update the vault `current-status.md` with what shipped, commit hashes from `git log`, and what was not checked (phone widths).
