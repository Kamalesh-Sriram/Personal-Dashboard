# Plan: time on goals (small fix)

Spec: `docs/superpowers/specs/2026-12-12-time-on-goals-design.md`.

1. Test (tests/pomo.test.mjs): a session on a card with `goalTask: 'gt1'` runs with `runCardId` c1 and `runTaskId` gt1. Watch it fail. Fix `runEntry` in `app/js/pomo.js`.
2. Test (tests/pomo.test.mjs): a recorded session with only `cardId` of a goal-linked card counts in `E.taskMs('gt1')`; a session with both ids counts once. Watch it fail. Fix `index()` and `taskMs` in `app/js/engine.js`.
3. `npm test` all green, review by a fresh agent, commit on `product`.
