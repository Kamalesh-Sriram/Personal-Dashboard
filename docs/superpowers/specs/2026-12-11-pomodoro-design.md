# Pomodoro sessions: design

Date: 2026-12-11. Size: a project. Branch `product`. Status: written for Kamalesh's approval.
Mockup (approved, standalone): `docs/superpowers/specs/2026-12-11-pomodoro-session-mockup.html`.

## Intent and why

The dashboard is becoming a product for 18 to 30 year olds into productivity and gamification, mostly on phones.
Many of them already work in Pomodoro blocks. Today the dashboard only has Lock in: an open-ended timer on one task,
where starting a break counts as an escape (challenged, resets the combo). Pomodoro sessions give those buyers the rhythm
they know, and a ladder (blocks that shrink as focus wears down: 50/10, 40/10, 30/10, 20/10, 10/10) gives them something
no other app has (none found in research). Kamalesh's own notes add the deeper reason: his weak point is starting, and the
pull of food and naps at the moment work should begin. So the session must make the next start one tap, and make a break
that quietly turns into an escape visible.

## Goals

- Pomodoro is a mode users switch to; Lock in stays the default and unchanged.
- Presets to start from: Classic (25/5, longer break after four), 50/10, 52/17, Custom. An optional ladder.
- The session adapts to the user's focus: Keep going when focus is strong, break early when it fades, break sized to the work.
- A session carries its own task list; finishing a task starts the next at once, the countdown carries on.
- Time lands on the right activity: each task's activity runs while it is selected; breaks run the Break activity.
- Planned breaks are earned; a break that overruns becomes an escape. The combo is shown and pumps as tasks are finished.
- Phone alerts at block end and break end, even with the app closed (where push is set up).
- In open Lock in mode, finishing a task offers the next one with one tap.

## Non-goals

- Learning from focus ratings to suggest block lengths (option B, planned for later; ratings already exist per session).
- Pausing a block. Classic Pomodoro has no pause; Stop or Break now covers it.
- New XP for completed blocks. Pomodoro changes the rhythm, not the scoring.
- Editing ladder colours, white noise, site blocking, social sharing.

## Anti-goals (a failure even if it works)

- Logging focus time that did not happen (for example auto-starting the next block while the user is away).
- A planned break that silently turns into a nap with no trace.
- Losing an edit or a session when sync or another tab replaces the state (the bug just fixed: every write finds its target by id).
- A screen that feels like a generic timer app: no glow on everything, no decoration that says nothing.

## Constraints

