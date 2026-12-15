# Campaign mode v2: rules that make you lock in (design spec, task 61)

Status: design only. No code. Opus draws the mockups, he approves, then it is built. Research: vault `Projects/Personal Dashboard/campaign-mode-research.md`.

## 1. Intent and why

His words: "Improve features of Campaign mode. Right now all it does is change the theme. I want it to make things harder and force users to actually lock in." His answer: rules the user picks when a campaign starts, from a list, plus Normal / Hard / War presets; rules locked until the campaign ends.

Why it matters for him: his procrastination is task initiation, and at the starting moment he reaches for food or a nap (vault: procrastination-escape-hatches). He chose "challenge and log" over a hard lock, and wants execution (promises kept) as the headline, not hours. For buyers: a campaign is the dashboard's one "I mean it" mode, so it must work for anyone's own window, targets and modules.

## 2. Goals, non-goals, anti-goals

Goals
- A campaign is a written contract: chosen rules, a length, a pledge, locked until the end.
- Every day inside it is judged against those rules, and a broken rule costs something real inside the app.
- The first 90 seconds get attention: the rules target starting, and the eat and nap escapes in particular.
- One bad day never kills the campaign.

Non-goals
- Blocking other apps or sites (a web app cannot). Money stakes, anti-charities and a referee (need payments and a backend; parked for v2).
- New currencies, loot, badges. Leaderboards.

Anti-goals
- Restart-on-any-miss (75 Hard). Punishing that deletes data. Rules the app cannot see (it must never claim to enforce what it only trusts).
- Making the campaign a trap: he must always be able to leave, just not on impulse.

## 3. What exists today

- State: `game.campaign {on, name, start, len, no}`, archive `game.campaigns[]`, `game.start` (scoreboard start). `game.days[date]` is the frozen verdict `{x,s,v:'W'|'L'|'R',ex,rd,h,tt,cb}` written by `settleDay`/`settlePending` (engine.js ~line 890), run on open for every ended day, so an unopened day still counts.
- Campaign today: red theme (`theme.js`, `boot-theme.js`, `tokens.css`), `breakCheck:'campaign'` and `notify.idle:'campaign'` options, the strip in `main.js renderStrip` (Day N of len, Record W-L, Exec 7d, days left, bar; Conclude button after the last day), Settings card (name, start date that can move backwards and restarts the scoreboard, length), `concludeCampaign` (Victory if W>L and exec avg >= 50, archives).
- Facts the rules can read: `sessionsOn(date)` (start, end, dur, isDeep, isEscape, `plan`), `focusMsOn`, `ttfbFor`, `comboWalk`, `missions[date]` (with `at`), `execScoreFor`, habits (`habitsDue`, history), `journal[date]` (debrief; `sm` social minutes), `isRest` / `restBudget` / `setRest`, `settings.window`, `settings.targets {hours:6, tasks:4}`, `settings.lockSecs` (90), `settings.restPerWeek` (1), the break challenge (`needsEscapeChallenge`, `HOLD_MS` 15 min, `breakWeek` folds/holds), `say(kind)` voices, the orb/island message queue, `notify.js`.
- Gaps: nothing checks anything; settings can be changed mid-campaign to cheat (target hours, window, rest days); rest days can be declared for past dates; folds are only counted weekly.

## 4. Approaches

A. Rule picker with presets (his choice). Many small rules, each with numbers, plus slips (a bounded budget of broken days). Most agency, most to build, fits any user. Mercy is explicit.
B. One intensity dial that fixes the rules for you. Least to build; no agency; hard to target his eat and nap problem.
C. A contract with money or a referee (stickK, Beeminder). Best evidence for stakes and witnesses, but needs payments and a server, and Carrera et al. show contracts can be used for comfort rather than change.

Pick: A, with B as the presets (Normal, Hard, War prefill the picker; Custom is the same picker). C is a v2 add-on: a referee link that sees the same daily verdicts.

## 5. The design

