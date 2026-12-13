# Home redesign: the neon Home from the design pass

Date: 2026-12-13. Approved by Kamalesh on the mockup ("Ok perfect. Let's go ahead and edit the product with this design").

## Intent

Home is the screen he opens all day. The design pass produced a Home he likes: black glass windows with a neon edge, a stroked-gauge dial, rolling numbers, charts that build themselves, a radar of the day, and a month of dots. This change builds that Home in the product, on real data, following the user's theme.

Visual reference: `.superpowers/brainstorm/1465-1797176629/content/home-v4.html` in the worktree (gitignored; serve with the brainstorm companion or open the file). It hardcodes data and colours; the product must not. Vault context: `Projects/Personal Dashboard/current-status.md` (the "Decided 2026-12-13" rounds), `hyper-charts-inspiration.md`, `alien-pixels-research.md`.

## Goals

1. **Windows (Home cards): glass neon.** Black body, a soft white sheen in the top 90 px, a faint accent glow at the base (8%, 48 px), a neon hairline border (accent 30%, top edge brighter), inner top highlight, faint outer accent glow, dark drop shadow. The short Main goals bar gets a shallower sheen so it stays as dark as the others. Every colour comes from `--accent`.
2. **Header:** a neon gradient hairline under the top bar (accent to a pink derived from the accent, fading at both ends). The running-timer pill in the top bar (the "notch") blends with the header: same background as the bar, accent edge, no top border, rounded bottom. Clicking it opens the focus view (it already runs `focus.show`).
3. **Main goals:** one row on desktop: title, the goal inputs with their remove buttons, the XP pill, Add goal. Behaviour unchanged.
4. **You vs the Shadow window:**
   - Hours left: one figure on the window's centre line, mono 24 px in the dial's day colour, with "left today" beside it in grey. The other day states keep their wording (not started: "starts in 1h 10m"; closed: "Your day has ended"). "% of the day" is dropped.
   - Dial (`duelDial` in `charts.js`): stroked gauge of 60 bars over the 270 degree sweep, every 5th bar longer (hour marks), lit bars = the share of the working day gone, in the day colour with a glow; about 70 seeded particles drifting and twinkling round the lit bars; XP arc 12 px with a three-stop gradient derived from `--accent` (hue minus 60, accent, hue plus 70, via `oklch(from var(--accent) l c calc(h ...))`), so it changes with the theme and War Mode; rival arc and the rival's end-of-day marker in the rival colour. Dial colours for day and rival come from the user's dial settings as today. No 3D or grooves.
   - Centre: "XP today", the score (54 px mono, rolling), "N to beat" (or the rest-day line).
   - Scoreboard under a hairline 30 px below the dial: You, the lead ("Ahead +25", "Behind -12", "Level"), Shadow pace; figures roll.
   - Shadow message: the existing Ops channel (`channel()` + `startTyping`, expandable log), styled as the mockup's terminal box. Do not replace it with static markup.
   - Month: the "customised calendar" from the Hyper Charts Figma, Home only (`monthHtml` in flows.js has other callers; leave it as is). Sunday-first grid with weekday initials, one dot per day: won = glowing day-colour dot sized by that day's XP, lost = dim red dot sized by XP, rest = hollow ring, today = accent ring, days ahead = tiny dot, days outside the month = faint numbers. Header: month name and "N to win" (or "Won", or out of reach). Legend: won, lost, rest counts. No size note. No win streak.
