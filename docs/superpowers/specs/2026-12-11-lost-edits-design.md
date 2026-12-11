# Lost edits: design

Date: 2026-12-11. Size: a small change. Approved by Kamalesh on 2026-12-11.

## Intent

Edits sometimes do not stick (a new task, steps on a task, an activity colour, tags) and have to be made twice.
For a product people pay for, a dashboard that silently drops what you type is a trust killer. It also hits the owner's own copy.

## Cause (reproduced)

1. `sync.js` `pull()` compares the cloud row's `updated_at` with the stamp this device sent, as text.
   The device sends `...Z`; Postgres returns `...+00:00`. They never match, so after every upload the next sync
   downloads, merges and replaces the whole state object (`replaceState`).
2. Editors (`openCard`, `openTags`, `openActivity`, and others) keep the state or the item from when they opened
   and write to it on Save. After a replace that object is detached, so the write is lost.

Either half alone is a bug: (2) still bites on any real change from another device or another tab.

## Goals

- An edit made in any editor is kept even if sync, another tab or an import replaced the state while the editor was open.
- Sync stops re-downloading and re-merging its own upload.
- Tests prove both, using the real app code with a fake Supabase.

Non-goals: changing the merge rules, the data model or the sync protocol. Anti-goal: an edit from another device being overwritten by a stale editor.

## Approaches

- **A. Compare stamps as times, and have editors find their target by id at Save time. (Picked.)**
  Fixes the cause at both ends with small, local changes. Matches how the board's quick actions already work (`E.findCard(id)` at click time).
- B. Make `replaceState` keep the old objects and copy new values into them. Touches every replace path and every merge rule;
  easy to get subtly wrong. Rejected.
- C. Hold back sync merges while a modal is open. A band-aid: other tabs and imports still replace the state, and syncs get delayed. Rejected.

## Design

- `sync.js`: a `sameStamp(a, b)` helper compares `Date.parse` values; used where `seenStamp` is compared.
- Each handler that runs on a later event (modal submit, confirm callback, delayed timer) re-reads `S()` at that moment and finds its item by id.
  Items deleted meanwhile (by another device) are not resurrected; the dialog shows a short toast saying so
  (changed during planning: skipping quietly would be the same silent loss this fix is about).
- Edits apply on top of the current item, so fields this editor does not own keep the other device's values.

## Left to the builder

- The exact list of call sites, from an audit of every `S()` capture used after an await or in a callback.
- Test layout: a new `tests/sync-edits.test.mjs` with the fake Supabase, in the style of the existing `node --test` files.
