# Review tab: the orb asks, you answer (design)

Status: design for his approval. No code written. Research: vault `Projects\Personal Dashboard\review-research.md`. Look: alien-pixels. Registers read: home-edit-register (the Review tab was excluded from the all-tabs restyle on purpose; this spec is that restyle).

## 1. Intent and why

His words: "Research good review boards and edit it to fit the theme making it easy to fill, decluttered, perhaps more like the orb asking you questions one by one." And: "All three [daily, weekly, half-year] but also a way for me to manually enter them as well. So do fix layout. Look at actual review dashboards people use and see what we can add or change."

Why: today the Review tab is five windows on one scroll (week numbers, a rating card, a journal form, a half-year card with 13 fields, records). Nothing says what is due, the weekly numbers are a rolling 7 days while the ratings belong to an ISO week, and the night debrief is a separate modal that writes the same journal. It reads as a form to maintain, not a habit to keep.

## 2. Goals / Non-goals / Anti-goals

Goals
- One calm Review tab that shows first what is due now (today's close or this week's review) and starts it in one tap.
- The orb asks one question at a time, says the dashboard's numbers first, and every answer saves as it is given (resume any time).
- A manual form for the same questions in one window, for any date, week or half (backfill included).
- Day (2 min, 4 to 5 questions), week (about 10 min, 6 steps), half-year (keeps its four methods).
- Past reviews readable and searchable; each new review shows what the last one said.
- Old data keeps working with no migration step.

Non-goals
- No AI model call. The orb's sentences are scripted from real state (like `assistant.js`).
- No new XP rule beyond today's (journal entry counts for the logbook; nothing is paid for a high rating).
- No changes to Records (service record, personal records, campaign history) beyond moving them lower.

Anti-goals
- No explanatory captions under things. No emoji, no em dashes, no product name. Tinted buttons only. No glow beyond the house tokens.
- No streak guilt. A missed review is never scolded; the orb offers it once a day.
- No more than one figure and one chart per window.

## 3. What exists today

State (`store.js`): `journal[date] = {w, l, f, e, sm}` (merged per day, whole object); `weekRatings[isoWeek] = {category: 1..5, _note}` (categories from `settings.ratings`); `halfReviews['2026-H2'] = {ratings:{area:1..5}, wins, learn, plan, more, less, next, dir, at}` (last `at` wins, `merge.js`). Note: the brief says `ratings`; the real key is `weekRatings`.
Logic in `views/review.js` (a view; cannot be tested in Node): `weekKey`, `halfOf/halfRange/halfShift/halfStats/halfDue`, `weekStats` (rolling last 7 days), `reportText`, `halfText`. The night debrief `openDebrief` (flows.js) writes `journal[today]` plus tomorrow's mission and social minutes, and notify.js auto-opens it at `E.debriefMin()` (day end minus 30 min) once per day (`game.notif.debrief`).
Logbook XP: `E.logbook(date).journal` is true when w, l or f is non-empty, paid for being written, never for the value. Skipping every question therefore earns nothing; this stays.
Orb: header orb in every `openModal({say})` window types its sentence in (`typeIn`) and the orb "speaks" (`Orb.speak`); the orb flies from the top bar into the first window (`flyIn`). The island is Home only; off Home a message waits for the orb click.

## 4. Approaches

A. Island-grown. The question lives in the island. Cheap, but the island is Home only, 280 to 720 px wide, built for one sentence; a text answer, a five-row rating and dots do not fit, and it hides on scroll.
B. A one-question window built on `openModal` (orb header, typed question, answer, dots, Back/Skip/Next). Reuses the orb flight, the typing, the black neon window, focus handling, Escape. On phones it fills the screen. Works on every tab. Needs one small helper to retype the header line per step.
C. A separate full-page "review mode" route. Most room, most new code, leaves the tab context, needs its own back handling.

Pick: B, plus a single definition list that also renders the manual form (section 6). It is the least new code, keeps the house look, and "the orb asks" is literally the existing modal orb speaking. C can follow later if the half-year deserves a bigger stage.

## 5. The design

### 5.1 The tab, top to bottom (phone first, one column; desktop is two columns from 1100 px)