- Plain JS modules, no build step, no new dependencies. `engine.js` and the new logic module stay DOM-free and tested (`npm test`).
- Store facts, derive everything else. The session is a log of what happened; the countdown, phase, break length, ladder step, overrun and combo are derived.
- Sync merges item by item with edit stamps (`_m`) and tombstones; anything new in the document needs a merge rule and a test.
- UI text in UK English that reads like a person talking to you: full sentences, second person, plain words; no em dashes, no emoji, no explanatory captions on the screen (Kamalesh's style rules, which replaced the old cold mission-control voice).
- Buttons are tinted glass with an accent border and a lit edge, never solid colour blocks.
- Works fully offline and with sync off; phone alerts need sync plus a push subscription (and on iPhone, the app installed to the home screen).
- Privacy: nothing new leaves the device except the existing push queue rows.

## Approaches considered

- **A. Session as facts in the synced document, a DOM-free module derives everything. (Picked.)**
  Start on the laptop, see the break on the phone; overruns and "Gave in" sync; every rule is tested in Node.
  Costs the most up front, plus one merge rule.
- B. Timer state on each device only, logic in the focus view. Smaller, but devices disagree and screen code cannot be tested (how the lost-edits bug hid).
- C. Breaks as Break sessions with a planned flag, logic spread through existing timers. Reuses timers, but every escape statistic and combo check would need its own exception.

Kamalesh picked A, then extended it: breaks are logged under the Break activity (so the timeline is honest), which A handles
with one flag on those sessions and three exceptions (combo, break challenge, idle reminders).

## Decided by Kamalesh

1. Lock in (open-ended) stays the default; breaks there stay escapes.
2. Pomodoro is switchable, with presets Classic, 50/10, 52/17, Custom; the ladder is an optional add-on. Everything customisable: focus length, break length, ladder steps, the lock time.
3. Adaptation, option C: now, the user steers (Keep going or Break at block end) and the break is sized to the work; later, suggestions from ratings.
4. Break overrun, option B: planned breaks are earned (no challenge, combo holds); at break end an alert with a one-tap start; past a short grace the overrun counts as an escape (combo drops, "Gave in" +1). With the rival switched off it was to be only the alert; superseded by 12 below.
5. When the ladder finishes and the task is still open: ask "Long break, then 50/10 again", "50/10 now", or "Stop".
6. In Pomodoro mode the Lock in button reads "Lock in · Pomodoro". The session has its own task list, filled from Today; adding creates a task in Today and puts it on the list; removing takes it off the session only.
7. The selected task's activity runs while it is selected (from its tag, else the default focus activity). Done stops it and starts the next task on the list; the countdown carries on. The user can pick any task on the list.
8. Breaks run the Break activity.
9. The combo pumps as tasks are finished inside a block (each finished task closes a session, which adds a link, as today). Show the multiplier.
11. Focus ratings (after the builder check): rate once per block. When a block ends, the panel with Keep going and Break also shows "How focused? 1 2 3 4 5"; the rating applies to every session in that block. No rating pop-ups inside a session. An unrated block pays as a 3/5, as today.
12. Overrun with the rival off (after the builder check): the overrun is always split off as an unplanned break and always drops the combo. Only the "Gave in" count depends on the rival being on and break challenges applying (`settings.breakCheck`).
10. The screen (see the mockup): "Deep work · Study" top left, combo top right; a ring in the Finance donut's style with only the time inside; one arc per ladder block sized by its minutes, each block its own colour; breaks as thin green links; inside the current block the time left stays anchored at the block's start and its far end shrinks back anticlockwise, with a white dot on that tip, while the session moves clockwise block after block; an overrun break turns red. Under the ring "Block 2 of 5 · 10 min break next". Then Now (task, time against estimate, steps, big tick) and Up next (tap to switch, tick to finish, swipe left or × to remove), Add a task, Stop session. A break screen: "Break · earned", the break countdown, "Back by 14:32 to keep your ×1.4", a Next up card with "Start block 3 now".

## Design

### Settings (`settings.focus`, a new "Focus timer" card)

```
focus: {
  mode: 'open',                      // open | pomodoro
  preset: 'classic',                 // classic | 50-10 | 52-17 | custom
  focus: 25, brk: 5,                 // minutes, the preset fills these; editing them makes it custom
  longBrk: 15, every: 4,             // a longer break after this many blocks (0 = never)
  ladder: { on: false, steps: [50, 40, 30, 20, 10], brk: 10, longBrk: 20 },
  grace: 2,                          // minutes after a break ends before it counts as an escape
  keepScreenOn: false                // Screen Wake Lock during a session, where the browser has it
}
```
Presets: classic 25/5 (long 15 every 4), 50-10 (long 20 every 3), 52-17 (long 0), custom. The card also shows the existing
lock time (`settings.lockSecs`, today under Game) so it is found where people look for it. Defaults are filled by `normalize`.

### The session log (`game.pomo`, synced)

```
game.pomo = {
  id, _m,                            // edit stamp: the newer copy of the whole session wins a merge
  startedAt, endedAt: null,
  plan: { kind: 'preset' | 'ladder', focus, brk, longBrk, every, steps, ladderBrk, ladderLongBrk },   // frozen at start
  list: [{ c: cardId } | { t: goalTaskId }, ...],   // this session's tasks, in order; the selected one is the running activity's task
  phases: [{ k: 'f' | 'b', start, planMs, end: null, step, long: false, choice: null, over: false }]
}
```
- One phase is open at a time (`end: null`). Focus phases record `choice` when the countdown ends: `keep` (the user, or no answer)
  or `break`. A break phase records `over: true` once its overrun has been counted, so "Gave in" is counted once.
- Finished sessions move to `game.pomoLog` (last 60 days, same shape minus `list`), kept for the later suggestions and for review.
- Merge: `game.pomo` and each `pomoLog` entry are taken whole from whichever copy has the newer `_m` (like an activity's run state).
- Time itself stays where it is today: in activity sessions. A Break session started by a session carries `plan: <pomo id>`.
  When a break overruns, its Break session is split at the planned end plus grace: the first part keeps `plan`, the rest does not.
  Focus sessions recorded during a session carry `blk: <pomo id>:<phase index>`, so a block's rating can be applied to all of them.

### The logic module (`app/js/pomo.js`, DOM-free, tested)

Pure functions over the session log, settings and now; the views and notifications only read these. The builder names them; they must cover:
- the open phase and time left (or time over, shown as `+mm:ss` when the user keeps going);
- the planned length of the next focus block: the ladder's next step, else the length of the last focus block the user actually did (rounded to 5 minutes, 10 to 90), else the preset;
- the break length: work actually done times the phase's planned ratio (planned break / planned focus), rounded to whole minutes, at least 2; a longer break after every N blocks (preset) or after the ladder's last step;
- the ladder step and whether the ladder has finished;
- overrun: a break whose next focus block has not started by break end plus grace;
- the ring's segments (kind, colour index, start, end, state: done, current with fraction left, ahead, overrun) so the view only draws.

Actions that write go through small engine functions that find everything by id in the current state (the lost-edits rule):
start a session (from the Lock in button, list filled from Today), choose at block end, break now, start next block,
mark the selected task done, select or remove a task on the list, add a task, stop the session.

### When the session and the running timer disagree (Claude's call, from the builder check)

The running timer (the activities' run state) is the source of truth for what is running; the session repairs itself
from it in one place, run after every save and every merge, instead of every caller of `startActivity`, `stopRunning` and
`completeCard` having to know about sessions.
- Timer stopped elsewhere (Track's stop, another device, the day-turnover cleanup) while a focus block is open: the block ends at that moment and the session ends, as if Stop session had been pressed then.
- Another activity started from Track mid-block: a focus activity becomes the running work with no task selected (the block continues); a break activity (Meal, Nap, Social Media, Break) goes through the normal challenge as an unplanned break, and if taken the session ends.
- The selected task ticked done anywhere (Home, Tasks): same as the big tick, the next task on the list starts.
- "Lock in · Pomodoro" while an open-mode timer runs: that timer stops (as switching does today) and the session starts.
- Goal tasks can be on the list: entries are `{ c: cardId }` or `{ t: goalTaskId }`, so Lock in from Goals adds no card to the board.

### Game rules

- **Break challenge:** a Break started by a session skips `needsEscapeChallenge`.
- **Combo** (`comboWalk`): a Break session with `plan` does not reset the chain, and the gap to the next focus session is measured from that break's end. The overrun part (no `plan`) resets it as any escape does. Within a block, each finished task closes a session and adds a link, as today.
- **Overrun:** when detected (while open, or on next load), mark the break phase `over` and split its Break session; the unplanned part resets the combo. This always happens. Add 1 to `folds` and the week's folds only when the rival module is on and a break challenge would apply under `settings.breakCheck` (always; or during a campaign).
- **Ratings:** one rating per block, applied to every focus session tagged with that block; inside a session the per-session rating toast is not shown. Unrated pays `UNRATED_RATE` (0.6) as today.
- **Rest days:** a session still works; nothing is counted against the user.
- **No new XP.** Focus time scores exactly as today.

### Screens

- **Lock in button** (Home, Tasks, Goals, the `l` shortcut): in Pomodoro mode reads "Lock in · Pomodoro" and starts a session; on a task, that task goes first on the list.
- **Session screen** (the existing `#focus` overlay, full screen on phones): as in the mockup. Under the ring, "Block 2 of 5 · 10 min break next" (without the ladder: "Block 3 · 5 min break next", and the ring is one arc for the current block).
  - When the countdown ends: sound, vibration where allowed, and in place of the caption a small panel: "How focused? 1 2 3 4 5" and two buttons, "Keep going" and "Break · N min". No answer means keep going; the time counts up as `+mm:ss`. A block that ends another way (Break now, Stop session) offers the same five-step rating once, on the next screen.
  - After the lock time a quiet "Break now" link appears (focus fading): it ends the block and starts a break sized to the work.
  - The big tick on Now marks the task done (pace XP and steps as today), stops its activity, starts the next on the list. Up next: tap a row to switch (the current task's time closes, as switching does today), tick to finish, swipe left on touch or × with a mouse to remove. "Add a task" adds to Today and to the list. If the list runs out mid-block, the block keeps running under the default focus activity and Now reads "No task picked. Just work."
  - Combo chip: `×1.4` with small bars for the links in the current chain; the next bar shows what finishing the current task adds.
- **Break screen:** "Break · earned", the break countdown in the ring (its green link draining), "Break 2 of 4 · block 3 is 30 min", "Back by 14:32 to keep your ×1.4" (clock time of break end plus grace), a Next up card with "Start block 3 now" (ends the break early), the rest of the list, End session.
- **Ladder finished** (task still open): "Long break, then 50/10 again" / "50/10 now" / "Stop". Restarting begins the ladder from its first step.
- **Open mode, next task:** after "Mark task as done" in the focus view or a tick elsewhere, a toast "Next: <top of Today>" with a "Lock in" button.

### Notifications

Planned in `notify.js`'s existing day plan (rebuilt from the state whenever its fingerprint changes, so stopping a session withdraws them):
block end ("Your block is done. Keep going, or take N minutes off."), break end ("Your break is over. Next up: <task>."), and
grace end ("Come back now. After this, your break counts as an escape."). New `settings.notify.pomo` toggle, on by default. While the app is open the
same moments play a sound and show in the screen; no duplicate toast.

### Visual direction (from /frontend-design and /unslop)

- Product: a focus timer inside a dashboard that keeps score against your own record, for people who work from their phones.
- Character: exact, cold, a little competitive.
- World: an instrument panel at night; telemetry.
- Moment: the ladder ring. It carries all the colour; the chrome around it stays quiet.
- Signature: the white dot riding the tip of the time left.

Polish applied to the approved mockup when building (it is mostly designed already, so this is polish, not a redesign):
- Glow only on the current arc. No glow on the combo bars, the dot is a plain light point, no radial colour wash behind the screen (use the overlay's existing background).
- The Now card is a flat tinted surface with a hairline, not a gradient.
- Colours come from CSS custom properties (`--blk-1` to `--blk-5`, `--brk`, `--over`), defined for dark and light themes, so the later light-theme pass works without touching this screen.
- Numbers use tabular figures; the time uses the mono face. Labels follow the app's current label style for now; sentence case versus tracked capitals is decided app-wide in the design pass.
- Motion: the ring tween is driven by time, not CSS keyframes; one ease for state changes; with reduced motion the ring updates in steps and nothing glides.

### Phone behaviour (from /mobile-native)

- The overlay uses `100dvh`, pads with `env(safe-area-inset-*)` (needs `viewport-fit=cover`), and `overscroll-behavior: contain` on its list.
- Up next rows: `touch-action: pan-y` so a horizontal swipe removes and vertical still scrolls; press feedback on `:active`; hover styles only under `(hover: hover) and (pointer: fine)`; controls `user-select: none`.
- The countdown is always computed from timestamps, never from counting ticks, so it is right after the phone sleeps or the tab is frozen.
- Optional Screen Wake Lock while a session runs (`settings.focus.keepScreenOn`), released on break end and stop.
- Checked on a real phone before release (iPhone installed to the home screen, and Android Chrome).

### Testing

- `tests/pomo.test.mjs` (Node, no DOM): phase and time left; Keep going; Break now; break sized by ratio; long break every N; ladder steps and finish; next block length after keep going; overrun detected and counted once; overrun split of the Break session; combo bridging a planned break and resetting on overrun; finished task moving to the next on the list and the countdown untouched; merge of `game.pomo` by `_m`; ring segments for the frames in the mockup; a session survives a state replace from another tab (the lost-edits rule).
- Browser on localhost (fresh port, test data only): a full ladder run with time shortened, phone width 375, swipe to remove, alerts.

### Skills to use when building

frontend-design and unslop (screen), dataviz (the ring), gestures (swipe), mobile-native (above), an accessibility review
(ring has an accessible label with block and time left, focus order, contrast), break-ui on the finished screen,
and superpowers' test-driven development and final review as before.

## Left to the builder

- Function names and file split inside `pomo.js`, as long as it stays DOM-free.
- Exact copy of alerts and buttons within the voice above (full sentences, for example "Your break is over. Next up: Email supervisor.").
- Style rule check (added before building): the mockup's solid "Start block 3 now" becomes tinted glass in block 3's colour.
- The 50-10 and 52-17 long-break defaults, the block colour values per theme, the swipe threshold.
- Where in Settings the Focus timer card sits (proposal: top of the "Your day" tab).

## Later

- Suggestions from focus ratings and early stops (option B): a suggested starting length and next-block length.
- Editable block colours.
