# Edit Mission and Ops Channel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cleaner Edit mission window and the rival's message shown everywhere as a typing "Ops channel" that keeps today's lines.

**Architecture:** A DOM-free `say()` in engine.js records one line per situation per day in `game.voiceLog` (merged by situation); a string-building channel component renders it in the Edit mission window, the break check and under the Home dial.

**Tech Stack:** plain ES modules, no build step, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-ops-channel-design.md`

## Global Constraints

- No new dependencies; engine.js stays DOM-free and tested in Node; every write finds its target in the current `S()` (the lost-edits rule).
- UI copy UK English, spoken, no em dashes, no emoji, no explanatory captions; colours only from theme tokens; glow only on the signal dot.
- Reduced motion (`prefers-reduced-motion` or `data-motion="off"`): no typing, no scan line.
- `npm test` stays green (162 at start).

## Review Focus

- Two devices both say a line for the same situation on the same day: after sync each shows the same single line (merge keeps the earliest). Test in Task 1.
- The day turns over: yesterday's lines are gone and the first line of the new day starts a fresh log. Test in Task 1.
- The rival's voice is off (`settings.shadow.voice === 'off'`): no channel is drawn anywhere. Task 2, browser check.
- A line containing markup characters from a user's own custom lines is escaped. Task 2.
- The Home re-renders every few seconds: the line does not change and does not type again. Task 2, browser check.

---

### Task 1: say() and today's voice log

**Files:**
- Modify: `app/js/engine.js` (next to `voice()`), `app/js/store.js` (`defaultState().game.voiceLog = null`), `app/js/merge.js` (game block)
- Test: `tests/engine.test.mjs` (or a new `tests/channel.test.mjs`)

**Interfaces:**
- Produces: `say(kind, vars = {}) -> string` ('' when the voice is off or the pool is empty); `todayLines() -> Array<{ at, kind, text }>` (oldest first, [] when the log is from another day); `game.voiceLog = { date, lines }`; merge rule as the spec says.

- [ ] **Step 1: Write the failing tests**: `say returns the same line all day for a situation` (two calls, same text, one line in the log); `say appends a new situation` (two kinds, two lines, oldest first); `a new day starts an empty log` (log dated yesterday, `say` → log dated today with one line; `todayLines()` before saying → []); `say returns nothing when the voice is off`; `merge keeps one line per situation, the earliest` (two copies of today with different texts for 'morning' → the earlier one; a later-dated log beats an earlier one, in both argument orders).
- [ ] **Step 2: Run** `node --test tests/<file>`. Expected: FAIL.
- [ ] **Step 3: Implement** `say`, `todayLines`, the default and the merge rule. `say` saves with `saveQuiet()`.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `Ops channel: say() keeps today's lines`.

### Task 2: The Ops channel and the Edit mission window

**Files:**
- Create: `app/js/channel.js` (string builder + the typing behaviour; the module may touch the DOM for typing, the markup builder stays a pure function)
- Modify: `app/js/flows.js` (`openBrief`: title by time of day, no `statusLines()`, the three labels, no fallback hint, channel at the top; `escapeChallenge`: channel instead of the quote), `app/js/views/home.js` (channel instead of the quote under the dial), `app/css/views.css` (remove `.quote`, add the channel styles), `CHANGELOG.md` (Unreleased (product), Changed)

**Interfaces:**
- Consumes: `E.say(kind, vars)`, `E.todayLines()`.
- Produces: `channelHtml({ lines, latestKind, expanded, name }) -> string` (pure, escapes every line) and `startTyping(root)` (types any line not yet seen on this page, cursor only while typing; respects reduced motion).

- [ ] **Step 1:** Load the frontend-design skill; build the component as in the mockup (option 3) with the spec's rules; replace the three `.quote` uses; time-of-day title (morning before 12:00, afternoon before 18:00, evening after; by the device clock).
- [ ] **Step 2:** A Node test for `channelHtml` (escapes `<b>` in a line; expanded shows all of today's lines oldest first; collapsed shows only the latest) in `tests/<file>`.
- [ ] **Step 3: Run** `npm test`. Expected: all pass.
- [ ] **Step 4:** Browser check on a fresh port (check `localStorage['hq.v5.state']` is empty before seeding; stop the server after): Edit mission (title, labels, no telemetry block, the channel typing once then no cursor), expand and collapse, the break check, Home (no retyping or change across re-renders), War Mode colour, reduced motion, voice off.
- [ ] **Step 5: Commit** `Ops channel: the rival speaks on a secure channel; cleaner Edit mission`.