```
Review                                   [ Day | Week | Half-year ]   (sliding switch, house segslide)

+------------------------------------------------------------+
| (orb)  It is Sunday. Your week is ready to close.          |
|        It takes about ten minutes.                         |
|                                                            |
|   [ Start with the orb ]        [ Fill it in myself ]      |
+------------------------------------------------------------+      <- "Due" window; when nothing is due
                                                                       it reads "Your week is done." + [Open it]
+----------------------------+  +----------------------------+
| This week                  |  | Your week, day by day      |
|  4h 10m   +35m on last wk  |  |  ||  |||  ||||  ...        |      <- the one figure and the one chart
|  tasks 23  habits 86%      |  |  7 gradient bars Mon-Sun   |
|  Shadow 4-2  sleep 7.1h    |  |                            |
+----------------------------+  +----------------------------+
+------------------------------------------------------------+
| What you wrote                                [Edit] [Copy] |
|  Best part: ...    Got in the way: ...    Next week: ...    |
|  ratings: 5 small dot rows with last week's mark ringed     |
+------------------------------------------------------------+
Past weeks   2026-W49  4 of 5 tracked  "..." > (list, newest first, tap to read)
Archive: Journal (search, export) and Records (existing, collapsed headers)
```
- The switch picks the scale; the due window always shows the most urgent due review first (day after the debrief time, Sunday for the week, half-year when `halfDue`) whatever the switch says, as a quiet pill "Due" on that tab.
- Numbers window: derived, never stored. Lead figure = deep focus for the period (mono, rolling digits), delta against the period before in green/red, small row of the other figures in the existing `.telemetry` style. The chart is the house gradient bars (`charts.js`): 7 days for week; for the day the chart is today's sessions as a strip (reuse Track's day strip if cheap, else no chart for the day). Half-year: bars per month (already computed in `halfStats.months`).
- The week is the ISO week to date (Monday to Sunday), replacing today's rolling 7 days, so ratings and numbers cover the same days. On a Monday morning the tab shows last week as "due" until Monday noon, then the new week.
- "What you wrote" reads the answers back (empty answers hidden; empty window shows the due prompt instead). Edit opens the manual form for that period.
- Past list: day = existing journal list (search, export kept); week = one row per ISO week with 5 mini rating dots, the "next week's one thing" and whether it was done; half = existing nav (left/right) kept.
- Records and Journal archive move to the bottom; their content is unchanged.

### 5.2 The orb flow (one window, one question at a time)

Opened by "Start with the orb", by the island's "Start it", by `review.start` from anywhere (also the old `debrief.open` for the day; see 5.7). Window: black neon, mono title through `.wt`, orb header left.