5. **Mission and Lock in window:** mission unchanged. The Lock in key loses the lock and lightning icons; label stays `lockLabel()` and the running label stays `E.label(running) · timer`. Everything else (mode switch, presets, combo, Top tasks, quick add) unchanged.
6. **Today window** replaces the HUD row. Left: radar of six measures (Catmull-Rom closed curve, accent fill fading in from the centre, accent stroke with glow, three guide rings, six spokes and labels). Values start on a ring just outside the hub (hub radius 27, zero ring 32 in a 96 radius), so 0 sits close to the percentage circle without touching it. Hub shows the average share as a percentage. Right: 3 by 2 grid of the six numbers, each with "vs yesterday" (up good, down bad; arrow plus text, not colour alone); the ones with a tab are buttons to it.
   Measures (today against yesterday, all from existing data):
   - Habits: done of due today (`habitsDue`, history). Share = done / due.
   - Tasks today: `tasksDoneOn(t)` of `settings.targets.tasks`.
   - Focus today: `focusMsOn(t)` against `settings.targets.hours`.
   - Mission: `execScoreFor(t)` (null shows "-", share 0).
   - Level XP today: `levelState().today.total` for today; for yesterday and the share use the same figure for those days (find or add a pure engine function with a test). Share = today / best of the last 7 days (min 1).
   - Efficacy: `days[t].efficacy` (null shows "-").
   Dropped from Home on purpose: Level XP strip, Execution cell, Time to first block, Win streak (they live in the top bar, Track, Calendar and Review).
   Hidden measures follow the modules: no mission module, no Mission axis; no rank module, no Level XP axis (radar then has fewer axes; keep at least 3).
7. **Lower row:** Logbook (same items and actions), Last 7 days as the "column with data labels" chart (rectangular gradient bars, value labels above max(bar, shadow line), the Shadow line kept, sentence-case days, hairline column dividers, header "N/M days won" + "vs last week" + "Today is still open: N XP ahead/behind"), Deadlines (same data).
8. **Motion:** rolling digits for the XP, You, Shadow, lead, the six numbers and the week figure; on Home's first entry only: dial bars fade in one by one, week bars grow, labels fade, radar scales in, calendar dots pop in. All motion off when `fx.motion()` is off or `prefers-reduced-motion` is set; numbers then just show.
9. **Focus view (Lock in) and Pomodoro session window:** visual alignment with the mockup's focus view: dark blurred overlay, task title, a large mono timer with an accent glow, the combo line ("1.2× · 2 in a row"), Hide and Stop as tinted buttons (Stop tinted red). Every existing behaviour and id stays (`focus-timer`, `focus-mult`, `focus-hint`, `focus-stop`, `focus-hide`, subtasks, Mark task as done, the stop lock). The Pomodoro session keeps its whole layout and features (three columns, rings, Up next, This cycle); only its surfaces, timer type and buttons align.
10. **Phone (up to 760 px):** Main goals collapse to their title row (with a count, e.g. "Main goals · 3") so the dial is on screen at once; the part of the duel window below the dial (scoreboard, Shadow message, month) collapses behind a "Details" toggle, so Today's mission and Lock in are reached with little scrolling. Open or closed is remembered per device in localStorage (not in the synced state).

## Non-goals

Other tabs, the sidebar, onboarding, the light theme. No new dependencies. No change to scoring, sync or stored facts (except the per-device collapse keys in localStorage).

## Constraints

- House rules in the vault `agent-briefing.md`: plain ES modules, no build, pure logic in DOM-free modules with Node tests, the lost-edits rule, UK English, no em dashes, spoken copy, no explanatory captions.
- Desktop runs at `zoom: .9`; measure in the product, not from mockup numbers.
- Modules off (shadow, mission, rank), rest day, no mission, no tasks, day not started or closed: every state must still render sensibly.
- Baseline 188 tests must keep passing; new pure functions get tests.

## Approaches

1. **Restyle in place (chosen).** Keep home.js's sections and data, swap markup and CSS section by section, rewrite `duelDial`, add pure builders for the radar, month dots and week chart. Keeps every behaviour; least risk.
2. Port the mockup's markup wholesale and rewire data. Rejected: the mockup has no logic, so every behaviour would have to be rebuilt and re-tested.
3. A new Home module next to the old one behind a setting. Rejected: two Homes to maintain for no user benefit.

## Left to the builder

Exact class names, how rolling digits are implemented (keep it small, reusable from `fx.js` or a tiny module), where the per-device collapse helper lives.
