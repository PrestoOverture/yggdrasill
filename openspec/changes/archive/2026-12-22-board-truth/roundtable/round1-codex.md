# Round 1: Codex (gpt-6.3-astra, xhigh)

## Q1. Where Board edits live (L)

**Position:** keep live edits on a local ref per branch, `refs/yggdrasill/board/<branch>`.
- Before checking a candidate, the server includes the ref's latest snapshot in it.
- Merge publishes that snapshot as the tracked `.yggdrasill/board.json`.
- An explicit Publish action covers Board-only work.

**Today:** each write builds a temporary index, commits, advances the branch, replaces the file and patches the person's index (commit.ts:76–108). A moved target triggers a rebuild (land.ts:175–186).

**How it would work:**
- The ref starts from the tracked Board and uses revision checks with atomic ref updates. Its commit chain stays for History and restart recovery.
- The server-owned Board commit is pinned next to `targetSha` at integration. Confined, host and control checks use that immutable configuration; today they read the committed target Board (integration.ts:91–99, 134–135). Acceptance bindings are pinned at freeze (packages.ts:192).
- Edits made after a Merge stay pending.
- The exact-candidate and checkout-overlap protections stay.

**Contracts:**
- Architecture: Board persistence and check pinning change, not additively.
- Board format: the source-of-truth rule changes, and the format gains a publication status.
- Protocol: optional snapshot identity, publication status and a Publish intent.
- README: clarified.

**Risk:** other clones get only published snapshots. Detect diverging tracked Boards and keep both versions.

**What would change my mind:** a requirement that every edit appear in the checkout at once would favour batched branch commits.

## Q2. What statuses and counts promise (L)

**Definitions:**
- **Merged N:** N Tasks have merged; their candidates are in the current HEAD history.
- **Verified N:** N features have at least one sample, and every sample has fresh, qualifying hidden acceptance proof.
- **Problems N:** N distinct features have current failures, unresolved acceptance overrides or linked unresolved Task failures.
- **Untested:** no applicable result exists, because samples, bindings or results are missing, or the run skipped them.
- **Passed · unverified:** the test passed, but there is no current independent acceptance proof.
- **Nothing needs you → "No decisions pending":** no approval, question or Ready Merge waits for the person anywhere.
- **Feature colour:** the worst sample evidence decides it, in this order: failed, stale, untested, hollow green, solid green.

**Today:** Merged comes from path matches (scene-cache.ts:103–142). Filters count features (board-m8.ts:421–426), while the HUD counts verified samples (board-scene.ts:871).

**Changes:**
- Merged Tasks move into the rail.
- Path matches are labelled "Touched" in details.
- Agreed work is persisted before dispatch, including unassigned wiring and explicit deferrals; unfinished scope is shown separately.
- Coordinator approvals are included; today they are filtered out (board-snapshot.ts:15–16).
- Unscoped failures and broken runs show project-wide.
- Unbound failures in files with a single owner become feature warnings.
- Grey stays for missing evidence, and the existing acceptance rules stay.

**Contracts:**
- Architecture and Board format: semantics change, not additively.
- Protocol: optional Task totals, scope, issues and explanations; the old counts stay.

**Risk:** scope declarations can drift.

## Q3. Who makes the Board checkable (M)

**Position:** the coordinator owns configuration and bindings. The server owns evidence collection, validation and automatic follow-up.

**Today:** Draft already asks for JUnit (draft-prompt.ts:15). Integration accepts exit 0 without a report (integration.ts:498–510), while manual Board runs record a missing-report error (run.ts:169–183).

**Changes:**
1. **Configuration.** After alignment and before dispatch, the coordinator configures the agreed runner with `YGG_JUNIT_PATH`. Server detection suggests known recipes. For an empty repository, reporter support goes into the first Task.
2. **Validation.** Validate the actual confined report.
   - Report the command outcome, case count, identifiable cases and matched samples separately.
   - Tell apart missing, invalid, empty and unmatched reports.
   - Show one localized explanation on the Ready card and the Board, with an automatic coordinator follow-up.
   - Keep the override options. Never run host commands automatically.
3. **Upkeep after Merge.** The landing transaction queues a durable, coalesced upkeep wake (tasks.ts:1132–1151), carrying the changed paths and redacted public test identities. The coordinator updates mappings and bindings through the existing revision-checked tools, records the remaining gaps and moves the agreed work forward. Reuse the exact-candidate results already promoted at Merge.

**Contracts:**
- Architecture: upkeep is added and report semantics change.
- Board format and protocol: optional diagnostics and binding coverage.

**Risk:** wrong bindings create persuasive false confidence. Validate source identities, and leave ambiguous matches unresolved.