```
(orb)  You locked in 4 hours and 10 minutes this week.      <- types in, the orb speaks (the numbers beat)
       What was the best part of it?                         <- the question beat, types in after the numbers
+------------------------------------------------------+
| [ answer, 3 lines, grows ]                           |
+------------------------------------------------------+
 This week you wrote on Tuesday: "Shipped the proposal." <- one recall line, only when it exists (tap to paste)
 o o O o o o                          [Back] [Skip] [Next]
```
- Progress: dots (filled done, ring current), no "3 of 6" text. Dots are buttons that jump back to a step (steps already seen only).
- Header copy has two beats: the numbers sentence (only on steps that have one), then the question. Each is one or two short spoken sentences. The orb speaks once per beat.
- Answer types: text (textarea, Enter adds a line, Ctrl+Enter or Next advances; on phones Next is pinned above the keyboard, safe-area aware); one-tap number 1 to 5 (the `.rate big` buttons; last review's mark ringed `.was`); several ratings on one screen (the weekly check-in categories; the half-year wheel); yes / partly / no (tinted segmented). Number steps advance on tap after 250 ms unless he taps again to change.
- Skip leaves the field untouched and moves on. Back keeps what he typed. Next on an empty text answer is the same as Skip. Escape or the close button closes at once; nothing is lost (everything saved on step change and on input blur, 400 ms debounce while typing).
- Resume: opening a review that is partly answered starts at the first unanswered step, and the orb says "Welcome back. We were on the third question."
- Last step: the orb gives one closing sentence and the window shows the answers read back with [Copy as text] and [Done]. Day: "That is the day closed. See you tomorrow." Week: "Week done. Next week, your one thing is {one}." Half: "That is the half done. It is saved, and I will show it again when the next half closes."
- Motion off: no typing, no flight (existing `fx.motion()` handling).
- Accessibility: the window is `role=dialog`, the question is the label of the field, the sentence is whole in a `.sr` span (as `typeIn` does), dots have `aria-label` and `aria-current`.

### 5.3 The questions and the orb's lines

Numbers come from the engine for the period. Spoken durations use words: "4 hours and 10 minutes". All lines in his style, second person, full sentences. If a number is missing the beat is skipped, never "n/a".

Day (about 2 minutes; 4 base steps, 2 conditional)
1. Beat: "You locked in {2 hours and 10 minutes} today and finished {five} tasks. {You beat the Shadow by 12 XP. | The Shadow was 8 XP ahead.}" Question: "How much energy did you have today, out of five?" -> `journal[d].e`
2. "What went right today?" -> `w`
3. "What went wrong?" -> `l`
4. "What is the one fix for tomorrow?" -> `f`
- Conditional first step, only if yesterday has `f` and no `fd` yet: "Yesterday you said: {f}. Did you do it?" yes / no -> `journal[yesterday].fd` (1 or 0). (cuttable)
- Conditional last steps, only when the mission module is on (as the debrief today): "What is tomorrow's one critical objective?" -> mission `c` (same write as the debrief); and, if `social` XP is on, "How many minutes did social media take today?" -> `sm`. These reuse the debrief's code; the debrief remains the manual form (5.4).

Week (Sunday; about 10 minutes; 6 steps, the first conditional)
1. (only if last week has `_one`) Beat: "Last week you said your one thing was {one}." Question: "Did it happen?" yes / partly / no -> previous week's `_done` ('yes' | 'part' | 'no').
2. Beat: "You locked in {4 hours and 10 minutes}, {35 minutes more than last week}. You kept {86} percent of your habits and finished {23} tasks." Question: "Rate each part of your week out of five." One screen with the user's `settings.ratings` rows, last week's mark ringed. -> `weekRatings[key][category]`
3. Beat (only if the days have journal entries): "Your daily notes name {the Tuesday proposal} as a high point." (the longest `w` of the week, clipped, never invented) Question: "What was the best part of your week?" -> `_w`
4. "What got in the way?" -> `_l`
5. "What got pushed, and which day does it go to next week?" -> `_note` (existing field and meaning)
6. "What is the one thing that matters most next week?" -> `_one`
Below step 3 and 4 a collapsed "Your days" list shows that week's journal lines (Ali Abdaal's walk through the days), tap one to paste it.

Half-year (when `halfDue`; 8 steps, autosaved, any length of sitting; keeps HALF_QS/HALF_AREAS and all four methods)
1. Beat: "Since {1 January} you locked in {412 hours}, won {104} days to the Shadow's {61} and kept {78} percent of your habits. Your best month was {March}." Question: "Rate each area of your life out of five." Wheel of Life, last half's mark ringed. -> `ratings`
2. After Action Review: "What did you set out to do, what actually happened, and why do they differ?" -> `plan`
3. "What are the wins worth remembering?" -> `wins`
4. "What do you know now that you did not six months ago?" -> `learn`
5. Past Year Review: "What gave you energy? What should you do more of?" -> `more`
6. "What drained you? What should you do less of, or stop?" -> `less`
7. "What are the few things that matter most in the next six months? Three at most." -> `next`
8. Direction check: "Is this still the direction you want? What changes?" -> `dir`
The existing long labels stay as the field labels in the manual form (section 5.4); the orb uses the short spoken versions above.

### 5.4 The manual form (same questions, one window, any period)

