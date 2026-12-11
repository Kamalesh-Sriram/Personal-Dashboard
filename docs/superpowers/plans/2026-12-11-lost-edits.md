# Lost edits fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edits made in any dialog are kept even when sync, another tab or an import replaced the state while the dialog was open, and sync stops re-merging its own upload.

**Architecture:** `sync.js` compares cloud stamps as instants, not text. Dialog submit handlers and handlers that write after an `await` look their target up by id in the current `S()` at that moment. The three proven editors (task, activity, tags) get DOM-free save functions in `engine.js` so the real save logic is tested in Node.

**Tech Stack:** plain ES modules, no build step, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-lost-edits-design.md`

## Global Constraints

- No new dependencies. `engine.js` stays free of DOM code.
- UI text in UK English, short, no em dashes.
- Branch `product` only; `main` untouched. Push `product` when done (asked for).
- `npm test` passes in full (70 at baseline) plus the new file.
- `CHANGELOG.md` gets an entry.

## Review Focus

- An item deleted on another device while its dialog is open: Save shows a short toast ("That task was deleted on another device") and creates nothing. Test in Task 2.
- A tag added on another device while the Tags dialog is open: it survives the Save. Test in Task 2.
- First run with no remembered stamp (`seenStamp` null) still downloads the cloud copy. Test in Task 1.
- A task moved to another column on another device while being edited: Save puts it where the dialog says, without duplicating it. Test in Task 2.
- A handler that awaits a confirm, during which the state is replaced: it acts on the current item (delete removes it from the live state). Covered by review of the sweep in Task 3.

---

### Task 1: Compare sync stamps as instants

**Files:**
- Modify: `app/js/sync.js:191` (the `head[0].updated_at === seenStamp` compare)
- Test: `tests/sync-edits.test.mjs` (new; fake Supabase and fake `localStorage`, `window`, `document`, as in the scratch repro)

**Interfaces:**
- Produces: `sameStamp(a: string|null, b: string|null) -> boolean` in `sync.js` (exported for tests): true only when both parse to the same `Date.parse` value; null, missing or unparsable gives false.

- [ ] **Step 1: Write the failing tests**
  - `test('after its own upload, the next sync does not download the whole document')`: fake row returns `updated_at` with `+00:00`; sign in, `pushNow()`, then `pullNow()`; assert the full-fetch counter (`select=state` requests) is `0` for the pull.
  - `test('sameStamp treats Z and +00:00 as the same instant, and null as different')`: `sameStamp('2026-12-11T10:00:00.123Z', '2026-12-11T10:00:00.123+00:00') === true`; `sameStamp(null, '2026-12-11T10:00:00.123Z') === false`; `sameStamp('x', 'x') === false`.
- [ ] **Step 2: Run** `node --test tests/sync-edits.test.mjs`. Expected: FAIL (`sameStamp` not exported; fetch counter 1).
- [ ] **Step 3: Implement** `sameStamp` and use it at `sync.js:191`.
- [ ] **Step 4: Run** `node --test tests/sync-edits.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Sync: compare cloud stamps as times, so an upload is not re-merged`.

### Task 2: DOM-free save functions for task, activity and tags

**Files:**
- Modify: `app/js/engine.js` (BOARD section after `priSlot`, and a new short section for activities and tags)
- Modify: `app/js/views/board.js:125-145` (openCard onSubmit), `app/js/views/board.js:178-182` (openTags onSubmit)
- Modify: `app/js/views/track.js:203-209` (openActivity onSubmit)
- Test: `tests/sync-edits.test.mjs`

**Interfaces:**
- Produces, in `engine.js`:
  - `saveCard(id: string|null, col: string, fields: object) -> string|null`: new card when `id` is null (returns its id); otherwise finds the card in `S()` by id, applies `fields`, touches it, moves it to `col` and its priority slot as the old onSubmit did; returns null when the card no longer exists. Saves.
  - `saveActivity(id: string|null, fields: object) -> string|null`: same contract for activities.
  - `saveTags(edited: Array<{id,name,color,activityId}>, removedIds: string[]) -> void`: writes the edited tags, tombstones `removedIds`, and keeps any tag in `S().tags` that the dialog did not know about.
- Views call these and show `toast('That task was deleted on another device', '', { kind: 'bad' })` (or "activity") when they return null.

- [ ] **Step 1: Write the failing tests** (each forces a real swap between "open" and "save")
  - `test('a task edited while another tab replaced the state keeps the edit and the other tab's change')`: state with card `c1`; write a newer copy from "device B" (adds card `c2`) plus a new marker into fake localStorage; `adoptFromStorage()`; `E.saveCard('c1', 'today', { text: 'Gym 6pm', subs: [{ id: 's1', t: 'Warm up', done: false }] })`; assert `S()` has `c1` with the step and also `c2`.
  - Same for a new task (`saveCard(null, ...)` after the swap) and for `saveActivity('a1', { color: '#FF0000', ... })`.
  - `test('a sync merge from another device mid-edit does not lose the edit')`: fake row holds a newer document from device B; `pullNow()` merges it; then `saveCard('c1', ...)`; assert edit present.
  - `test('saving a task deleted on another device returns null and creates nothing')`.
  - `test('a task moved to another column elsewhere ends up once, where the dialog says')`.
  - `test('saveTags keeps a tag added on another device and drops removed ones')`.
- [ ] **Step 2: Run** `node --test tests/sync-edits.test.mjs`. Expected: FAIL (`E.saveCard` is not a function).
- [ ] **Step 3: Implement** the three functions in `engine.js` and switch the three onSubmit handlers to call them with ids.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `Editors: task, activity and tags save by id into the current state`.

### Task 3: Sweep the remaining stale writes

**Files (each: re-read `S()` and find the item by id at submit or after the await; toast and stop when it is gone):**
- `app/js/views/board.js:214-219` openColumns onSubmit: use `S()` not `st`.
- `app/js/views/track.js:231-257` openSession onSubmit: re-find `target` in `S()`, and the edited session by `s.start` in the current activity.
- `app/js/views/track.js:309-315` activity.delete after confirm.
- `app/js/views/goals.js:192-197` openGoal onSubmit; `:258-261` goal.delete; `:293-297` goal.msEdit onSubmit (call `find(d)` again); `:301-305` goal.msDel.
- `app/js/views/habits.js:175-180` openHabit onSubmit; `:260-265` habit.delete.
- `app/js/views/subs.js:39-46` openSub onSubmit; `:83-87` sub.delete.
- `app/js/views/finance.js:391-395` manageDialog onSubmit: use `S()`.
- `app/js/flows.js:248-260` openDebrief onSubmit: use `S()`.
- Leave alone (already fresh or id-based): shop.js, gym.js, settings.js, home.js, flows.js mission/sleep/efficacy, board.js card.delete, drag.js.

- [ ] **Step 1:** Make the edits above.
- [ ] **Step 2: Run** `npm test`. Expected: all pass.
- [ ] **Step 3:** Load http://localhost:5174, edit a task, an activity colour, a tag, a goal, a habit, a subscription; check each sticks after reload. Check the browser console has no errors.
- [ ] **Step 4: Commit** `Dialogs write to the current state, not the one they opened with`.

### Task 4: Changelog, design note, push

**Files:**
- Modify: `CHANGELOG.md` (new `## Unreleased (product)` section at the top, under **Fixed**)
- Modify: `docs/superpowers/specs/2026-12-11-lost-edits-design.md` (deleted items: toast instead of skipping quietly)

- [ ] **Step 1:** Write the entry: edits sometimes not sticking (new tasks, steps, activity colours, tags and other dialogs), and sync no longer re-downloading its own upload.
- [ ] **Step 2: Run** `npm test`. Expected: all pass.
- [ ] **Step 3: Commit** `Changelog: lost edits fix`, then `git push -u origin product`.
