# Edit mission window and the Ops channel: design

Date: 2026-12-11. Size: a small change. Approved by Kamalesh on 2026-12-11. Branch `product`.
Mockup: `.superpowers/brainstorm/1692-1797024961/content/agent-dialogue.html` (option 3, Ops channel).

## Intent

The morning window carried a block of numbers (level, yesterday, the rival today, average start delay) that Kamalesh does not want there,
and the rival's message everywhere sat in a tinted box with a coloured left edge, a template look. He wants the rival to read like a
futuristic agent talking to you: a secure channel that types its line, in the spirit of film interfaces and Jarvis.
Later (not now) this grows into an agent that gives direct feedback with a customisable personality (roadmap, Ideas for later).

## Decided by Kamalesh

- Edit mission: title by time of day, "Good morning|Good afternoon|Good evening. What is your mission for today?". Only the message, no
  level / yesterday / rival today / average start delay block. Labels: "Critical · The one thing to get done today", "Primary · Up to
  three main tasks", "Fallback · The least you'd like to do today". No "Having a fallback..." hint.
- The message everywhere (Edit mission, the break check, under the Home dial) becomes the Ops channel: signal bars,
  "Secure channel · <rival name>", timestamped lines "08:58 SHADOW> ...", a faint scan line, the theme colour (red in War Mode).
- The cursor shows only while a line is typing; finished lines show no cursor.
- The box can expand to today's full log and collapse again. Only today's lines are kept.

## Approaches

- **A. Record what was said (picked).** `say(kind, vars)` returns the line already said today for that situation, or picks one with the
  existing `voice()` and appends it to today's log. The message stops changing on every redraw, and the log is real.
- B. Log every `voice()` call. Home calls it on every render: the log would fill with noise and the line would still flicker.
- C. Log only on screen, in memory. No log across reloads or devices; the expand view would be empty after a refresh.

## Design

- State: `game.voiceLog = { date, lines: [{ at, kind, text }] }`. A new day replaces it (only today kept). Merge: same date: union of
  lines by `kind` (earliest `at` wins, so both devices settle on one line per situation), sorted by `at`; different dates: the later date wins.
- `say(kind, vars) -> text` in engine.js (DOM-free): '' when the rival's voice is off; otherwise today's line for `kind` or a new one
  appended (saved quietly, it is housekeeping). The rival's name and `{vars}` are filled as `voice()` does.
- The channel component (string builder, used by flows.js and home.js): the bar (signal bars, "Secure channel · <name>", an
  expand button with an accessible label), the latest line, and when expanded all of today's lines, oldest first. A line the screen has
  not shown before types out with a cursor that disappears when it finishes; lines already seen (tracked in memory for the page's
  life) appear at once. Reduced motion: no typing, no scan line. Colours only from theme tokens; glow only on the signal dot.
- The old `.quote` style goes; notifications and toasts keep plain text.

## Non-goals

Changing the rival's words, phone notifications, or the voice settings. Direct-feedback personality (later).

## Left to the builder

The expand control's icon, the typing speed (fast enough to read along, about 30 ms a character), exact spacing, and where the strip sits
under the Home dial.