- Opened by "Fill it in myself", by Edit on a read-back, or from the past lists. A wide `openModal` (house window), title in `.wt`: "Close the day", "Weekly review", "Half-year review".
- Header carries a period picker: day = date input with chevrons (max today); week = chevrons over ISO weeks showing the date range "7 to 13 December"; half = the existing chevrons. This is how he backfills.
- Body: the numbers as a `.telemetry` row (read-only), then every question as a labelled field in one column (two columns on desktop for the short ones), in the same order as the flow. Rating questions use the `.rate` buttons. Fields write on change like `half.text` does today, plus an explicit [Done]; no Save-gate, so closing never loses text.
- The daily manual form is the existing "Close the day" window kept and extended with the same fields (it already has w, l, f, e, sm, objectives, tomorrow's mission). No second daily form is built.
- One definition list drives the flow and the form (5.6), so the two cannot drift and a new question is one line.

### 5.5 Reading back

- Day: the existing entry window (`openEntry`) stays; add the `fd` result and a "Edit" that opens the manual form on that date.
- Week: a window like `openEntry` for a week: the week's numbers recomputed, ratings with the previous week's marks ringed, the five written answers, and the days' journal lines; older/newer buttons.
- Half: the existing card becomes the read-back plus nav; Copy as text kept (`halfText`).
- Rating trend: one chart in the Week read-back, the last 8 weeks of each category as thin gradient lines (house line style), tap a category to isolate it. This is the "worth reading later" piece.
- In the flow, the recall line (above) is the second reading-back device; the first is the "last review said" beat in step 1 of the weekly.

### 5.6 Data and engine

Stored (facts only; all numbers derived):
- `journal[date]`: unchanged fields; add `fd` (1 yes, 0 no) on the day the fix was made. No new top-level key; merge unchanged (whole day, primary wins).
- `weekRatings[isoWeek]`: unchanged; add underscore fields `_w` (best part), `_l` (in the way), `_one` (one thing next week), `_done` ('yes'|'part'|'no', written on the week the `_one` belongs to), existing `_note`. Category names that start with an underscore are rejected in Settings (`set.ratings`) so they cannot collide. Merge unchanged (whole week, primary wins); add the same `at` last-write-wins as `halfReviews` only if the two-device test fails (see tests).
- `halfReviews`: unchanged. `at` already stamps.
- `settings.review = { weekDay: 0, weekAt: '18:00', dayAt: null /* null = the debrief time */, island: true }` for when it prompts. New in `settings`; defaults in `store.js` default state, `merge` takes the primary's settings as today.
- `game.notif.review = { day: 'YYYY-MM-DD', week: 'YYYY-Www', half: 'YYYY-Hn' }`: the last period the orb has offered, so it offers each once (island message), same pattern as `notif.debrief`.
Migration: none. Every old field keeps its name and meaning; old weeks and halves read back as before; the new fields are absent and treated as empty.

New DOM-free module `app/js/reviewcalc.js` (tested in Node; the view cannot be):
- `weekKey(date)`, `weekRange(key)`, `weekShift`, and the `half*` helpers moved here from the view, same behaviour (pin with a test comparing to today's outputs).
- `REVIEWS = { day: [...], week: [...], half: [...] }`: question defs `{ k, kind: 'text'|'rate'|'rates'|'choice'|'num', label, say, ph?, store: (st, key) => path, when?: facts => bool }`.
- `periodStats(scale, key, st, E)` -> the numbers (week now ISO to date; replaces `weekStats`; half = `halfStats`).
- `narrate(scale, key, stats, prev, name)` -> the beat sentences; `answerOf(st, scale, key, q)`, `setAnswer(st, scale, key, q, value)` (writes the field, returns what changed; the caller does `touch/save`), `isComplete`, `firstOpenStep`.
- `dueReviews(st, nowTs)` -> `{ day, week, half }` booleans from `settings.review`, `notif.review` and what is written.
- `weekRatingTrend(st, n)` for the chart.
Engine: `E.focusMsOn`, `tasksDoneOn`, `habitsDue`, `efficiencyOn`, `game.days` already give everything; `periodStats` calls them (as `weekStats` does).

### 5.7 Ties to XP, the Shadow, the orb and island, Home

- XP: unchanged. `E.logbook(date).journal` stays true when w, l or f is written, through either door; answering via the orb counts the same. A completed day review does not pay more.
- Shadow: the day beat quotes `game.days[d]` (won/lost, XP vs `shadowXP`) and the weekly the W-L tally; nothing is written back.
- Island and orb: `assistant.js` gets a review message at the head of the list when due: "It is 21:30. Want to close the day? It takes two minutes." / "It is Sunday evening. Ready for your weekly review? It takes about ten minutes." / "Your half-year review is open. Do you want to start it now?" with the button "Start it" (message field `review: 'day'|'week'|'half'` next to `card`; `island.go` runs `review.start`). Offered once per period (`notif.review`); dismissed means not again until the next period; the Review tab's Due window and the nav badge stay. Off Home it waits for the orb click as today.
- notify.js: the OS notification at the debrief time stays (reuse text). The auto-opened modal changes: today `runAction('debrief.open')` forces a window open; recommend replacing that with the island message above (his Home is calm, nothing pops over his work). See open question 2.
- Home: no new window. The Logbook already shows the journal tick.
- Deep links: `review.start {scale, key?}` is the one action; `debrief.open` keeps working (opens the day flow), so existing callers do not change.

### 5.8 Look (alien-pixels)
Black neon windows; the orb header; the flow window uses the Home window style with `.wt` title; text field dark with an accent hairline on focus; rating buttons are the existing `.rate` (tinted, no solid blocks); dots are 8 px, lit with the accent, no glow beyond `--glow-r`; bars and lines are the Home chart language (gradient from bright top to the base); figures mono with rolling digits; labels sans; colour only in data (won green, lost `#FF3B4E`, ratings in the accent). No explanatory captions anywhere; the only text under things is data that changes.

## 6. Edge cases
- A day boundary set late (day offset): "today" and the week use `today()`, not the calendar day; Sunday 01:00 with a late day end still belongs to Saturday's day.
- Weeks that straddle a year (ISO 2026-W53) and DST: use the existing `weekKey`; keep a test.
- No data (new user): beats are skipped, the first question is the orb's opener "This is your first week, so there are no numbers yet. What went well?"; ratings screen works with no last marks.
- Review settings changed after answers: `settings.ratings` renamed mid-week: old marks keep their old names; the read-back lists answered names plus current ones.
- Another device edits while the window is open: write by key into `S()` at the moment of writing (the lost-edits rule), never keep a reference; resume reads fresh state.
- Two devices write the same week: whole-week object, primary wins; the test in 5.6 decides if `at` is needed.
- Backfill for a date before `profile.createdAt` or a future date: blocked (future) or allowed (past).
- Rest day: the day beat omits Shadow and habits (as `E.isRest` does).
- Campaign mode (task 61) may add rules; the review must not be blockable by them.
- Half-year `halfDue` and the default key (`halfDefault`) are kept as is.
- Reduced motion, screen readers, keyboard-only: covered in 5.2.
- Phones: the keyboard covers the Next button unless it is pinned; the Chrome tool here cannot test phone widths, so the real-phone pass is his.

## 7. What is left to the builder
- Exact copy polish within the rules (the lines above are the first draft).
- The day's chart (a strip of today's sessions) is optional; skip if it needs new drawing code.
- The `typeIn` helper must be exported or a `retype(form, text)` added in `ui.js`; keep `openModal`'s behaviour unchanged for every other caller (the shared-helper lesson).
- A test per `reviewcalc` function, a migration test that loads an old state (no new fields) and renders every scale, a merge test for new week fields, and a notify test that the auto-open modal is gone if question 2 is answered yes.
- CSS for the dots, the pinned Next bar and the two-column desktop; reuse tokens, add none.
- Settings: a small "Reviews" section for weekday, time and the island on/off (use the existing sliding-switch rows).

## 8. Open questions for him (most important first)
1. The daily review: should the orb flow replace the "Close the day" window as the way the night debrief opens (the old window stays as the manual form)? Recommended: yes, one daily review with two ways to fill it; otherwise there would be two daily forms.
2. At the debrief time should the dashboard still pop a window open by itself, or should the orb offer it on Home (message with "Start it") and the tab? Recommended: the orb offers it; no auto window (the OS notification stays).
3. Weekly review day and time: Sunday at 18:00 in the app's day, changeable in Settings? Recommended: yes; and the review stays available until Monday noon, then the week is closed (still editable by hand).
4. The weekly "one thing" question and the "did it happen" follow-up: keep them (the After Action Review idea)? Recommended: yes, they are the strongest part of the research; drop only if six steps feels too long.
5. Half-year: eight steps with autosave and resume, is that the right amount for twenty minutes, or do you want the four methods as four screens with several fields each? Recommended: eight single-question steps.
6. Should Records (service record, personal records, campaign history) stay on the Review tab at the bottom, or move to Track or Level? Recommended: stay at the bottom, collapsed, until the Level window gets its own redesign.
