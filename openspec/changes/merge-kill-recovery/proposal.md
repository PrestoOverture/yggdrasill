# Proposal

## Goal

If the server is killed while Merge updates the checkout, the next start leaves the person's checkout as it was, or finishes the Merge. From the code, a kill after Git updated the files and before the server recorded it leaves staged changes that nothing cleans up. This has not been seen, so the first step is to prove it.

## Constraints

- **Owner:** Codex. In this session a Claude worker (Opus 5.6) covers the seat, as the person asked on 2026-12-24.
- **In scope:** `apps/server`.
- **Out of scope:** the web app, `packages/protocol`, and what Merge checks before it starts.
- **Prove it first.** If no kill leaves something behind on the current code, change nothing, keep the tests that show it and say so in the handoff.
- **Follow:** the spec `tasks/merge` (Interrupted Merge, Safe reversal). Share the recovery that Board publication already has (`src/board/publication.ts`, archived change `2026-12-25-board-publish-recovery`) instead of writing a second one. Board publication keeps its behaviour.
- Losing or overwriting the person's edit is worse than refusing to recover.

## Success Conditions

1. A test kills the server after Git updated the checkout and before the branch moved. It fails on the current code. After the change, the restart leaves index and files as the branch has them, and the Task can be merged again.
2. A test kills it before the checkout changed. After the restart nothing has changed, nothing asks for attention, and the Task can be merged again.
3. A test kills it after the branch moved. The restart records one landing.
4. Tests kill it while Git still writes the checkout, and together with Git. The restart waits for a running Git command, or refuses and names what is in the way and what to do.
5. If the person edited an affected file in between, recovery leaves the edit alone and refuses with the path.
6. The existing Merge and Board publication tests pass unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/merge`: recovery covers the whole checkout update