### 5.1 Campaign law (always on, not pickable)
These make the lock real and fair, whichever rules are picked.
1. Locked settings: at signing, a snapshot is stored `snap {hours, tasks, winStart, winEnd, restPerWeek, lockSecs, breakCheck}`. During the campaign the app uses the snapshot for rule checks, and those Settings controls show a "Locked by your campaign" pill and cannot be changed. This stops lowering the target hours to cheat.
2. No backdating: the start date is today or tomorrow. The old "change start date" control is removed while a campaign runs.
3. Settled days are frozen: no editing sessions, mission, rest or journal of an ended campaign day (except force majeure, below).
4. Rest days still exist and excuse every rule (verdict R, no slip). Inside a campaign: capped at `min(restPerWeek, preset cap)` per 7 days, and declared only before a third of the window has passed (cannot be declared at 8pm after a failed day). Past dates cannot be declared.
5. Force majeure: real emergencies (illness, travel). N per campaign (Normal 2, Hard 1, War 1), each needs a typed reason, usable for today or yesterday until today's start deadline. Excuses the day like rest and does not count against the weekly rest cap. The reason is printed in the record.
6. The 7-day easing delay (Beeminder's akrasia horizon): making a rule harder or adding one is instant. Removing or loosening a rule, or ending early, is requested and takes effect 7 days later (or at once if fewer than 7 days remain, if slips are exhausted, or within the first 24 hours of signing). The record notes "eased on day N". Ending early is always possible, never impulsive.

### 5.2 Brainstorm: 28 rule ideas a web app can enforce
Grouped; "v1" = in the list below, "later" = cut for now with the reason.

Starting (the activation-energy group)
1. First block by a deadline after the window opens. v1.
2. Work before food: no break (escape) session before the first Deep block of 15 minutes. v1 (his eat and nap hatch).
3. Mission declared by a deadline. v1.
4. Start with a lock-in: the lock-in hold raised so exiting a timer needs 3, 5 or 10 minutes first (uses existing `lockSecs`). v1.
5. Pre-commit the first task the night before. Later: needs the debrief to ask it; overlaps rule 3.
6. A "start now" button on the day-open orb message. v1, not a rule (a support).

Volume
7. Focus floor in Deep hours. v1.
8. One long block (single session of 40, 50 or 60 minutes). v1.
9. Minimum number of 25 minute blocks. Later: overlaps 7 and 8.
10. Combo chain of 3 once a day. Later: combo gap rules are already fiddly.
11. Tasks completed (`targets.tasks`). Later: gameable by splitting tasks.
12. Average focus rating at least 3. Later: self-rated.

Accountability
13. Mission delivered at a percentage (`execScoreFor`). v1.
14. Debrief saved each day. v1.
15. Habits done at a percentage of those due. v1.
16. Daily re-read of the pledge. Cut: a ritual that becomes noise.
17. Weekly self-review during the campaign. Later: ties to the Review redesign (task 63).

Against the escapes
18. Break challenge forced on (cannot be set to off) and a cap on folds per day. v1.
19. Break time budget per day (minutes of escape activities, so also naps). v1.
20. No stutter: cap on Deep blocks under 5 minutes per day (starting and bailing). Later: needs tuning data.
21. Social media minutes cap (uses the debrief `sm`; honour system, and the record says so). v1 but labelled "self-reported".
22. Nap rule as its own thing. Folded into 2 and 19.

Rhythm
23. Bedtime and wake rules. Later: belongs to the sleep system (task 62); when it exists, a rule "in bed by" can plug into the same list.
24. Work only inside the window (hours outside do not count). Later: window-edge cases (working day past midnight).
25. Rest cap and early declaration. In the law, not a pickable rule.

Consequences and mercy
26. Slips (a budget of broken days). v1, in the law of the preset.
27. Make-up days (each full slip adds a day, capped). Later: lengthens the pain, hard to keep fair with rests.
28. Money, anti-charity, referee. Out of scope.

### 5.3 The v1 rule list (11 daily rules and 1 setting rule)
Each rule: id, behaviour, numbers as Normal / Hard / War, how it is checked, penalty (see 5.4), presets. `T` is the snapshot target hours (min 1), `W0` the window opening.

| id | Behaviour | Normal / Hard / War | Check at day end and live | Core |
|---|---|---|---|---|
| `start` | Start your first Deep block within N minutes of the window opening | 60 / 30 / 20 min | `ttfbFor(date) <= N`; live: broken once `W0+N` passes with no Deep session | no |
| `food` | No break before the first Deep block of at least 15 minutes | off / on / on | no `isEscape` session starts before the start of the first Deep session with dur >= 15 min; an escape taken after it is fine | no |
| `mission` | Declare the day's mission within N minutes of W0 | 60 / 30 / 15 min | `missions[date].at <= W0+N` | no |
| `floor` | Deep focus at least a share of T (rounded to 15 min, at least 1 h) | 75% / 100% / 125% | `focusMsOn(date) >= share*T` | yes |
| `long` | One single Deep block of at least N minutes | off / 50 / 60 | any Deep session dur >= N | no |
| `breaks` | Escape time (breaks, naps) at most N minutes in the day | 90 / 60 / 45 | sum of `isEscape` session dur | no |
| `folds` | The break challenge is forced on and you fold at most N times a day | 2 / 1 / 0 | `game.foldDay[date] <= N` (new daily count, see 5.7) | no |
| `debrief` | Save the evening debrief before the day closes | on / on / on | `journal[date]` has a saved debrief | no |
| `exec` | Mission completion at least N percent (War: and the critical objective done) | off / 70 / 80 | `execScoreFor(date) >= N` (and `m.c.done`) | yes |
| `habits` | Habits done at least N percent of those due (skipped if none are due) | off / 90 / 100 | `habitsDue` against `history` | no |
| `social` | At most N minutes of social media logged | off / 30 / 15 | `journal[date].sm <= N`; self-reported | no |
| `lock` | Setting rule, not daily: lock-in exit gate raised to N seconds and locked | 180 / 300 / 600 | enforced in the timer UI, never judged | n/a |

Hidden by module: `mission`, `exec` need the mission module; `habits` needs habits; `folds` and `food` need the break challenge; if `modules.shadow` is off the W/L forcing in 5.4 is skipped. Rules the user cannot satisfy because they use no such feature are not offered.

Presets
- Normal (7 rules): start, mission, floor, breaks, folds, debrief, lock. Slips 20% of length. Force majeure 2. Default length 30 days. Own theme kept (red strip only).
- Hard (11 rules): all but social. Slips 12%. Force majeure 1. Default 30. Red theme.
- War (12 rules): everything. Slips 7%. Force majeure 1. Default 60 (Lally: about 66 days for a habit). Red theme.
- Custom: any selection and any numbers inside these bounds: at least 3 rules, one of which must be `floor` or `exec` (a campaign about nothing is refused); numbers may not go softer than the Normal column, so no rule can be made trivial.

Slips = `round(length * pct)`, minimum 2 (30 days: 6, 4, 2; 60 days: 12, 7, 4).

### 5.4 A day, a failed day, mercy
- Day verdict, frozen at settlement into `game.days[date].cr = { b:[broken rule ids], c: slipCost, fm?:1 }` (rest sets `v:'R'`, force majeure `fm:1`; neither costs).
- Slip cost: 0 if every rule held; 0.5 if exactly one rule broke and it is not a core rule (floor, exec); otherwise 1. The half slip is the answer to the abstinence violation effect: a missed 9:30 start does not make the whole day worthless, and the orb says so.
- A full slip forces the day to `L` on the scoreboard whatever the XP, and adds -2 reputation on top of the usual. A half slip leaves the XP verdict alone and adds -1 reputation. A fully held day adds +1 reputation (no new currency). Nothing is deleted; XP and the Shadow are untouched.
- Live status shows a rule as Held, Open, At risk (last 15% of its time or hours) or Broken immediately, so he gets the truth at once, but the cost only lands at settlement. A rule that breaks early in the day leaves the remaining rules fully worth doing, which is the point.
- Slips exhausted: the campaign carries on (no restart), is marked "Past the line", and will end as a Defeat. He may end at once with no delay.
- Nothing opened on a day: settled as broken, as the app already does for unopened days; force majeure for yesterday covers a lost phone.

### 5.5 Screens

Starting a campaign (a house window, orb in the header; on a phone full width, rows stacked; on desktop two columns: rules left, summary right). Opened from Settings > Campaign and from the strip when none runs. Four short steps, the orb asking one thing each.

Step 1, the orb says: "How hard should this be?"
```
[ Normal | Hard | War | Custom ]        (sliding pill)
Normal: 7 rules, 6 slips, 30 days.
```
(The one line under the pill is status that changes with the choice, not a caption.)

Step 2, the orb says: "These are your rules. Take out the ones you will not keep, and raise the ones you will."
```
Start the first block within        [ - 30 min + ]        [on]
No break before your first block                          [on]
Declare your mission within         [ - 30 min + ]        [on]
Focus at least                      [ - 6 h 00 + ]        [on]
One block of at least               [ - 50 min + ]        [on]
...
```
Each row is a toggle plus a stepper bounded by 5.3. Rows below Normal's numbers are disabled with the tinted pill "Too soft". Numbers are shown for the user's own window and target (6 h comes from the user's setting).

Step 3, the orb says: "How long, and when do you begin?"
```
Length   [ 14 | 30 | 60 | 90 ]  or type (7 to 120)
Starts   [ Today | Tomorrow ]      Ends Wed 14 Jan
Name     Hard campaign
```
Today is offered only before a third of the window has passed; otherwise only Tomorrow.

Step 4, the orb says: "Write it down. This is the line I will read back to you when it gets hard."
```
Your pledge     [ I will lock in, even when I am tired or hungry.        ]
When I feel hungry or tired at the start I will  [ stand up, drink water, and begin with five minutes. ]
[ Hold to sign ]
```
The pledge is one line, prefilled with a suggestion, editable. The if-then is a second field (implementation intention) with three tap-to-fill suggestions. Hold to sign is a 1.5 second press that fills the button's own edge, tinted glass, no solid block; releasing early does nothing. Summary above it: "5 rules, 6 slips, 30 days. These are locked until 14 January."

After signing the red theme comes on (Hard, War) and the orb says: "Signed. Day one starts tomorrow at 06:00."

Daily view during a campaign
- The strip (existing, under the top bar, same tuck behaviour) now reads: `Hard campaign · Day 12 of 30 · Held 11 · Slips 1.5 of 4 · Today 3 of 5` and the same days-left bar. The old Record W-L is replaced by Held and Slips (open question 5). Tapping the strip opens the Campaign window. Hidden on Settings as before.
- The Campaign window (house window, orb header "Day 12 of 30. Three of five rules held so far."): one figure, slips left in mono (`2.5` of `4`), one chart, a bar per day of the campaign (held in the accent, half slip in amber, full slip in red, rest and force majeure in grey, today outlined, future dim; bars not dots). Below, one row per rule with today's state and its own thin progress bar: "Start by 09:30" Held 08:52; "Focus floor" 3 h 10 of 6 h (bar); "Breaks" 25 of 60 min; "Folds" 0 of 1. Bottom row: "Ask to ease a rule" and "Declare force majeure".
- Home has no new card (it is already full). The orb and island carry the campaign:

Orb and island lines (spoken, full sentences; each uses `say(kind)` so one line a day shows everywhere; all are registered in `VOICE_KINDS` so he can rewrite them in Settings)
- Day open, `campaign-open`, with Start: "Day 12 of 30. Five rules today, and the first one is a block started by 09:30. Shall we start now?"
- Ten minutes before a deadline, `campaign-risk`: "Ten minutes left to start your first block. Food can wait until after it."
- Break asked early (if `food` or the challenge applies), `campaign-escape`: "You asked for a break before your first block. You wrote that when you feel hungry you would stand up, drink water and begin with five minutes. Begin now."
- A fold, `campaign-fold`: "You took the break anyway. That is one fold today, and your limit is one."
- Start missed, `campaign-half`: "The start window has closed, so today costs half a slip. The day is not lost. Your focus floor is still open, and that is the rule that matters most."
- Evening risk (floor short, 90 minutes before window end): "You have 1 hour 40 minutes left in the window and 2 hours 10 still to log. It is possible. Start now."
- Day held, `campaign-held` (next morning): "Yesterday held. All five rules, eleven days in a row."
- Day broken, `campaign-broken`: "Yesterday broke the focus floor. That is a slip, and you have three of four left. Same rules today."
- Final three days, `campaign-late`: "Three days left. You have used one slip and a half. You can still win this."
- Slips gone, `campaign-out`: "You are out of slips. This will end as a defeat, but finish it and the record will show the truth."
- Force majeure: "Noted. Rest, and come back tomorrow."
- End, `campaign-end`: "Campaign over. Twenty-seven days held out of thirty. That is a victory."
The pledge line is read back by the orb in the `campaign-broken` and `campaign-escape` windows.

Break challenge in a campaign: the existing challenge window (work 15 minutes first) shows his if-then line as the orb's dialogue; Fold and Hold are both still available (he chose challenge and log), but a fold is logged in `foldDay` and judged by `folds`.

Notifications: `notify.js` schedules the deadline reminders (start, mission) and the evening risk line, respecting the existing rate limits and the "island shows only the timer while one runs" rule.

The end and the record
- On the last day plus one the strip shows Conclude (as now). Concluding opens the Campaign record window, orb: "Campaign over. Twenty-seven days held out of thirty."
- Outcome: Victory if slips used <= allowed; Defeat if exhausted; "Stood down" if ended early (with the day). Replaces the exec-average rule so it is judged by what he signed.
- Window content: one figure (days held out of length); one chart (held percentage per rule as horizontal bars, red where weak); beneath, hours, longest held run, slips used, rests, force majeure reasons, and his pledge line with the signing date. The record is archived in `game.campaigns` and listed under Review (the Settings text already says so).
- The theme returns to his own on conclusion, as now.

### 5.6 Settings
The Campaign card shows, while on, a read-only rules summary and Conclude/ease requests; the old name, start and length fields leave it. The Game section's Challenge a break and Lock-in seconds and the target, window and rest controls show "Locked by your campaign" while it runs.

### 5.7 Data and engine

State (all additive, `store.js` defaults; merge rules in `merge.js`):
- `game.campaign` gains `preset`, `rules {id: number|true}`, `slips` (allowed), `fm` (allowed force majeure) and `fmUsed {date: reason}`, `pledge {text, ifThen, at}`, `snap {...}` (5.1), `eased [{id, to, at, effective}]`.
- `game.days[date].cr = { b:[ids], c:0|0.5|1, fm:1? }` frozen at settlement.
- `game.foldDay {date: n}` (increment where `pomo.js` and the break challenge already add to `folds`).
- `game.campaigns[]` archive entries gain `preset, rules, slips {allowed, used}, held, half, broken, rest, fm, byRule {id: {held, n}}, pledge, outcome ('Victory'|'Defeat'|'Stood down'), len`. Keep `verdict` for `serviceRecord`.
- Merge: the campaign object resolves by `no`, then by the latest `pledge.at` (rules are immutable after signing; only `eased` merges as a union by id and `fmUsed` as a union by date, later wins); `foldDay` merges per date by max. Tests required.

Engine functions (`engine.js`, CAMPAIGN section, pure and Node-tested):
- `campaignRules()` the active rules with snapshot numbers; `ruleStatus(id, date)` returns `{state:'held'|'open'|'risk'|'broken', now, goal, deadline}`; `campaignToday()` summary; `campaignStanding()` `{held, half, broken, rest, fm, slipsUsed, slipsLeft, past}`.
- `settleCampaignDay(date)` called from `settleDay` after the XP verdict; applies 5.4 (forced L, reputation).
- `startCampaign({preset, rules, len, start, name, pledge})` validates 5.3 bounds, snapshots, signs; `requestEase(id, to)`; `declareForceMajeure(date, reason)`; `concludeCampaign()` extended.
- `main.js renderStrip` and a new `campaign-view.js` (house window) are the only view changes; voices in `engine.js VOICE`.

Ties: XP and the Shadow are unchanged (no raising the rival; he wants him fair). Reputation and the W/L record carry the penalty as in 5.4. The Pomodoro ladder produces the 50 minute blocks `long` asks for. `serviceRecord().campaigns` still counts the archive.

## 6. Edge cases
- Window past midnight: dates are working days (`today()`), so deadlines are `W0+N` on the working day.
- Starting today after the window has opened: refused beyond a third of the window; "Tomorrow" only.
- Two devices: settlement is idempotent per date and `game.days` already merges; the campaign's frozen rules never change on the other device.
- Clock changes and travel: nothing can stop a changed device clock. Said plainly, not defended.
- Manual time entries and splits: they count to `floor` but never to `start`, `long` or `food`; if sessions do not carry a manual flag today, the builder adds one. Editing sessions on settled campaign days is blocked.
- Modules switched off mid-campaign: locked while on (part of the snapshot).
- Rule he cannot meet on a rest day or holiday: rest day or force majeure.
- A campaign with `modules.mission` off: mission rules are not offered.
- Sale: any user's numbers come from their own window and targets; a user with a 3 h target gets a 2 h 15 Normal floor, never a fixed 6.

## 7. Left to the builder
Exact stepper UI, hold-to-sign gesture details (use the gestures skill), the half-slip display (2.5 of 4), mobile layout of the rule rows, voice lines for the other registers, copy for the `Too soft` pill, tests listed here: each rule's check with fixtures, settlement idempotence, easing delay, force majeure, rest cap, merge of `cr`, `eased`, `foldDay`, preset bounds.

## 8. Open questions for him
1. Should a broken day force a loss on the scoreboard and cost reputation, or should slips alone carry the penalty? Recommend: both, as in 5.4, because slips alone are only a counter.
2. Early exit: 7 day easing delay and a free exit once slips are gone, or no exit at all? Recommend the delay; a lock with no exit makes people abandon the app.
3. Red theme for every campaign, or only Hard and War (Normal keeps his own theme with just the strip)? Recommend Hard and War red, since Normal is meant to be livable.
4. Strip: replace Record W-L with Held and Slips while a campaign runs? Recommend yes; the W-L still shows on Home.
5. Rest days inside a campaign: only declared before a third of the window has gone, no past dates. Too strict? Recommend keep it; it is the exploit the app otherwise has.
6. Force majeure counts (2, 1, 1) and "yesterday allowed". Recommend as written.
