# Review tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Review tab so the orb asks the day, week and half-year reviews one question at a time (with a manual form for any period), add the four small Remente ideas, a Notes window, a look-up-a-day date control with a full Day log window, and a faint particle field behind the orb's question.

**Architecture:** All logic lives in a new DOM-free module `app/js/reviewcalc.js` (period keys, question definitions, answers, numbers, spoken beats, due logic, the day log), tested in Node. One question list (`REVIEWS`) drives both the orb flow window and the manual form, both in a new view module `app/js/views/reviewflow.js` built on `openModal`. `app/js/views/review.js` becomes the tab (switch, due window, numbers, chart, read-back, past list, archive folds) plus the Day log and Week read-back windows.

**Tech Stack:** Plain ES modules in `app/js/`, no build, no new dependencies. Node `node --test`. SVG string charts in `charts.js`. Canvas focus field in `focusfield.js`.

**Spec:** `docs/superpowers/specs/2026-12-15-review-tab-design.md` (approved). Look: `.superpowers/brainstorm/batch7/review-v1.html` (open it from the worktree in your own tab). Additions in this plan come from the brief `.superpowers/sdd/2026-12-16-batch8/task-76-review-plan-brief.md`, the Remente report `task-72-report.md` (vault `remente-research.md`) and the Notes brief `task-73-notes-brief.md`.

**Open questions (spec section 8), all adopted as the spec recommends:**
1. The orb flow replaces "Close the day" as the way the night debrief opens; the "Close the day" window stays as the day's manual form.
2. No window pops open by itself at the debrief time. The orb offers the review in the island ("Start it") and the tab shows it as due; the OS notification stays.
3. Weekly review on Sunday at 18:00 in the app's day, changeable in Settings; it stays due until Monday 12:00, then that week is closed (still editable by hand).
4. The weekly "one thing" question and the next week's "Did it happen?" stay.
5. Half-year: eight single-question steps with autosave and resume.
6. Records stay on the Review tab at the bottom, folded.

## Global Constraints

