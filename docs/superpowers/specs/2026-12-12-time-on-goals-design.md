# Time on goals: Pomodoro time on goal-linked board cards

Approved by Kamalesh on 2026-12-12: "Do the small fix only. I want whatever time was recorded during the pomodoro session on a milestone/task to also be added to the goals timer that already exists."

## Intent
The Goals tab already sums time per task, milestone and goal from sessions that carry a `taskId`. Pomodoro sessions on a goal task or milestone already carry it. A board card sent over from a goal (`card.goalTask`) is the gap: Lock in records both `cardId` and `taskId` (flows.js), but a Pomodoro session records only `cardId` (pomo.js `runEntry`), so that time never reaches the Goals tab.

## Goals
- New Pomodoro time on a goal-linked card counts for its goal task, milestone and goal.
- Past Pomodoro time on such cards counts too, as long as the card still exists.

## Non-goals
No new UI, no targets, no change to the Goals tab layout, no data migration.

## Approaches
1. Record the link at the source only (pomo.js). Simple, but past sessions stay missing.
2. Map at read time only (engine `index()`): sessions with a `cardId` and no `taskId` count for the card's `goalTask`. Covers history, but time disappears from the goal if the card is later cleared off the board.
3. Both (chosen): the source fix makes new sessions durable; the read-time mapping picks up history.

## Design
- `pomo.js runEntry`: for a card entry, pass `taskId: f.card.goalTask` when `E.findGoalTask(f.card.goalTask)` resolves, like `flows.js` Lock in.
- `engine.js index()`: build `cardId -> goalTask` from `S().cards`; a session with `cardId`, no `taskId`, and a linked card is indexed under that goal task. Sessions that already carry a `taskId` are unchanged, so nothing counts twice.
- `taskMs` live part: a running timer with `runCardId` linked and no `runTaskId` counts the same way (only reachable for a session started before this change).
