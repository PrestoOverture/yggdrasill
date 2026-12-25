# Proposal

## Goal

If the server is killed while it publishes Board edits, the next start leaves the person's checkout as it was before, or finishes the publish. Today a kill between preparing the checkout and moving the branch leaves staged Board changes that nothing cleans up.

## Constraints

- **Owner:** Codex. For this change a Claude worker (Opus 5.6) covers the seat, as the person asked on 2026-12-24.
- **In scope:** `apps/server`.
- **Out of scope:** Merge, which already recovers this way, and the web app.
- **Follow:** the specs `board/editing` and `tasks/merge` (safe reversal). Reuse Merge's recovery rules instead of writing a second set.

## Success Conditions

1. A test kills the publish after the checkout is prepared and before the branch moves. After restart the index and the file match the branch, and the Board edits are still pending.
2. A test kills it after the branch moved. After restart the publish counts as done, once.
3. A test kills it after the publish was recorded and before the checkout changed. After restart nothing has changed and nothing asks for attention.
4. If the person edited the Board file in between, recovery leaves the edit alone and says what to do.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/editing`: explicit publication survives a restart