- Work only in `D:\Claude Projects\Personal Dashboard (product)`, branch `product`. Never push, deploy, or touch `main`. Stage only your own files (`git add <paths>`, never `-A` or `.`); if `index.lock` exists wait and retry. `app/js/assistant.js` and `app/js/island.js` may hold another agent's uncommitted hunks: run `git diff` on them first and stage only your hunks (`git add -p`).
- Context lookup first (common.md): run the graph queries each task lists, from the worktree, before grepping or reading. The graph lags the newest commits (task 73's notes code is not in it): confirm every name with grep before you edit.
- Plain ES modules, no new dependencies, no new CSS tokens (reuse `--accent`, `--good`, `--bad`, `--warn`, `--line`, `--line-2`, `--text-*`, `--glow-r`, `--glow-s`, `--glow-low`, `--wt-font`, `--font-mono`, `--font-sans`). New CSS classes use the prefix `rvw-` (`rv-key` already exists for the rival key).
- Store facts, derive numbers. Write by key into `S()` at the moment of writing; never keep a reference to `S()` or an entry across a timer, a dialog or a callback (the lost-edits rule). `save()` after a user answer; `saveQuiet()` for the island's offered stamp.
- Copy: spoken full sentences, second person, UK English, no em dashes, no emoji, never the product name, no explanatory captions under things. Every user-facing line is written out in this plan; use it exactly.
- Look: alien-pixels and the home edit register. Black neon windows (the Home `.card`), tinted buttons only, glows hug their edge, mono figures with rolling digits, sans labels, colour only in data (won `var(--good)`, lost `#FF3B4E`, ratings in the accent). Every `openModal` window keeps the register's header: the orb inside the header, the title in `.wt` styled like a card title. Where the mockup's flow header shows a small uppercase "WEEKLY REVIEW" line, the register wins: the title is the `.wt` window title.
- Motion: `fx.motion() === 'off'` (and `:root[data-motion="off"]`) gives no typing, no flight, no step animation; canvas loops draw one still frame.
- Tests: record the `node --test` count when you start a task (261 at plan time, more after task 73); it must be that count plus your new tests, all passing, after every task.
- BROWSER TABS (two agents broke this; applies to every browser step): the user's tabs are 460762744 (localhost:6731), 460762747, 460762748, 460762749 (127.0.0.1:6720). Never pass those ids to any browser tool, and never call `navigate` without a tabId. Your first browser call is `tabs_create_mcp`; use only the tab id it returns, and close it with `tabs_close_mcp` when done. Ports 6731 and 6720 are his; start your own server with `PORT=<free port 6750-6799> node tools/dev-server.mjs` and stop it when done.
- Demo data recipe for every browser check: on your server's page run `const j = await fetch('/t60-tmp.json').then(r => r.json()); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); localStorage.setItem('hq.v5.state', JSON.stringify(j.state || j)); location.reload()`, then hard reload after every edit. Modules import in the page with `await import(new URL('js/<file>.js', location.href).href)`. The page is drawn at CSS zoom 0.9: divide `getBoundingClientRect` values by `fx.zoom()` for any fixed overlay.
- Commit message per task ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A manual or older save wiping the new journal fields: the "Close the day" form and every other journal writer must keep `m`, `g`, `fd` and any unknown field; emptying a field deletes only that key. Test in Task 2 (`setAnswer` keeps siblings) and Task 6 (form writes go through `setAnswer`).
2. Underscore keys leaking into rating code: `_w`, `_l`, `_note`, `_one`, `_done`, `_wheel` (object), `_gs` (object) must never be read as a category rating (past-week dots, trend, copy text, ringed marks). Test in Task 3 (`weekRatingAvg`, `weekRatingTrend` ignore them) and Task 2 (`set.ratings` drops names starting with `_`).
3. A late day end: at 01:30 with the day window ending at 02:00, "today" is still yesterday's date for the day review, the week key and the Monday-noon rule. Test in Task 4 (`dueReviews` with an explicit `{ date, min }` where `min` is past 1440).
4. Text typed less than 400 ms before Escape, the close button or a step change: it must be saved. Flush the debounce in `onClose` and on every step change (Task 7 browser check, step 7).
5. A fresh state with no data (new buyer): every beat with no numbers is skipped (never "0 hours", never "n/a"), the week opener says "This is your first week, so there are no numbers yet.", and the tab renders with empty windows hidden. Test in Task 3 (`stepsFor` on `defaultState()`), Task 4 (`dayLog` on an empty day returns no sections), and the walkthrough (old state with none of the new fields renders every scale).

---

## File map

- Create `app/js/reviewcalc.js`: period keys, `REVIEWS`, facts, steps with beats, answers, recall, numbers, trends, due logic, island offer, the day log. DOM-free; imports `store.js` (`S`), `engine.js` (`* as E`) and `util.js`.
- Create `tests/reviewcalc.test.mjs`.
- Create `app/js/views/reviewflow.js`: the orb flow window and the manual form for all three scales; actions `review.start`, `review.form`, `debrief.open`.
- Modify `app/js/views/review.js`: the tab, the Day log window (`openEntry`, extended), the Week read-back window; old helpers move out.
- Modify `app/js/engine.js` (`hasJournal`, `goalUnits`, `logbook`), `app/js/store.js` (`settings.review`), `app/js/merge.js` (week merge), `app/js/flows.js` (debrief code moves out), `app/js/notify.js` (no auto window), `app/js/assistant.js`, `app/js/island.js`, `app/js/main.js` (nav badge), `app/js/views/settings.js` (Reviews card), `app/js/views/calendar.js` (shared journal check), `app/js/views/goals.js` (import `goalUnits`), `app/js/views/home.js` (none: its "Debrief" row keeps `debrief.open`), `app/js/ui.js` (`retype`), `app/js/focusfield.js` (ambient mode), `app/js/charts.js` (`periodBars`, `trendLines`), `app/js/bus.js` (ui keys), `app/css/views.css`.
- Tests: `tests/engine.test.mjs` (merge, logbook), `tests/charts.test.mjs`, `tests/assistant.test.mjs`.

---

### Task 1: Period keys and spoken numbers move into `reviewcalc.js`

**Files:**
- Create: `app/js/reviewcalc.js`, `tests/reviewcalc.test.mjs`
- Modify: `app/js/views/review.js` (delete the moved helpers, import them)

**Start with:** `graphify explain "weekKey()"`, `graphify affected "halfStats()"`, `graphify query "what uses halfDue halfDefault halfShift"`. Confirm with `grep -n "weekKey\|half[A-Z]\|HALF_" app/js -r`.

**Interfaces:**
- Produces (all exported from `reviewcalc.js`):
  - `weekKey(date = today()) -> 'YYYY-Www'` (moved unchanged)
  - `weekRange(key) -> { from: 'YYYY-MM-DD' (Monday), to: 'YYYY-MM-DD' (Sunday) }`
  - `weekShift(key, n) -> key`
  - `HALF_AREAS`, `HALF_QS` (moved unchanged), `halfText(key)` (moved unchanged, so reviewflow can use it without importing review.js), `halfOf(date)`, `halfRange(key)`, `halfShift(key, n)`, `halfName(key)`, `halfWritten(r)`, `halfDefault(date = today())`, `halfDue(key, date = today())`, `halfStats(key)` (moved; `halfDefault`/`halfDue` take the date instead of calling `today()` inside)
  - `num(n) -> string`: `'no','one',...,'ten'` for 0 to 10 (lower case), digits above
  - `ordinal(n) -> 'first'...'tenth'`, `'number 11'` above
  - `clause(s) -> string`: the user's own text made ready to sit inside a sentence: trimmed, inner whitespace collapsed, trailing `.`, `!`, `?` removed. Every `{yFix}`, `{lastOne}`, `{one}` and goal name in the copy goes through it.
  - `spokenDur(ms) -> string`
  - `fmtRange(key) -> '7 to 13 December'` (week; `'28 December to 3 January'` across months)

- [ ] **Step 1: Write the failing tests** in `tests/reviewcalc.test.mjs` (same `fresh()` helper as `tests/engine.test.mjs`):

```js
test('weekKey keeps its old answers, across a year end', () => {
  assert.equal(weekKey('2026-12-16'), '2026-W51');
  assert.equal(weekKey('2026-12-31'), '2026-W53');
  assert.equal(weekKey('2027-01-03'), '2026-W53');
  assert.equal(weekKey('2027-01-04'), '2027-W01');
});
test('weekRange and weekShift', () => {
  assert.deepEqual(weekRange('2026-W51'), { from: '2026-12-14', to: '2026-12-20' });
  assert.deepEqual(weekRange('2026-W53'), { from: '2026-12-28', to: '2027-01-03' });
  assert.equal(weekShift('2026-W53', 1), '2027-W01');
  assert.equal(weekShift('2027-W01', -1), '2026-W53');
  assert.equal(fmtRange('2026-W51'), '14 to 20 December');
  assert.equal(fmtRange('2026-W53'), '28 December to 3 January');
});
test('half helpers behave as before', () => {
  assert.equal(halfOf('2026-06-30'), '2026-H1'); assert.equal(halfShift('2026-H1', -1), '2025-H2');
  assert.deepEqual(halfRange('2026-H2'), { from: '2026-07-01', to: '2026-12-31' });
  fresh(); assert.equal(halfDue('2026-H2', '2026-12-20'), true); assert.equal(halfDue('2026-H2', '2026-12-10'), false);
  assert.equal(halfDefault('2027-01-15'), '2026-H2'); assert.equal(halfDefault('2027-02-15'), '2027-H1');
});
test('spoken durations and numbers', () => {
  assert.equal(spokenDur(130 * 60000), '2 hours and 10 minutes');
  assert.equal(spokenDur(60 * 60000), '1 hour');
  assert.equal(spokenDur(61 * 60000), '1 hour and 1 minute');
  assert.equal(spokenDur(45 * 60000), '45 minutes');
  assert.equal(spokenDur(20000), 'under a minute');
  assert.equal(spokenDur(412 * 3600000 + 20 * 60000), '412 hours');   // ten hours or more: hours only, rounded
  assert.equal(num(0), 'no'); assert.equal(num(5), 'five'); assert.equal(num(23), '23');
  assert.equal(ordinal(3), 'third'); assert.equal(ordinal(11), 'number 11');
  assert.equal(clause('  Lights out by 23:15.  '), 'Lights out by 23:15'); assert.equal(clause('Ship it!?'), 'Ship it');
});
```

- [ ] **Step 2: Run** `node --test tests/reviewcalc.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Move `weekKey`, `HALF_AREAS`, `HALF_QS`, `halfText`, `halfOf`, `halfRange`, `halfShift`, `halfName`, `halfWritten`, `halfDefault`, `halfDue`, `halfStats` out of `views/review.js` into `reviewcalc.js` unchanged except the date parameters. `weekRange` from `weekKey`'s Thursday rule (Monday of ISO week 1 is the Monday on or before 4 January). `fmtRange` uses `fmtDate(d, { day: 'numeric', month: 'long' })` and drops the first month when both ends share it. `review.js` imports them; its behaviour does not change.
- [ ] **Step 4: Run** `node --test`. Expected: all pass (baseline + 4).
- [ ] **Step 5: Commit** `git add app/js/reviewcalc.js tests/reviewcalc.test.mjs app/js/views/review.js` with message "Review: period keys, half-year helpers and spoken numbers move to reviewcalc.js (tested)".

---

### Task 2: Data: new fields, the shared journal check, week merge, settings

**Files:**
- Modify: `app/js/engine.js` (add `hasJournal`, move in `goalUnits`, `logbook` uses `hasJournal`), `app/js/views/goals.js` (import `goalUnits` from engine), `app/js/views/calendar.js:65` (use `E.hasJournal`, add a "Good:" line for `g`), `app/js/views/review.js` (its three `e.w || e.l || e.f` filters use `E.hasJournal`), `app/js/store.js` (`settings.review` default, comments for new fields), `app/js/merge.js:159`, `app/js/views/settings.js:478` (`set.ratings`)
- Test: `tests/engine.test.mjs`

**Start with:** `graphify affected "logbook()"`, `graphify query "what reads journal"`, `graphify explain "mergeStates()"`, `graphify explain "goalUnits()"`. Confirm with `grep -rn "\.w || .*\.l || .*\.f" app/js`.

**Interfaces:**
- Produces: `E.hasJournal(e) -> boolean` (true when `e.w`, `e.l`, `e.f` or `e.g` is non-empty); `E.goalUnits(g) -> { tot, done, pct }` (moved unchanged from `views/goals.js`); `settings.review = { weekDay: 0, weekAt: '18:00', island: true }`.
- Data fields (no migration; absent reads as empty): `journal[d].m` (mood 1..5), `journal[d].g` (three good things, text), `journal[d].fd` (1 or 0, written on the day whose `f` it answers), `weekRatings[k]._w`, `._l`, `._one`, `._done` (`'yes'|'part'|'no'`, on the week that holds that `_one`), `._wheel` (`{ area: 1..5 }`), `._gs` (`{ goalId: text }`), `_note` unchanged. Island stamps: `game.notif.reviewDay`, `game.notif.reviewWeek`, `game.notif.reviewHalf` (flat keys, so `mergeNotif` merges them per key; the spec's nested `notif.review` object is replaced for that reason). `settings.review.dayAt` from the spec is dropped: the day review uses the existing debrief time.

- [ ] **Step 1: Write the failing tests** in `tests/engine.test.mjs`:

```js
test('three good things count for the logbook journal; mood alone does not', () => {
  fresh(st => { st.journal[T] = { g: 'Sun, a call, the gym' }; st.journal[Y] = { m: 4, e: 3 }; });
  assert.equal(E.logbook(T).journal, true);
  assert.equal(E.logbook(Y).journal, false);
  assert.equal(E.hasJournal({ w: '' , l: ' x' }), true);
  assert.equal(E.hasJournal(undefined), false);
});
test('two devices answering different parts of the same week keep both', () => {
  const a = deepClone(defaultState()), b = deepClone(defaultState());
  a.weekRatings['2026-W51'] = { _w: 'Shipped it', Health: 4 }; a._rev = 5;
  b.weekRatings['2026-W51'] = { _one: 'Phone pass', Health: 2 }; b._rev = 4;
  const m = mergeStates(a, b);
  assert.deepEqual(m.weekRatings['2026-W51'], { _w: 'Shipped it', _one: 'Phone pass', Health: 4 });
});
test('review settings default in for an old backup', () => {
  const old = deepClone(defaultState()); delete old.settings.review;   // an old backup has no review key at all
  const st = normalize(old);
  assert.deepEqual(st.settings.review, { weekDay: 0, weekAt: '18:00', island: true });
});
test('goalUnits counts tasks, or the milestone itself when it has none', () => {
  assert.deepEqual(E.goalUnits({ milestones: [{ tasks: [{ done: true }, { done: false }] }, { done: true }] }), { tot: 3, done: 2, pct: 67 });
});
```

- [ ] **Step 2: Run** `node --test tests/engine.test.mjs`. Expected: FAIL (`hasJournal` not a function, merge drops `_one`, `review` undefined).
- [ ] **Step 3: Implement.**
  - `engine.js`: `export const hasJournal = e => !!(e && [e.w, e.l, e.f, e.g].some(v => String(v || '').trim()))`; `logbook` uses it. Move `goalUnits` here unchanged; `views/goals.js` imports it.
  - Replace the hard-coded check in `calendar.js:65` and the three in `review.js` with `E.hasJournal`; calendar's journal block gets `${j.g ? `<p><b>Good:</b> ${esc(j.g)}</p>` : ''}` after Right.
  - `store.js` `defaultSettings()`: `review: { weekDay: 0, weekAt: '18:00', island: true }`. Update the comments on `journal` and `weekRatings` to list the new fields.
  - `merge.js`: `out.weekRatings = mergeMapDeep(p.weekRatings, s.weekRatings);` with the comment `// field by field, so two devices answering different questions of one week keep both; a cleared answer can come back from the other device`.
  - `settings.js` `set.ratings`: `.filter(s => s && !s.startsWith('_'))`.
- [ ] **Step 4: Run** `node --test`. Expected: all pass.
- [ ] **Step 5: Commit** the six files and the test, message "Review data: three good things count for the logbook, week answers merge field by field, review settings and the shared journal check".

---

### Task 3: Questions, answers, beats and recall (`REVIEWS`)

**Files:**
- Modify: `app/js/reviewcalc.js`
- Test: `tests/reviewcalc.test.mjs`

**Start with:** `graphify explain "missionFor()"`, `graphify explain "dayScore()"`, `graphify query "shadowXP shadow label settings.labels.shadow"`.

**Interfaces:**
- Consumes: Task 1 helpers, `E.hasJournal`, `E.goalUnits`, `E.focusMsOn`, `E.tasksDoneOn`, `E.habitsDue`, `E.isRest`, `E.dayScore`, `E.shadowXP`, `E.missionFor`.
- Produces:
  - `REVIEWS = { day: [...], week: [...], half: [...] }`, each question `{ k, kind, label, ask, ph?, beat?: ctx => string, when?: facts => boolean, rows?: facts => string[] }`; `kind` is `'text' | 'line' | 'rate' | 'rates' | 'choice2' | 'choice3' | 'num'`. `label` is the manual form's field label; `ask` is the orb's question.
  - `factsFor(scale, key) -> facts` (see the table below)
  - `stepsFor(scale, key) -> [{ q, k, beat, ask }]`: the visible questions in order, goal steps expanded to one per goal with `k: '_gs:<goalId>'`, beats resolved to strings (`''` when there is nothing to say).
  - `answerOf(scale, key, k) -> value | undefined` (for `'rates'`: an object `{ name: 1..5 }`)
  - `setAnswer(scale, key, k, value, sub?) -> boolean` (true when something changed; writes into `S()` by key; the caller runs `E.invalidate(); save()`; `sub` is the row name for `'rates'`)
  - `firstOpenStep(scale, key, steps = stepsFor(scale, key)) -> index | -1` (first step in `steps` whose answer is empty; a `rates` step is answered when any row has a mark; `fd` and `_done` are answered when set on the earlier entry)
  - `isDone(scale, key) -> boolean`
  - `recallFor(scale, key, k) -> { label, text } | null`
  - `daysList(key) -> [{ d, day: 'Tue', k: 'w'|'g'|'l', text }]` (the week's journal lines, for "Your days")
  - `lastWheel(beforeDate) -> { marks: { area: n }, from: 'week'|'half' } | null`
  - `weekRatingAvg(r) -> number | null` (mean of numeric category marks > 0, ignoring every key that starts with `_`)
  - `beatFor(scale, key) -> string` (the first step's beat; the Day log window's spoken line)

**The questions (order is the flow's and the form's order; copy is exact):**

Day (key = date). Facts: `yFix` (yesterday's `f` when yesterday has `f` and no `fd`), `mission` (`settings.modules.mission`), `social` (`settings.xp.socialPerMin > 0`).

| k | kind | when | beat | ask | form label |
|---|---|---|---|---|---|
| `fd` | choice2 (Yes 1 / No 0) | `yFix` | `''` | `Yesterday you said: {yFix}. Did you do it?` | `Did you do yesterday's fix: {yFix}?` |
| `e` | rate | | day beat (below) | `How much energy did you have today, out of five?` | `Energy, out of five` |
| `m` | rate | | `Now the mood.` | `How did the day feel, out of five?` | `Mood, out of five` |
| `w` | text | | | `What went right today?` | `What went right` |
| `g` | text | | | `Name three good things from today. Then say why one of them mattered.` | `Three good things, and why one mattered` |
| `l` | text | | | `What went wrong?` | `What went wrong` |
| `f` | line | | | `What is the one fix for tomorrow?` | `The fix for tomorrow` |
| `tc` | line | `mission && key === today()` | | `What is tomorrow's one critical objective?` | `Tomorrow's critical objective` |
| `sm` | num | `mission && social` | | `How many minutes did social media take today?` | `Minutes lost to social media` |

`fd` is stored on yesterday's entry (`journal[addDays(key, -1)].fd`). `tc` reads and writes `game.missions[addDays(key, 1)].c.t`; writing creates `{ c: { t, done: false }, p: ex.p || [], f: ex.f || { t: '', done: false }, src: 'night', at: Date.now() }` from the existing entry `ex`. The manual form also has `tf` (`Tomorrow's fallback`, kind line, form only, writes `.f.t`); give it `form: true` so `stepsFor` skips it. Placeholders: text and line `Say it in a line or two`, num `Minutes`.

Day beat (only for a day that is today or past), joined with one space, each part skipped when it has nothing. `{when}` is `today` for today, `yesterday` for the day before, else `on {Tuesday}` (weekday long, en-GB):
- focus and tasks: `You locked in {spokenDur} {when} and finished {num} task(s).`; focus only: `You locked in {spokenDur} {when}.`; tasks only: `You finished {num} task(s) {when}.` (`task` when 1, else `tasks`)
- Shadow, when `settings.modules.shadow` and not a rest day: you = `game.days[key].x` when settled else `E.dayScore(key).total`; shadow = `game.days[key].s` when settled else `E.shadowXP(key)`; gap = you minus shadow: `You beat {the Shadow} by {gap} XP.` / `{The Shadow} was {-gap} XP ahead.` / `You and {the Shadow} finished level.` The name is `settings.labels.shadow || 'The Shadow'`, with a leading `The ` lowered mid-sentence (as `assistant.js` `lowerThe`).

Week (key = ISO week). Facts: `lastOne` (`weekRatings[weekShift(key,-1)]._one`), `firstOfMonth` (the week's review day, `weekRange(key).from` plus `(wd + 6) % 7` days with `wd = Number(settings.review.weekDay) || 0`, falls on day 1 to 7 of its month), `goals` (open goals in `S().goals` order, the user's own order since goals carry no priority: `E.goalUnits(g).pct < 100`; all of them when there are two or fewer, else the first one), `cats` (`settings.ratings`).

| k | kind | when | beat | ask | form label |
|---|---|---|---|---|---|
| `_done` | choice3 (Yes `yes` / Partly `part` / No `no`) | `lastOne` | `Last week you said your one thing was {lastOne}.` | `Did it happen?` | `Last week's one thing: {lastOne}. Did it happen?` |
| `ratings` | rates (rows: `cats`) | | week beat (below) | `Rate each part of your week out of five.` | `Rate each part of your week out of five` |
| `_wheel` | rates (rows: `HALF_AREAS`) | `firstOfMonth` | `It is a new month. Here is your wheel again.` | `Rate each area of your life out of five.` | `Your wheel for the new month` |
| `_w` | text | | quote beat (below) | `What was the best part of your week?` | `The best part of the week` |
| `_l` | text | | | `What got in the way?` | `What got in the way` |
| `_note` | text | | | `What got pushed, and which day does it go to next week?` | `What got pushed, and which day it goes to` |
| `_gs:<id>` | text, one per goal in `goals` | `goals.length` | `{Goal name} is at {pct} percent.` | `What did you move on this goal, and what is its next small step?` | `{Goal name}: what moved, and the next small step` |
| `_one` | line | | | `What is the one thing that matters most next week?` | `The one thing that matters most next week` |

`_done` is stored on the previous week (`weekRatings[weekShift(key,-1)]._done`). `ratings` writes `weekRatings[key][name]`; tapping the mark already set writes 0 (as today's `review.rate`). `_gs:<id>` writes `weekRatings[key]._gs[id]`.

Week beat, parts joined with one space:
- no numbers at all (focus 0, tasks 0, habit percent null): `This is your first week, so there are no numbers yet.` when `profile.createdAt >= weekRange(key).from`, else `There are no numbers for this week yet.`
- focus: `You locked in {spokenDur(focus)}` then `, {spokenDur(diff)} more than last week.` / `, {spokenDur(-diff)} less than last week.` / `, the same as last week.` / `.` when last week's same span is 0 (stats from Task 4's `periodStats`; this task may compute focus directly with `E.focusMsOn` if Task 4 is not there yet, then switch to `periodStats` in Task 4)
- habits and tasks: `You kept {pct} percent of your habits and finished {num} tasks.`; habits null: `You finished {num} tasks.`; tasks 0: `You kept {pct} percent of your habits.`
- mood (S1), only when 3 or more days of the week have `m`: `Your mood averaged {avg} this week` then `, {d} up on last week.` / `, {d} down on last week.` / `, the same as last week.` / `.` when last week had fewer than 3; `avg` and `d` are rounded to one decimal and said with `num` when whole (`four`, `one`), digits otherwise (`3.4`).

Quote beat for `_w`: the longest of the week's `w` and `g` lines: `On {Tuesday} you wrote: "{text clipped to 80 characters}"` (weekday long, en-GB; `''` when none). This replaces the spec's "Your daily notes name X as a high point": without a model the orb cannot pick a noun out of a sentence, so it quotes.

Half (key = 'YYYY-Hn'): `ratings` (rates, rows `HALF_AREAS`, writes `halfReviews[key].ratings[area]`, tapping the set mark deletes it), then `plan`, `wins`, `learn`, `more`, `less`, `next`, `dir` (text). Asks, in that order: `Rate each area of your life out of five.`, `What did you set out to do, what actually happened, and why do they differ?`, `What are the wins worth remembering?`, `What do you know now that you did not six months ago?`, `What gave you energy? What should you do more of?`, `What drained you? What should you do less of, or stop?`, `What are the few things that matter most in the next six months? Three at most.`, `Is this still the direction you want? What changes?`. Form labels and placeholders are the existing `HALF_QS` labels and placeholders; the ratings label is `Where each area stands`. Every half write stamps `at = Date.now()`. Half beat on `ratings`: `{Since 1 January | From 1 July to 31 December} you locked in {spokenDur}` + `, won {w} days to {the Shadow}'s {l}` (shadow on) + ` and kept {pct} percent of your habits` (when not null) + `.` + ` Your best month was {March}.` (when there is one). No numbers at all: `''`.

Recall (`recallFor`): day text and line steps: `{ label: 'Yesterday', text: journal[key-1][k] }`; week `_w`, `_l`, `_note`, `_one`: `{ label: 'Last week', text: weekRatings[prev][k] }`; `_gs:<id>`: `{ label: 'Last week', text: weekRatings[prev]._gs[id] }`; half text steps: `{ label: 'Last half', text: halfReviews[prev][k] }`. Null when empty.

Ringed marks: day `e`/`m` ring yesterday's; week `ratings` rings last week's; `_wheel` and half `ratings` ring `lastWheel(start of this period)`: the latest of every `weekRatings[k]._wheel` whose review day is before the date and every `halfReviews[h].ratings` whose half ended before it, by that end date.

`isDone`: day when any of `e, m, w, g, l, f` is set; week when any category mark > 0 or any of `_w, _l, _note, _one` is set; half when `halfWritten`.

`setAnswer` rules: text and line values are trimmed; empty deletes the key; it never replaces the whole entry (`journal[d] = journal[d] || {}` then sets one key), so sibling fields stay. `rate` values 1..5 (0 deletes). `num` clamps 0..1440 (0 deletes). Returns false when the stored value already equals the new one.

- [ ] **Step 1: Write the failing tests:**

```js
test('day steps: fix check only when yesterday has an open fix; mission steps follow the module', () => {
  fresh(st => { st.journal[Y] = { f: 'Lights out by 23:15.' }; st.settings.modules.mission = false; });
  assert.deepEqual(stepsFor('day', T).map(s => s.k), ['fd', 'e', 'm', 'w', 'g', 'l', 'f']);
  assert.equal(stepsFor('day', T)[0].ask, 'Yesterday you said: Lights out by 23:15. Did you do it?');
  setAnswer('day', T, 'fd', 1);
  assert.equal(S().journal[Y].fd, 1);
  assert.deepEqual(stepsFor('day', T).map(s => s.k), ['e', 'm', 'w', 'g', 'l', 'f']);
});
test('setAnswer writes one field and keeps the rest; empty deletes only that key', () => {
  fresh(st => { st.journal[T] = { w: 'Good start', sm: 30, x: 'unknown field' }; });
  setAnswer('day', T, 'm', 4); setAnswer('day', T, 'g', '  Sun  ');
  setAnswer('day', T, 'w', '');
  assert.deepEqual(S().journal[T], { sm: 30, x: 'unknown field', m: 4, g: 'Sun' });
  assert.equal(setAnswer('day', T, 'm', 4), false);
});
test('a fresh state: no numbers, so no number beats', () => {
  fresh();
  assert.equal(stepsFor('day', T).find(s => s.k === 'e').beat, '');
  assert.equal(stepsFor('week', weekKey(T)).find(s => s.k === 'ratings').beat, 'This is your first week, so there are no numbers yet.');
  assert.equal(firstOpenStep('day', T), 0);
});
test('day beat says focus, tasks and the Shadow in words', () => { /* seed one 130-minute deep session today, five done cards today, game.days[Y] = { x: 40, s: 52, v: 'L' } for Y */
  // expect stepsFor('day', Y)[k==='e'].beat === 'You finished five tasks yesterday. The Shadow was 12 XP ahead.' with the cards dated Y and no session,
  // and for addDays(T, -3) the same seed says 'on {weekday}'
});
test('week steps: one thing check, monthly wheel, goal steps', () => {
  fresh(st => {
    st.weekRatings['2026-W49'] = { _one: 'Finish the phone pass' };
    st.goals = [{ id: 'g1', name: 'Thesis', milestones: [{ tasks: [{ done: true }, { done: false }] }] }, { id: 'g2', name: 'Gym', milestones: [{ done: false }] }];
  });
  // 2026-W50 runs 7 to 13 December: its Sunday is the 13th, so no wheel; 2026-W49 ends 6 December, so it gets the wheel
  assert.deepEqual(stepsFor('week', '2026-W50').map(s => s.k), ['_done', 'ratings', '_w', '_l', '_note', '_gs:g1', '_gs:g2', '_one']);
  assert.ok(stepsFor('week', '2026-W49').some(s => s.k === '_wheel'));
  assert.equal(stepsFor('week', '2026-W50').find(s => s.k === '_gs:g1').beat, 'Thesis is at 50 percent.');
  setAnswer('week', '2026-W50', '_done', 'part');
  assert.equal(S().weekRatings['2026-W49']._done, 'part');
});
test('underscore keys never count as ratings', () => {
  assert.equal(weekRatingAvg({ Health: 4, Sleep: 2, _w: 'x', _wheel: { Money: 5 }, _gs: {}, Gone: 0 }), 3);
  assert.equal(weekRatingAvg({ _w: 'x' }), null);
});
test('lastWheel takes the newest of monthly wheels and half-years', () => {
  fresh(st => { st.halfReviews['2026-H1'] = { ratings: { Health: 2 } }; st.weekRatings['2026-W45'] = { _wheel: { Health: 4 } }; });
  assert.deepEqual(lastWheel('2026-12-20'), { marks: { Health: 4 }, from: 'week' });
  assert.deepEqual(lastWheel('2026-07-10'), { marks: { Health: 2 }, from: 'half' });
});
test('recall is the same question last time', () => {
  fresh(st => { st.journal[Y] = { l: 'Started late after the gym.' }; });
  assert.deepEqual(recallFor('day', T, 'l'), { label: 'Yesterday', text: 'Started late after the gym.' });
  assert.equal(recallFor('day', T, 'w'), null);
});
```

Write the two commented tests in full in the same style (seed exact sessions with the `session()` helper from `engine.test.mjs` and assert the exact sentences, including `'You locked in 2 hours and 10 minutes today and finished five tasks.'`).
- [ ] **Step 2: Run** `node --test tests/reviewcalc.test.mjs`. Expected: FAIL (functions not defined).
- [ ] **Step 3: Implement** the interfaces above in `reviewcalc.js`. `factsFor` reads `S()` fresh on every call.
- [ ] **Step 4: Run** `node --test`. Expected: all pass.
- [ ] **Step 5: Commit** `reviewcalc.js` and its test, message "Review: one question list for the orb and the form, with spoken beats, recall and the four Remente steps (mood, three good things, monthly wheel, goal step)".

---

### Task 4: Numbers, trends, due reviews, the island offer and the day log

**Files:**
- Modify: `app/js/reviewcalc.js`, `app/js/views/review.js` (`weekStats` callers switch to `periodStats('week', ...)`)
- Test: `tests/reviewcalc.test.mjs`

**Start with:** `graphify explain "weekStats()"`, `graphify explain "debriefMin()"`, `graphify explain "sessionsOn()"`, `graphify explain "autoEfficacy()"`, `graphify query "notes state key"` (then `grep -rn "notes" app/js/store.js app/js/merge.js` because task 73 is newer than the graph).

**Interfaces:**
- Produces:
  - `periodStats(scale, key) -> stats`:
    - day: `{ focus, prevFocus (the day before), tasks, habitsDone, habitsDue, rest, v ('W'|'L'|null), you, shadow, efficacy (days[key].efficacy ?? (key === today() ? E.autoEfficacy(S(), key) : null)) }`
    - week: `{ from, to (Sunday or today, the earlier), days: [{ d, focus, future, isToday }] x7, focus, prevFocus (last week, Monday to the same weekday), tasks, habitPct, w, l, rest, sleep, mood, moodN, prevMood, prevMoodN, energy, energyN }`
    - half: `halfStats(key)` plus `{ prevFocus (the half before, the same number of days), months: [{ ym, label: 'Jan', focus }] x6 }`
  - `weekRatingTrend(endKey, n = 8) -> { keys, series: [{ name, values: (number|null)[] }] }`: one series per current `settings.ratings` name plus any name answered in those weeks; underscore keys skipped.
  - `moodTrend(endKey, n = 8) -> { keys, series: [{ name: 'Mood', values }, { name: 'Energy', values }] }`: weekly averages, null for a week with fewer than 3 days.
  - `dueReviews(now) -> { day: date|null, week: key|null, half: key|null }` where `now = { date, min }` (`date` = `today()`, `min` = `minOfDay(Date.now(), today())`, so a clock past midnight on a late day is above 1440). Day: `min >= E.debriefMin()` and not `isDone`. Week: K = `weekKey(date)`, review day `rd` = `weekRange(K).from` plus `(wd + 6) % 7` days, where `wd = Number(settings.review.weekDay) || 0` (the Settings select stores a string); due when `date > rd` or (`date === rd` and `min >= clockToDayMin(weekAt)`), and not done; else the previous week when `date === weekRange(K).from` and `min < 720` and it is not done. Half: `halfDefault(date)` when `halfDue(that, date)`.
  - `firstDue(now) -> { scale, key } | null` in the order day, week, half.
  - `reviewOffer(now, clock) -> { scale, key, text } | null`: null when `settings.review.island === false`; else the first due review whose stamp (`game.notif.reviewDay|reviewWeek|reviewHalf`) is not its key. `clock` is the formatted local time ("21:30").
  - `markOffered(scale, key)`: writes that stamp (caller `saveQuiet()`).
  - `firstDay() -> date`: the earliest of `profile.createdAt`, `game.start` and the first key of `journal` and `days`.
  - `dayLog(date, { workouts = [], txs = [] } = {}) -> { date, sections }`, sections in this order, each only when it has data:
    - `{ k: 'numbers', focus, xp, v, shadow, efficacy }` (when focus, xp or efficacy is non-zero)
    - `{ k: 'mission', items: [{ tier: 'Critical'|'Primary'|'Fallback', t, done }] }` (mission module on and a mission exists)
    - `{ k: 'timers', items: [{ name, color, start, end, dur, live, eff5 (0..5 or null) }] }` sorted by start, from `E.sessionsOn(date)`
    - `{ k: 'tasks', items: [text], archived }` from `cards.done` with `doneAt === date`, plus `days[date].tasksArchived` (past days often have only the count: Done is cleared each morning)
    - `{ k: 'habits', done: [names], missed: [names] }` from `E.habitsDue(date)` (missed only for days before today)
    - `{ k: 'sleep', start, end, hrs }` from `days[date].sleep` (the night before that date)
    - `{ k: 'journal', items: [{ label, text }] }` labels in order: `Energy` (`'{n} out of 5'`), `Mood`, `What went right`, `Three good things`, `What went wrong`, `The fix for tomorrow`, and when `fd` is set `The next day` (`'You did it.'` / `'It did not happen.'`)
    - `{ k: 'notes', items: [{ t, at }] }` from `S().notes` (task 73), `!n.del && dateOf(n.at) === date`, oldest first; skip when `S().notes` is absent
    - `{ k: 'gym', items: [{ title, n (exercises), dur }] }` from `workouts` whose `dateOf(start) === date`
    - `{ k: 'money', items: [{ n, a }], total }` from `txs` with `d === date`

The reviewOffer texts, exact:
- day: `It is {clock}. Want to close the day? It takes two minutes.`
- week, this week: `It is {Sunday} evening. Ready for your weekly review? It takes about ten minutes.` (`evening` only when `min >= 1020`; else `It is {Sunday}. Ready for your weekly review? It takes about ten minutes.`)
- week, last week on a Monday morning: `Last week is still open until noon. Want to close it now? It takes about ten minutes.`
- half: `Your half-year review is open. Do you want to start it now?`

- [ ] **Step 1: Write the failing tests:**

```js
test('week due from Sunday 18:00, last week due until Monday noon, late day end respected', () => {
  fresh(st => { st.settings.review = { weekDay: 0, weekAt: '18:00', island: true }; });
  assert.equal(dueReviews({ date: '2026-12-20', min: 17 * 60 }).week, null);
  assert.equal(dueReviews({ date: '2026-12-20', min: 18 * 60 }).week, '2026-W51');
  assert.equal(dueReviews({ date: '2026-12-21', min: 11 * 60 }).week, '2026-W51');
  assert.equal(dueReviews({ date: '2026-12-21', min: 12 * 60 }).week, null);
  assert.equal(dueReviews({ date: '2026-12-20', min: 1440 + 90 }).week, '2026-W51');   // 01:30 on a late day is still Sunday
  setAnswer('week', '2026-W51', '_w', 'Shipped it');
  assert.equal(dueReviews({ date: '2026-12-20', min: 19 * 60 }).week, null);
});
test('a Friday review day stays due over the weekend', () => {
  fresh(st => { st.settings.review.weekDay = 5; });
  assert.equal(dueReviews({ date: '2026-12-19', min: 600 }).week, '2026-W51');
});
test('the island offers each review once, and not when switched off', () => {
  fresh(st => { st.settings.notify.debriefAt = '21:30'; });
  const now = { date: '2026-12-16', min: 21 * 60 + 40 };   // a Wednesday: no week or half review is due, so the test holds on any real day
  assert.deepEqual(reviewOffer(now, '21:40'), { scale: 'day', key: '2026-12-16', text: 'It is 21:40. Want to close the day? It takes two minutes.' });
  markOffered('day', '2026-12-16');
  assert.equal(reviewOffer(now, '21:40'), null);
  S().settings.review.island = false; S().game.notif.reviewDay = null;
  assert.equal(reviewOffer(now, '21:40'), null);
});
test('week numbers cover Monday to today and compare the same span of last week', () => { /* seed sessions on Monday and Tuesday of this week and of last week; assert focus, prevFocus and days[*].future */ });
test('rating trend skips underscore keys and keeps names answered in old weeks', () => {
  fresh(st => { st.settings.ratings = ['Health']; st.weekRatings['2026-W50'] = { Health: 3, Old: 2, _w: 'x', _wheel: { Money: 5 } }; });
  const t = weekRatingTrend('2026-W51', 2);
  assert.deepEqual(t.keys, ['2026-W50', '2026-W51']);
  assert.deepEqual(t.series, [{ name: 'Health', values: [3, null] }, { name: 'Old', values: [2, null] }]);
});
test('day log: only sections with data, in order', () => {
  fresh(st => { st.journal[Y] = { w: 'Early start', m: 4, f: 'Gym first', fd: 1 }; st.days[Y] = { sleep: { start: '23:40', end: '07:05', hrs: 7.4 }, tasksArchived: 3 }; st.notes = [{ id: 'n1', t: 'Idea', at: parseYmd(Y).getTime() + 3600e3 * 10 }, { id: 'n2', t: 'Gone', at: parseYmd(Y).getTime() + 3600e3 * 11, del: 1 }]; });
  const log = dayLog(Y, { txs: [{ d: Y, n: 'Albert Heijn', a: -12.5 }] });
  assert.deepEqual(log.sections.map(s => s.k), ['numbers', 'tasks', 'sleep', 'journal', 'notes', 'money']);   // numbers: the logbook and task XP make the day's XP non-zero
  assert.deepEqual(log.sections.find(s => s.k === 'journal').items.map(i => i.label), ['Mood', 'What went right', 'The fix for tomorrow', 'The next day']);
  assert.deepEqual(log.sections.find(s => s.k === 'notes').items.map(i => i.t), ['Idea']);
  assert.deepEqual(dayLog(addDays(T, -400)).sections, []);
});
```

Write the commented test in full.
- [ ] **Step 2: Run** `node --test tests/reviewcalc.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `periodStats('week')` replaces `weekStats` in `views/review.js` (`reportText` and `weekHtml` keep working until Task 8 rewrites them).
- [ ] **Step 4: Run** `node --test`. Expected: all pass.
- [ ] **Step 5: Commit**, message "Review: period numbers (ISO week to date), trends, due reviews with the Monday-noon rule, the island offer and the day log (tested)".

---

### Task 5: Two charts: period bars and trend lines

**Files:**
- Modify: `app/js/charts.js`, `app/css/views.css` (bars reuse `.wkc`; add `.rvw-trend`)
- Test: `tests/charts.test.mjs`

**Start with:** `graphify explain "weekColumns()"`, `graphify explain "lineChart()"`.

**Interfaces:**
- Produces:
  - `periodBars(rows) -> string`: rows `[{ label: 'Mon', value: ms, text: '1h 20m', now: bool, future: bool }]`, any length (7 for a week, 6 for a half). Uses the `.wkc`/`.wd`/`.wb` markup of `weekColumns` (grid columns set inline: `style="grid-template-columns:repeat(${rows.length},1fr)"`), bar height `max(2, value/max*100)%`, `class="T"` on `now`, a future day draws no bar and no text, value text above the bar. Does not change `weekColumns`.
  - `trendLines(series, { keys }) -> string`: SVG 600 x 160, y 1 to 5, one smooth path per series (`stroke-width 2`, round joins, gaps where a value is null), stroke `oklch(from var(--accent) l c calc(h + ${i * 55}))`, each path `data-n="${esc(name)}"`, a faint area under each fading to transparent (gradient per series, ids `rvwg${i}`), hairline rows at 1 to 5, week labels under the axis in mono (`W46`). Fewer than two non-null points in every series: returns `<div class="rvw-empty">Your trend appears after two weeks of ratings.</div>`.

- [ ] **Step 1: Write the failing tests:**

```js
test('periodBars: any number of columns, no bar on a future day, never divides by zero', () => {
  const html = periodBars([{ label: 'Mon', value: 0, text: '0m' }, { label: 'Tue', value: 0, text: '', future: true }]);
  assert.match(html, /repeat\(2,1fr\)/); assert.doesNotMatch(html, /NaN|Infinity/);
  assert.equal((html.match(/<i /g) || []).length, 1);
});
test('weekColumns output is unchanged', () => { /* snapshot one call's output before the edit and assert equality after */ });
test('trendLines draws one path per series and an empty sentence with too few points', () => {
  const s = trendLines([{ name: 'Health', values: [3, 4, null, 5] }, { name: 'Sleep', values: [2, 2, 3, 3] }], { keys: ['2026-W48', '2026-W49', '2026-W50', '2026-W51'] });
  assert.equal((s.match(/data-n="/g) || []).length, 2);
  assert.match(trendLines([{ name: 'Health', values: [3, null] }], { keys: ['a', 'b'] }), /Your trend appears after two weeks of ratings\./);
});
```

- [ ] **Step 2: Run** `node --test tests/charts.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions and `.rvw-trend` CSS (`width:100%; height:auto`, `.dim { opacity: .15 }` for isolated mode, transition opacity .2s).
- [ ] **Step 4: Run** `node --test`. Expected: all pass.
- [ ] **Step 5: Commit**, message "Charts: period bars for any span and thin trend lines for ratings, mood and energy".

---

### Task 6: `retype` in ui.js and the ambient focus field

**Files:**
- Modify: `app/js/ui.js` (`typeIn` takes a selector; export `retype`), `app/js/focusfield.js` (ambient mode), `app/css/views.css` (`.rvw-ff`)
- Test: `tests/focusfield.test.mjs` (focusfield.js imports in Node; checked at plan time)

**Start with:** `graphify explain "typeIn()"`, `graphify affected "openModal()"`, `graphify affected "fieldHtml()"`, `graphify explain "speak()"`.

**Interfaces:**
- Produces:
  - `retype(form, { line, ask })`: sets `form.querySelector('.m-say > .m-line')` (create it after the `h3` if missing) to `line` and `.m-say > .m-ask` (create after `.m-line`) to `ask`; an empty string hides that element (`hidden`). With motion on and an orb in the header it types them in with the existing letter fade (line first, then ask) and calls `Orb.speak(words, ms / words)` once; with motion off it sets the text at once. Screen readers get each sentence once in a `.sr` span, as `typeIn` does. Any typing still running from the previous call is cancelled (keep a token on the form, `form._typeTok`, and skip timeouts from an older token). `typeIn` records when its typing ends (`form._typeUntil = performance.now() + t`); the first `retype` waits until then (setTimeout for the rest), so the beat never types over the title and the two `Orb.speak` calls never overlap.
  - `typeIn(form, sel = '.m-say > h3, .m-say > .m-line')`: the default keeps `openModal` exactly as today.
  - `fieldHtml(pct, goal, live, label, { ambient = false } = {})`: without the 5th argument the output is byte for byte today's. With `ambient: true` the markup is `<div class="ff rvw-ff" data-pct="1.0000" data-goal="4" data-live="0" data-ambient="1" aria-hidden="true"><canvas class="ff-cv" aria-hidden="true"></canvas></div>` (no role, no label).
  - In `draw()`, when `box.dataset.ambient === '1'`: time runs at 0.4 of the clock (`t * .4`), no hour marks and no base ticks. In `frame()`, when `matchMedia('(pointer: coarse)').matches`, an ambient canvas is drawn once (a still frame) and then skipped (`cv._still = true`). Motion off already draws still frames.
- CSS `.rvw-ff`: `position:absolute; left:0; right:0; top:0; height:150px; opacity:.38; pointer-events:none; z-index:0; -webkit-mask-image: linear-gradient(#000 35%, transparent); mask-image: linear-gradient(#000 35%, transparent); border-radius: inherit; overflow: hidden`. The modal header and body sit above it (`position:relative; z-index:1` on `.rvw-flow .modal-h, .rvw-flow .modal-b, .rvw-flow .modal-f`).

- [ ] **Step 1: Write the failing test:**

```js
test('fieldHtml is unchanged without options, and ambient has no label or role', () => {
  assert.equal(fieldHtml(.5, 6, false, 'Focus today'), '<div class="ff" data-pct="0.5000" data-goal="6" data-live="0" role="img" aria-label="Focus today"><canvas class="ff-cv" aria-hidden="true"></canvas></div>');
  const a = fieldHtml(1, 4, false, '', { ambient: true });
  assert.match(a, /data-ambient="1"/); assert.doesNotMatch(a, /role=|aria-label=/);
});
```

- [ ] **Step 2: Run** it. Expected: FAIL on the ambient case.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** `node --test`. Expected: all pass. Browser check (BROWSER TABS rule): open any window (Settings > a dialog, or `runAction('brief.open')`) and confirm the title still types in exactly as before.
- [ ] **Step 5: Commit**, message "Windows can retype their orb line and question; the focus field gets a slow, faint ambient mode (still on touch screens)".

---

### Task 7: The orb flow window and the manual forms (`views/reviewflow.js`)

**Files:**
- Create: `app/js/views/reviewflow.js`
- Modify: `app/js/flows.js` (delete `openDebrief` and its `debrief.open` action and export; give `debriefExecHtml` a `date = today()` parameter and export it with `effLineHtml`; keep `objectiveRows`, `refreshDebrief` and `mission.toggle`), `app/js/views/review.js` (add `import './reviewflow.js';` so its actions register at boot with the other views), `app/js/notify.js:135` (drop `runAction('debrief.open')`; keep the OS notification and the `n.debrief` stamp), `app/css/views.css`
- Test: none in Node (view module); the pure parts are Task 3 and 4's

**Start with:** `graphify affected "openDebrief()"`, `graphify explain "effLineHtml()"`, `graphify explain "objectiveRows()"`, `graphify explain "openModal()"`, `graphify query "notify debrief runAction"`.

**Interfaces:**
- Consumes: `stepsFor`, `answerOf`, `setAnswer`, `firstOpenStep`, `recallFor`, `daysList`, `lastWheel`, `periodStats`, `REVIEWS`, `weekKey`, `halfDefault`, `fmtRange`, `halfName`, `ordinal` (Tasks 1 to 4); `retype`, `openModal`, `closeModal` (`ui.js`); `fieldHtml`, `wakeField` (Task 6).
- Produces:
  - `startReview(scale, key?)`: the flow window. Default key: day `today()`, week the due week from `firstDue` if it is a week else `weekKey()`, half `halfDefault()`.
  - `openForm(scale, key?)`: the manual form.
  - Actions: `review.start` (`{ scale, key }`), `review.form` (`{ scale, key }`), `debrief.open` (= `startReview('day')`, so Home's logbook "Debrief" row and any old caller open the day flow).

**The flow window** (`openModal({ title, body, footer, onMount, onClose, wide: false })`, form gets class `rvw-flow`):
- Title: `Close the day` / `Weekly review` / `Half-year review`. `say` is empty; `retype` sets the beat and question per step.
- Header: `fieldHtml(1, 4, false, '', { ambient: true })` inserted as the window's first child in `onMount`, then `wakeField()`.
- Body per step, inside `<div class="rvw-ans">` which replays `.rvw-in` (rise 8px, blur 3px to 0, opacity, `.32s cubic-bezier(.22,1,.36,1)`) on each step change:
  - text: `<textarea class="input rvw-ta" rows="3" placeholder="Say it in a line or two" aria-label="{ask}">` growing with its content (set `height` to `scrollHeight` on input, max 240px). Enter adds a line; Ctrl+Enter (or Cmd+Enter) is Next.
  - line: `<input class="input" maxlength="300">`, Enter is Next.
  - num: `<input class="input" type="number" min="0" max="1440" placeholder="Minutes">`.
  - rate: one `.rvw-rk` row of five number buttons `1` to `5` (`aria-label="{n} of 5"`), the set one `.on`, the ringed one `.was`. A tap saves and moves on after 250 ms unless he taps again in that time (each tap restarts the 250 ms).
  - rates: one `.rvw-rr` row per name (name left, `.rvw-rk` right), no auto-advance.
  - choice2 / choice3: `.rvw-choice` buttons `Yes` / `Partly` / `No` (tones good / warn / bad on hover and `.on`), saves and moves on after 250 ms.
- Recall under text and line answers: `<p class="rvw-recall">{label}: <button type="button">{text}</button></p>`; the button pastes the text into the field and focuses it. On the week's `_w` and `_l` steps, when `daysList(key)` has lines, add `<details class="rvw-days"><summary>Your days</summary>` with one button per line (`<b>{day}</b> {text}`), each pasting (appending on a new line when the field has text).
- Footer: `<div class="rvw-dots">` one 8px button per step (`aria-label="Question {i+1}"`, `.done` when answered, `.cur` + `aria-current="step"` on the current one, disabled beyond the furthest step seen), then `Back` (ghost, disabled on the first step), `Skip` (ghost), `Next` (primary; reads `Done` on the last screen).
- Saving: every input writes through `setAnswer` (then `E.invalidate(); save()`) on change, on blur, 400 ms after the last keystroke, on every step change, and in `onClose` (flush the pending debounce first, so a word typed just before Escape is kept). Skip and Next on an empty text answer leave the field as it is.
- Resume: on open, start at `firstOpenStep`; when that is above 0 the first `retype` uses line `Welcome back. We were on the {ordinal(i+1)} question.` and that step's question.
- The step list is built once with `stepsFor` when the flow opens (and again only on a period change); `when` is never re-evaluated mid-flow, so answering `fd` or `_done` does not remove the step under him. A `rates` step counts as answered when any row has a mark (`firstOpenStep` and the dots use the same rule).
- The end screen (after the last step): `retype` with line set to the closing sentence and ask `''`; body shows the answers read back (`.rvw-rb`, label then text, only answered ones; ratings as five 9px dots with the mark lit), footer `Copy as text` (ghost) and `Done` (primary, closes). Closing sentences: day `That is the day closed. See you tomorrow.`; week with `_one`: `Week done. Next week, your one thing is {one}.`, without: `Week done. See you next {weekday name of the review day}.`; half `That is the half done. It is saved, and I will show it again when the next half closes.`
- Copy as text: day `Close the day, {Tue 15 Dec}` then `label: answer` lines; week `Weekly review, {7 to 13 December}`; half reuses `halfText`. Toast on success `Copied. Paste it wherever you keep your notes.`; on failure `Your browser blocked the clipboard.` (kind bad).
- Phones (max-width 760px): `.rvw-flow .modal-f { position: sticky; bottom: 0; padding-bottom: max(12px, env(safe-area-inset-bottom)); background: #000; border-top: 1px solid var(--line) }`.

**The manual form** (`openModal({ title, wide: true, body, footer, onMount })`, form class `rvw-form`):
- Title as the flow's. Header row in the body: the period picker `<div class="rvw-per">` with `Older` / `Newer` chevron buttons (`aria-label="Older"`, `"Newer"`; Newer disabled at the current period) and the period in mono: day `Tue 15 Dec` over a native `<input type="date" max="{today}">` (tapping the text calls `showPicker()`, falling back to `focus()`); week `fmtRange(key)`; half `halfName(key)`. Changing the period re-renders the body for the new key (write any pending text first).
- Then the numbers as a `.rvw-tele` row (read-only, mono values, sans labels): day `Locked in`, `Tasks`, `Habits` (`3/5`), `XP` (`{you} / {shadow}`, shadow on); week `Locked in`, `Tasks`, `Habits`, `Days won` (`4 - 2`, shadow on), `Sleep` (`7.1h`); half `Locked in`, `Days won`, `Habits`, `Tasks`, `Milestones`, `Sleep`. Missing values show `-`.
- Day, only when the key is today and the mission module is on: `Tick off what you finished` with `<div id="debrief-obj">{objectiveRows(m)}</div>` and `<div id="debrief-exec">{debriefExecHtml(key)}</div>` (the existing `mission.toggle` refreshes them); `Efficacy` with `<div id="debrief-eff" class="eff-line">{effLineHtml(key)}</div>` for any date.
- Every question of `REVIEWS[scale]` whose `when` holds (plus `tf` for today with the mission module), in order, as a labelled field in a two-column grid (`.rvw-fgrid`; text, rates and choice fields span both columns; line, num and rate fields take one). Rating rows use `.rvw-rk`. Each field writes through `setAnswer` on input (400 ms debounce) and on change, exactly like the flow. Day form: the old `Save` gate is gone.
- Footer: left a mono `Saved {HH:MM}` that updates on each write (hidden until the first), right `Done` (primary, closes).
- Writing `tc`/`tf` keeps the existing toast-free behaviour; on Done for a day form where `E.socialPenalty(key) > 0`, toast `{sm} minutes of social media cost you {pen} XP.` (kind bad), as the old debrief did; otherwise no toast.
- Opening a day form stamps `game.notif.debrief = key` when the key is today (as the old debrief did).

**CSS (views.css, `.rvw-` prefix):** `.modal-h .m-ask { font: 600 20px/1.35 var(--font-sans); color: var(--text); margin-top: 4px }` (24px under 760px); `.m-line` in this window 15px/1.5 `var(--text-2)`. `.rvw-rk` (grid 5 columns, gap 6px, buttons 38px high, radius 9px, `1px solid var(--line-2)`, `#05060A`, mono 14px; `.was` dashed `color-mix(in srgb, var(--text-2) 50%, transparent)`; `.on` white text, accent border, `color-mix(in srgb, var(--accent) 22%, #000)`, `box-shadow: 0 0 var(--glow-r) var(--glow-s) color-mix(in srgb, var(--accent) 40%, transparent)`; press `scale(.97)`). `.rvw-rr` (grid `140px 1fr`, gap 14px). `.rvw-choice` (flex, gap 8px, buttons 44px, radius 10px, tones as the mockup). `.rvw-dots` (gap 8px; buttons 8px, `border:1px solid rgb(200 212 255 / .32)`; `.done` accent fill; `.cur` accent border and a 3px accent ring at 25%). `.rvw-recall` 13px `var(--text-3)`, its button italic `var(--text-2)` underlined with `var(--line-2)`. Textareas: `#05060A`, radius 12px, padding 14px 16px, focus border accent 70% with the edge glow. All sizes as the mockup's flow section.

- [ ] **Step 1:** Build `reviewflow.js`, move the debrief out of `flows.js`, change `notify.js:135`, add the CSS.
- [ ] **Step 2: Run** `node --test`. Expected: all pass (flows.js still loads where tests import it).
- [ ] **Step 3: Browser check** (BROWSER TABS rule; your own server and tab; demo data). In the console: `const ui = await import(new URL('js/ui.js', location.href).href); ui.runAction('review.start', { scale: 'week' })`.
  1. The orb flies into the header; the title reads `Weekly review`; the beat types in, then the question. The particle field shows behind the header and fades out above the answer: `getBoundingClientRect` of `.rvw-ff` top equals the window's top (within 1px) and its height is 150px times the zoom.
  2. Tap `4` on each rating row; `S().weekRatings[weekKey()]` holds them. Next.
  3. Type `Shipped it` and press Escape within 200 ms. Reopen: `_w` is `Shipped it` and the orb says `Welcome back. We were on the third question.` (or the right ordinal for the seeded data).
  4. Dots: click the first dot; Back on step one is disabled.
  5. Reach the end: the closing sentence types in; Copy as text toasts.
  6. `ui.runAction('debrief.open')` opens the day flow with `Close the day`. Answer energy with one tap: it moves on after 250 ms.
  7. `ui.runAction('review.form', { scale: 'day' })`: the form shows objectives, efficacy and every day field; type in `Three good things`, close at once with the X; `S().journal[today].g` holds it and `w`, `l`, `f`, `sm` from the seed are unchanged.
  8. Settings > Look > Motion off: open the flow; no typing, no flight, the field is a still frame.
  9. With `notify` time set to a minute ago (`S().settings.notify.debriefAt`), wait for the tick: no window opens by itself.
- [ ] **Step 4: Commit** `reviewflow.js`, `flows.js`, `notify.js`, the import file and `views.css`, message "Review: the orb asks one question at a time, with a manual form for any day, week or half; the debrief opens the day flow and no longer pops a window".

---

### Task 8: The Review tab rebuilt

**Files:**
- Modify: `app/js/views/review.js` (render, mount, actions), `app/js/bus.js` (ui keys), `app/css/views.css` (remove the three `:not([data-tab="review"])` exclusions at the Home window rules around lines 1056, 1065, 1067 so Review gets the Home window and `.wt` titles; add the tab's `.rvw-` rules; delete the dead `.je-*`/`.half-*` rules only if nothing uses them after this task)

**Start with:** `graphify explain "halfHtml()"`, `graphify explain "journalHtml()"`, `graphify explain "recordsHtml()"`, `graphify query "segslide swHtml wire redrawSegs"`, `graphify explain "rollIn()"`. For notes: `grep -rn "All notes in Review\|^export" app/js/views/notes.js app/js/notes*.js` and read `.superpowers/sdd/2026-12-16-batch8/task-73-report.md` if it exists (the render function is expected to be `notesHtml()` exported from `app/js/views/notes.js`; use the real name).

**Interfaces:**
- Consumes: Tasks 1 to 7. `swHtml`, `segHtml`, `rollHtml`, `rollIn`, `periodBars`, `dayRing` (as `track.js:84` calls it), `trendLines`.
- Produces: `ui.reviewScale` (`null` resolves to the scale of `firstDue` else `'week'`), `ui.reviewDate` (null = today), `ui.reviewFold` (`null | 'journal' | 'notes' | 'records'`), `ui.reviewTrend` (`'ratings' | 'mood'`), `ui.halfKey` (kept). Remove `ui.journalDate`. Export `dueCount()` from the view's default object (for Task 10's nav badge): the number of non-null entries in `dueReviews(now)`.

**Layout (desktop two columns from 1100px, one column below; spacing `var(--gap)` as other tabs), top to bottom:**

1. Header row: `<div class="view-h rvw-h"><h2>Review</h2>` then the scale switch `swHtml(segHtml('review.scale', [['day','Day'],['week','Week'],['half','Half-year']], scale), 'rvw-scale', { label: 'Review period' })` with `<span class="rvw-due">Due</span>` added inside each due scale's button (string replace on `>{Label}</button>`), then the date control `<div class="rvw-date">`: `Older day` chevron (`data-act="review.day" data-d="-1"`, `aria-label="The day before"`), the date in mono (`Tue 15 Dec`, a button `aria-label="Look up a day"` over a visually hidden `<input type="date" max="{today}" min="{firstDay()}">`; tapping calls `showPicker()`, else focus), `Newer day` chevron (`data-d="1"`, `aria-label="The day after"`, disabled at today). Each chevron moves `ui.reviewDate` by a day and opens the Day log for the new date; choosing a date in the picker sets `ui.reviewDate` and opens the Day log. The date control sits right of the switch with a 12px gap.
2. Due window (`section.card.rvw-duew`): a still orb canvas 56px (`<span class="m-orb"><canvas class="orb-cv"></canvas></span>`, drawn with `Orb.draw(canvas, 2)` in mount, as `openModal` does), the sentence (500 18px) with a second line (15px `var(--text-2)`), buttons right. It shows `firstDue` whatever the switch says; when nothing is due it shows the switch's scale:
   - day due: `It is {clock}. Time to close the day.` / `It takes about two minutes.`
   - week due: `It is {Sunday}. Your week is ready to close.` / `It takes about ten minutes.`; last week on Monday morning: `Last week is still open until noon.` / `It takes about ten minutes.`
   - half due: `Your half-year review is open.` / `Take twenty minutes for it, in as many sittings as you like.`
   - due buttons: `Fill it in myself` (ghost, `review.form`) and `Start with the orb` (primary, `review.start`).
   - nothing due, done: day `Your day is closed.`, week `Your week is done.`, half `Your half-year review is written.`, one button `Open it` (day: Day log for today; week: Week read-back; half: scrolls to the half read-back).
   - nothing due, not yet: day `I will ask you about today at {debrief clock}.`, week `I will ask you about this week on {Sunday} at {18:00}.`, half `Your next half-year review opens on {17 June}.` (the half's end minus 13 days), one button `Start now` (ghost, `review.start`).
3. Numbers window and chart window side by side (`1fr 1.3fr`):
   - Numbers (`.card`): title `.wt` day `Today`, week `This week`, half `This half`; figure `rollHtml('rvw-focus', fmtDur(focus))` in the `.rvw-fig` style (mono 500 44px, units small in `var(--text-2)`); delta in mono `var(--good)`/`var(--bad)` (`+35m` / `-20m`; hidden when the earlier period is 0) followed by sans `vs yesterday` / `vs last week` / `vs the half before` in `var(--text-3)`; then the `.rvw-tele` 2x2 grid: day `Tasks done`, `Habits kept` (`3/5`), `vs {Shadow}` (`Won`/`Lost`/`Level`/`Rest` in good/bad/text), `Efficacy` (`72%`); week `Tasks done`, `Habits kept` (`86%`), `Days won` (`4 - 2`), `Sleep` (`7.1h`); half `Tasks done`, `Habits kept`, `Days won`, `Milestones`. Values `-` when missing; `vs {Shadow}` and `Days won` only with the shadow module.
   - Chart (`.card`): day `Your day`, the `dayRing` of today as Track draws it (no hover wiring needed); week `Day by day`, `periodBars` of the 7 days (`text` = `fmtDur` short, `now` today, `future` days after today); half `Month by month`, `periodBars` of the 6 months.
4. In your words (`.card`, hidden when nothing is written for the period shown): the period shown is the current one when written, else the one before. Title: day `Today, in your words` / `Yesterday, in your words`; week `This week, in your words` / `Last week, in your words`; half `{halfName}, in your words` with the older/newer chevrons of the old half card (`half.go`). Header buttons `Copy` and `Edit` (small quiet buttons; Edit opens `review.form` for that period). Body, the mockup's `.wrote` grid (three text columns plus the ratings column): day `What went right`, `Three good things`, `What went wrong`, `The fix for tomorrow` and the ratings column `Energy` and `Mood` as five dots (yesterday ringed); week `Best part`, `Got in the way`, `Your one thing` (with the `_done` tag `Done` / `Partly` / `Missed` in mono 11px good/warn/bad), `Pushed`, the goal lines as `{Goal}: {text}`, the ratings column (last week's mark ringed) and, when written, the wheel; half the wheel column and the seven answers with the `HALF_QS` labels. Empty answers hidden.
5. Past (`.card`): day `Past days`: the last 14 days before today that have any journal answer, rows `[date mono 'Mon 14 Dec'] [verdict word Won/Lost/Rest in its tone] [first written line, clipped] [›]`, tap opens the Day log; week `Past weeks`: the last 8 weeks with anything written, rows as the mockup `[2026-W49] [five dots: weekRatingAvg rounded] [the _one, ellipsis] [Done/Partly/Missed] [›]`, tap opens the Week read-back; half `Past halves`: every written half, rows `[halfName] [five dots: wheel average] [first line of next] [›]`, tap sets `ui.halfKey` and scrolls to In your words. Empty list: the window is hidden.
6. Archive: a row of three fold headers (`.rvw-fold`, each a `.card` button with its title and a chevron that turns when open): `Journal`, `Notes`, `Records`. The open one (`ui.reviewFold`) renders its window full width under the row:
   - Journal: search field `placeholder="Search your journal"` (`journal.search`, existing), the list of every day with `E.hasJournal` (newest first, 40 shown, rows as the Past days rows, tap opens the Day log), `Export as Markdown` (existing `journal.export`, which now also writes `Three good things` and `Mood {n}/5`). Empty: `Nothing written yet. Your day reviews land here.`
   - Notes: the task 73 render function's markup, restyled to sit in this window (date headings in mono like the Past rows; no other change to its behaviour). Make task 73's `All notes in Review` button land here: find how it locates the Notes window (`grep -rn "All notes in Review" app/js`), keep that selector on this window, and set `ui.reviewFold = 'notes'` (then refresh) before it scrolls.
   - Records: `recordsHtml()` unchanged.
- Entrance: the house entrance once per tab visit (`fx.enter` as other tabs); `rollIn(root, { fromZero: !!ui.entering })` after render; bars grow once on entry, never on a re-render.
- Delete: `weekHtml`, `ratingsHtml`, the journal `<form data-journal>` and its submit handler in `mount`, `review.rate`, `review.note`, `journal.date`, `journal.edit` (its callers now use `review.form`); keep `review.copy` (now `reportText` built from `periodStats('week', key)`, adds the four written answers), `half.go`, `half.copy`, `journal.search`, `journal.export`, `journal.open`.
- New actions: `review.scale` (`ui.reviewScale = d.v; refresh()`), `review.day` (`d.d` = -1/1 moves `ui.reviewDate` and opens the Day log; `d.date` from the picker sets it), `review.fold` (`ui.reviewFold = ui.reviewFold === d.k ? null : d.k; refresh()`), `review.week` (opens the Week read-back for `d.key`).

- [ ] **Step 1:** Build the tab and CSS as above (`.rvw-duew`, `.rvw-fig`, `.rvw-tele`, `.wrote` as `.rvw-wrote`, `.rvw-d5` dots 9px with `.on` and `.was` exactly as the mockup's `.d5`, `.rvw-past` rows `grid-template-columns: 110px 160px 1fr 70px 18px` on desktop and `90px 1fr 18px` under 760px with the dots and tag hidden, `.rvw-fold`, `.rvw-date`, `.rvw-due` pill as the mockup's `.due`).
- [ ] **Step 2: Run** `node --test`. Expected: all pass.
- [ ] **Step 3: Browser check** (BROWSER TABS rule; demo data; desktop width):
  1. Review tab: every window has the Home window border and glow (compare `getComputedStyle(card).boxShadow` with a Home card's: equal).
  2. The switch pill sits under the chosen option (pill rect within 1px of the button rect); `Due` shows on due scales only.
  3. Numbers and chart windows: equal top edges and equal heights within 1px; nothing cropped (each `.wb b` label's rect inside its window).
  4. Day by day bars: 7 columns, future days without bars; switch to Half-year: 6 month bars.
  5. The date control sits right of the switch, vertically centred on it (centre lines within 1px). Newer is disabled on today.
  6. Folds: open Journal, then Notes, then Records: one open at a time, the chevron turns.
  7. With `S().weekRatings` emptied in the console and refreshed: In your words and Past weeks are hidden; nothing errors.
- [ ] **Step 4: Commit** `review.js`, `bus.js`, `views.css`, message "Review tab rebuilt: what is due first, one figure and one chart, your words read back, past periods, and Journal, Notes and Records folded below".

---

### Task 9: The Day log window and the Week read-back

**Files:**
- Modify: `app/js/views/review.js` (`openEntry(date)` becomes the Day log; new `openWeek(key)`), `app/css/views.css`

**Start with:** `graphify explain "openEntry()"`, `graphify query "gym cached load workouts"`, `graphify query "fin cached load txs"`, `graphify explain "openDay()"`.

**Interfaces:**
- Consumes: `dayLog`, `beatFor`, `firstDay`, `periodStats`, `weekRatingTrend`, `moodTrend`, `daysList`, `weekRatingAvg`, `trendLines`, `fmtRange`.
- Produces: `openEntry(date)` (async: before opening, when `gym` is not in `settings.tabs.hidden` await `gym.load()`, and when `finance` is not hidden await `fin.load()`, then pass `{ workouts: gym.cached().workouts, txs: fin.cached().txs }`); `openWeek(key)`.

**Day log** (`openModal({ title: fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), say: beatFor('day', date), cancel: '', wide: true, body, footer })`):
- One block per section from `dayLog`, each with a sans label (`.label`) and its content:
  - `numbers`, label `The day`: a `.rvw-tele` row `Deep focus` (`fmtDur`), `XP` (`{xp}`, with `{Shadow} {shadow}` under it when the shadow module is on), `Result` (`Won`/`Lost`/`Rest` in good/bad/text-3), `Efficacy` (`72%`).
  - `mission`, label `Mission`: rows `[Critical|Primary|Fallback tier word in bad/accent/warn] [text] [Done in good mono, or nothing]`.
  - `timers`, label `Timers`: rows `[name in its colour] [09:12 to 10:40 mono] [1h 28m mono] [five 6px dots, eff5 lit; nothing when not rated]`; a live session reads `09:12 to now`. Times use `fmtClock(ts, settings.clock24 !== false)`.
  - `tasks`, label `Tasks you finished`: the names; when only a count is known, the sentence `You finished {num} tasks.` (`task` for one).
  - `habits`, label `Habits`: done names as quiet chips with a check, missed ones muted with no chip fill.
  - `sleep`, label `Sleep`: `{hrs}h` mono plus `{start} to {end}`.
  - `journal`, label `Your review`: label then text per item (pre-wrap).
  - `notes`, label `Notes`: `[21:04 mono] [text]` rows.
  - `gym`, label `Gym`: `[title] [{n} exercises] [{dur}]`.
  - `money`, label `Money`: rows `[name] [amount in the house money format, red when negative]` and a total row `Total`.
- No sections: the body is `<p class="rvw-empty">Nothing was logged on this day.</p>`.
- Footer: `Older day` (`aria-label="The day before"`, disabled at `firstDay()`), `Newer day` (`aria-label="The day after"`, disabled at today); both step one calendar day (`journal.open` with the new date); then `Edit` (ghost, `review.form` with `{ scale: 'day', key: date }`, hidden for future dates) and `Close` (primary).
- `journal.open` closes the open window and calls `openEntry`; the Past days list, the Journal fold and the date control all use it.

**Week read-back** (`openWeek(key)`; title `fmtRange(key)`, `say` = the week beat from `stepsFor('week', key)`):
- `.rvw-tele` row as the week form's numbers.
- Ratings: one `.rvw-rr` row per name answered or in `settings.ratings`, five dots, the previous week's mark ringed.
- The written answers (`Best part`, `Got in the way`, `Pushed`, `Your one thing` + tag, goal lines `{Goal}: {text}`, `Your wheel` dots when `_wheel` exists), empty ones hidden.
- One chart window: a sliding switch `Ratings | Mood and energy` (`swHtml(segHtml('review.trend', [['ratings','Ratings'],['mood','Mood and energy']], ui.reviewTrend), 'rvw-trend')`) over `trendLines(...)` for the 8 weeks ending at `key` (mood and energy are S1's lines; kept to one chart per window by the switch). The legend is one button per series (`aria-pressed`); clicking one dims the other paths (`.dim`), clicking it again shows all.
- `Your days`: that week's journal lines from `daysList(key)` (`Tue` mono, then the text).
- Footer: `Older week` / `Newer week` (`review.week` with `weekShift`; Newer disabled at the current week), `Copy` (ghost; the week's text as in Task 7), `Edit` (ghost, `review.form` week), `Close` (primary).

- [ ] **Step 1:** Build both windows and their CSS.
- [ ] **Step 2: Run** `node --test`. Expected: all pass.
- [ ] **Step 3: Browser check** (BROWSER TABS rule; demo data): pick yesterday in the date control: the Day log opens with only sections that have data, the orb says the day's beat; Older and Newer step one day each; Newer is disabled on today; a day with nothing shows `Nothing was logged on this day.`; with Gym hidden in Settings > Tabs, no Gym section. Open a past week: the switch moves between ratings and mood; clicking a legend name dims the others.
- [ ] **Step 4: Commit**, message "Review: look up any day by its date (everything logged that day in one window) and read a week back with its rating, mood and energy trend".

---

### Task 10: The orb offers the review; Settings; the nav badge

**Files:**
- Modify: `app/js/assistant.js` (`gather` adds `review`, `buildMessages` puts it first, `msgLifeMs` and `quiet` treat `m.review` like `m.card`), `app/js/island.js` (`box()` shows `Start it` for `msg.review`; `island.go` runs `review.start`; `markOffered` + `saveQuiet` when a review message is shown), `app/js/main.js` (`badgeFor('review')`), `app/js/views/settings.js` (Reviews card)
- Test: `tests/assistant.test.mjs`

**Start with:** `graphify explain "buildMessages()"`, `graphify explain "gather()"`, `graphify query "island.go Start it msg.card"`, `graphify explain "badgeFor()"`. Run `git diff app/js/assistant.js app/js/island.js tests/assistant.test.mjs` first: another agent may have uncommitted hunks there; stage only yours with `git add -p`.

**Interfaces:**
- Consumes: `reviewOffer(now, clock)`, `markOffered` (Task 4), `review.start` (Task 7), `dueCount()` (Task 8).
- Produces: facts field `review: { scale, key, text } | null`; message `{ text, card: null, review: scale, rkey: key }` at the head of the list; `quiet` unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/assistant.test.mjs`:

```js
test('a due review is said first, stays until acted on, and waits while a timer runs', () => {
  const out = buildMessages({ today: '2026-12-20', review: { scale: 'week', key: '2026-W51', text: 'It is Sunday evening. Ready for your weekly review? It takes about ten minutes.' }, habitsLeft: ['Read'] });
  assert.deepEqual(out[0], { text: 'It is Sunday evening. Ready for your weekly review? It takes about ten minutes.', card: null, review: 'week', rkey: '2026-W51' });
  assert.equal(msgLifeMs(out[0]), null);
  assert.equal(quiet(out, true).some(m => m.review), true);   // held while a timer runs, shown after it stops (the island queue rule), never dropped
});
```

- [ ] **Step 2: Run** `node --test tests/assistant.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `assistant.js`: `msgLifeMs = m => (m && !m.card && !m.review ? AUTO_CLOSE_MS : null)`; `quiet` is unchanged (it drops only `m.card`), so a review message waits in `msgQ` through the existing `hold()` path and shows when the timer stops; `gather()` adds `review: reviewOffer({ date: now, min: E.nowMinutes() }, fmtClock(Date.now(), st.settings.clock24 !== false))`.
  - `island.js`: in `box()`, `${msg.card || msg.review ? '<button class="isl-go" data-act="island.go">Start it</button>' : ''}`; in `island.go`, when `msg.review` run `runAction('review.start', { scale: msg.review, key: msg.rkey })` instead of Lock in; `fresh()` returns the review message first when `messages()` has one (before the `said++` rotation), so the orb says it rather than whatever the rotation lands on; when a review message actually becomes `msg` (shown, not merely queued in `msgQ` or `held`), call `markOffered(review, rkey); saveQuiet()`. Dismissing it needs nothing more.
  - `main.js` `badgeFor`: `if (tab === 'review') return VIEWS.review.dueCount ? VIEWS.review.dueCount() : 0;`
  - `settings.js`: the `Weekly check-in categories` card becomes `Reviews`: rows
    - `Weekly review day`, hint `The orb offers it from this time, and it stays open until Monday noon.`, control: a `<select class="input">` Monday to Sunday (values 1 to 6, 0) with `data-change="set.text" data-path="settings.review.weekDay"` (it stores a string; reviewcalc reads `Number(...)`), plus a time input on `settings.review.weekAt` (`set.text` as the other times).
    - `The orb offers your reviews`, hint `It asks once a day for the day, once a week for the week.`, toggle `settings.review.island`.
    - `What you rate each week`, the existing textarea (`set.ratings`), hint `One per line.`
- [ ] **Step 4: Run** `node --test`. Expected: all pass.
- [ ] **Step 5: Browser check** (BROWSER TABS rule): set `S().settings.notify.debriefAt` to a minute ago and clear `S().game.notif.reviewDay`, save, go Home: the island says `It is {time}. Want to close the day? It takes two minutes.` with `Start it`; it does not close after 12 s; `Start it` opens the day flow; after a reload the island does not offer it again; the Review nav item shows `1`.
- [ ] **Step 6: Commit**, message "The orb offers each due review once in the island, with Start it; Settings gets a Reviews card; the Review tab shows a due badge".

---

### Task 11: Browser walkthrough (desktop width)

**Files:** none (report only, in `task-77-report.md`).

**Start with:** BROWSER TABS rule. `tabs_create_mcp` first; your own server on a free port in 6750 to 6799; demo data recipe; close the tab and stop the server at the end.

- [ ] **Step 1: Old data.** Load the demo data as is (no new fields). Review tab on Day, Week and Half-year: no console errors, every window renders.
- [ ] **Step 2: Week flow end to end.** Start with the orb: answer every step (one rating row at 5, the rest 3; type answers), check `S().weekRatings[key]` has every field, and the end screen reads them back. Reload: the tab's In your words shows them; Past weeks lists the week.
- [ ] **Step 3: Day flow and form.** Open the day flow from Home's logbook "Debrief" row. Answer energy and mood with taps, type three good things, close with Escape mid-word; reopen the manual form: every answer is there; `E.logbook(today).journal` is true.
- [ ] **Step 4: Monthly wheel and goal step.** In the console set the week's review day inside days 1 to 7 of a month (`S().settings.review.weekDay` to match a seeded week, or use a past week) and open `review.start { scale: 'week', key }`: the wheel step shows with the last wheel ringed; one goal step per open goal (two or fewer) with `{Goal} is at {n} percent.`
- [ ] **Step 5: Look up a day.** Use the date control to pick a day eight days back: the Day log opens with only the sections that have data; step Older and Newer; measure the window: no content past its edge (`scrollWidth <= clientWidth` on `.modal-b`).
- [ ] **Step 6: Layout measurements** (`getBoundingClientRect`, divide by `fx.zoom()` where needed): the date control's centre line equals the switch's within 1px; the Numbers and chart windows' tops and heights match within 1px; the flow window's `.rvw-ff` spans the window's width and starts at its top within 1px; the orb in the flow header has at least 12px to the window border (as the register asks); no `.wb b` label or rating button is cropped.
- [ ] **Step 7: Particle field cost.** With the flow open, sample 120 frames in the console (`let n=0,t0=performance.now(),a=[];(function f(t){a.push(t);if(++n<120)requestAnimationFrame(f);else console.log((a.at(-1)-a[0])/119)})(t0)`), then close it and sample again. Report both mean frame intervals. The field stays a still frame on touch screens (`pointer: coarse`); say plainly that phone frame cost could not be measured here.
- [ ] **Step 8: Motion off.** Settings > Look > Motion off: the flow opens with no typing or flight, the field is still, steps change without animation.
- [ ] **Step 9: Notes.** Add two notes from the Notes chip, open Review > Notes: they show under today's date; `All notes in Review` from the pad opens the Notes fold and scrolls to it; the Day log for today lists them under `Notes`.
- [ ] **Step 10: Island.** As Task 10's check, plus: start a timer, set the review due: the island shows only the timer; stop it: the review message shows.
- [ ] **Step 11:** Report each step's result, the two frame figures, and everything not checked (phone widths cannot be checked with the Chrome tool here; the real-phone pass is his).
