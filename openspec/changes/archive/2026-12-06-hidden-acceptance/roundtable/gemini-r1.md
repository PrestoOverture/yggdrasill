# Gemini — round 1

## 1. Authoring flow

Yggdrasill's coordinator is read-only in the repo (`default` for Claude, `read-only` for Codex; `docs/architecture.md:384`). Unlike c2c, it cannot freely stage a `source_dir` on disk: that would fail on Codex or raise approval cards on Claude. Instead, register coordinator-only MCP tools in `apps/server/src/mcp/task-tools.ts:11-77`. Scoped MCP `allow_once` covers them automatically. They accept **inline files** (`files: { path, content }[]`, relative paths only, `run.sh` required, no symlinks):

- `freeze_acceptance_package({ files, image?, setupCommands?, network?, baseCommit?, sampleBindings? })`:
  - stages the files in a short-lived server temp dir;
  - computes the SHA-256 digest;
  - copies them into Docker volume `ygg-acc-<id>-v<N>`;
  - deletes the temp dir immediately, so no plaintext lingers on the host;
  - returns `{ packageId, version: 1, state: "checking" }`;
  - runs the 2× base checks asynchronously.
- `get_acceptance_package({ packageId })` → metadata, state, base-check report, stall state, revision log.
- `revise_acceptance_package({ packageId, files, reason, sampleBindings? })` → version `N+1`. `N` stays active until `N+1` freezes; then attached Tasks re-gate without a worker turn.
- `cancel_acceptance_run({ packageId | workItemId })`.

**Order and waiting:**
- Freeze happens **before `create_task`**. `create_task` accepts an optional `acceptancePackageId` and requires `state === "frozen"`.
- When the background freeze finishes (`frozen`, `rejected` or `infra_error`), the server wakes the coordinator through the existing coalesced wake channel (`docs/architecture.md:332`). This avoids polling turns and ensures no worker starts on a bad package.
- On rejection, the coordinator gets per-test reasons (`new_passes_on_base`, `new_error_on_base`, etc.) and freezes a new package. No worker tokens are spent.

**Leak guards:**
- `create_task`, `message_task` and `request_rework` reject payloads that contain any of the project's package IDs, `ygg-acc-`, the metadata dir, or whole-token `test` names from the attached package.
- Live worker events are scanned for the same tokens plus `docker volume/cp/run -v`, which sets `packageExposed: true`.

## 2. Runner and isolation

- **Config ownership.**
  - Project-level defaults live in SQLite `ProjectSettings.acceptance` (`image`, `setupCommands`, `network`), never in tracked `board.json`. This is the same trust rule as host-check exemptions (`docs/architecture.md:355`).
  - Packages may override `image`, `setupCommands` and `network`.
  - Read-only `cacheMounts` (`host:container:ro`) are operator/settings-only.
- **Relation to Seatbelt checks: separate planes.**
  - The Seatbelt integration checks (`apps/server/src/m8/integration.ts:126-180`) remain Q1: the existing suite, JUnit.
  - Docker, through a `ContainerEngine` interface (fake in tests, live Docker opt-in), is Q2. It provides a clean Linux container, a `/work` snapshot without `.git`, `/acceptance:ro`, `/out`, `--tmpfs /tmp`, a liveness watchdog and a disk guard.
- **Caches.** Never mount worker-writable caches (`~/Library/Caches/bun`, `~/.npm/_cacache`; `docs/architecture.md:415`). Use only dedicated, operator-declared `:ro` download caches, or a clean setup inside the container.
- **Isolation probe and the candidate threat.** In c2c (`acceptance-design.md:45-52`), candidate code runs in the same container as `run.sh`. Candidate code imported in-process *can* read `/acceptance` or overwrite `/out/results.jsonl`. This matters for three distinct threats:
  1. *Exfiltration.* Prevent it by disconnecting container networking (`--network none` or `docker network disconnect`) between `setupCommands` and `run.sh`. The container is destroyed right after.
  2. *Forgery.* For out-of-process CLI or service tests, run the candidate under a separate UID. For in-process unit tests, OS isolation cannot separate shared memory, so mitigate with the digest check, the no-network test phase and the M10 diff review (`get_task_diff`).
  3. *Worker access.* Today `apps/server/src/m8/confinement.ts:96` uses `file-read-data` and does not block Docker sockets. Before activation, the probe must prove:
     - the worker's `file-read*` deny on the metadata dir;
     - Docker socket deny or detection;
     - the leak scan catches access;
     - the container digest check, the no-network test phase and orphan cleanup all work.

## 3. Task lifecycle

The pipeline is in `apps/server/src/m8/tasks.ts:532-625` and `tasks.ts:771-863`:

1. The worker finishes → `buildCandidate` (it already merges `targetSha` + `tipSha`, `integration.ts:126-157`) → Seatbelt confined checks.
2. If the confined checks do not fail, run the attached acceptance package on `candidateSha` while the Task stays `working`. If `targetSha !== package.baseCommit`, also run it on `targetSha` to record advisory `overlap` / `baseRegressions`. When `targetSha === baseSha`, the patch tree and the merged tree are identical, so one run suffices. If the target moves at Land, the existing `rebuild` re-runs both the confined and the acceptance checks on the new merged tree.
3. Enter `reviewing` **on both pass and fail**. The coordinator, who is both the author and the M10 reviewer, sees the private per-test acceptance report alongside `get_task_diff`.
   - On failure, `approve_candidate` returns 409. The coordinator must either `request_rework` (leak-checked) or `revise_acceptance_package`, which re-gates without a worker turn.
   - On pass, `approve_candidate` → `ready`, skipping the revert run for packaged Tasks.
4. **Protocol.** Everything is additive, with **no new `WorkItemState` values**. That avoids the exhaustive-switch breakage seen in 16.2 (`docs/progress.md:592`).
   - `packages/protocol/src/work-items.ts`:
     - an optional `acceptance` summary on `WorkItemCandidate`/`WorkItem` (counts, outcome, `version`, `digestOk`, `overlapCount`, `packageExposed`, `stalled`; **no test names or details**);
     - `caughtBy` adds `"acceptance"`;
     - `override` widens to `"unreviewed" | "acceptance_failed"` (or `overrides[]`).
   - `packages/protocol/src/m8-api.ts`:
     - an optional `acceptancePackageId` on `create_task`;
     - `confirmAcceptanceFailed?: true` on Land, with 409 `acceptance_failed_confirmation_required`.
   - `packages/protocol/src/project-conversation.ts`:
     - an optional `acceptance` on `ProjectSettings`;
     - an optional `forcedLand` on `task_landed`.
   - `packages/protocol/src/board.ts` and `board-scene.ts`:
     - `sampleVerificationSchema.source` adds `"acceptance"`;
     - `attentionItemSchema` adds `"forced_land"`.

## 4. Board

- **Private mapping.**
  - A SQLite table `(projectId, packageId, version, testName, featureId, sampleId)`, set at freeze/revise, or through coordinator MCP after Land (matching the 15.7 late binding). It is never stored in `board.json`.
  - At an exact-SHA, non-forced Land with passing, unexposed acceptance, the mapped `new` tests promote `m9_board_verifications` with `source: "acceptance"`. This solves M10 finding (i) (`docs/progress.md:617`).
  - L2 shows "Acceptance-verified @sha (Task #n, vN)" without leaking hidden names or source.
- **Decay and Verify.**
  - The existing stale rules apply unchanged (`apps/server/src/board/verification.ts:129-160`): relevant path edits, dirty files or public test failures expire solid green.
  - On an acceptance-bound sample, Verify (`apps/server/src/board/verify.ts:31-112`) re-runs its linked frozen package on HEAD, if its volume still exists.
  - Without a package, Verify runs revert as reference only after the switch.
- **Post-switch `source: "revert"`.** Existing SQLite records stay readable in L2 as "Revert-checked @sha (reference only)", while their sample status becomes `passed_unfalsified` (dashed green).

## 5. Forced Land signal

- **Where and how loud:**
  1. *Pre-Land (`reviewing` / Task panel):* an amber acceptance-failure summary. Force Land requires a SHA-bound `confirmAcceptanceFailed: true`, and the confirmation states that solid green will be withheld and the affected features flagged.
  2. *Conversation (`task_landed` card):* an inline amber badge ("Force-landed · acceptance failed") that links to the Task and the affected features.
  3. *Board (spatial memory):* affected features show a calm amber indicator ("Force-landed #n"), distinct from red test failures, and appear in `rail.attention` (`board-scene.ts:60-64`) with one-click zoom.
- **Clearing without an approval queue.** There is no "Dismiss" or "Sign-off" button. The item leaves `rail.attention` through the existing **Mark seen** action (you came and looked). It leaves the feature record automatically when a later verified Task or acceptance run passes for that feature.

## 6. Cost and order

- **Cost per Task:**
  - Unpackaged Task: +0 runs, +0 turns.
  - Packaged clean Task (unchanged base): +1 coordinator freeze turn (plus the wake) and **3 container runs** (2 base + 1 merged candidate; +1 if the base moved). It also saves **1 Seatbelt revert run**, so it is often faster overall if a download cache is mounted.
  - Rework: +1 worker turn, +1 confined check, +1 container run, +1 review turn.
  - Revision: **0 worker turns**, +2 base runs and +1 re-gate container run.
- **Task split and order:**
  1. **M11.0 (Codex):** `ContainerEngine` interface, Docker and fake engines, live isolation probe.
  2. **M11.1 (Codex):** additive protocol updates (`packages/protocol`).
  3. **M11.2 (Codex):** package store, volume copy, inline MCP tools, 2× base check, watchdog, leak guards (`apps/server`).
  4. **M11.3 (Codex):** lifecycle integration, review wake, revision re-gate, force Land, Board `source: "acceptance"` and `forced_land` (`apps/server`).
  5. **M11.4 (Gemini, in parallel after M11.1):** acceptance settings, card/Task acceptance block, Force Land confirmation, Board attention and L2 provenance (`apps/web`).
  6. **M11.5 (Claude):** Real Test on a clone of this repo, then switch `revert` to reference only.
- **Automated Real Test** (clone of this repo, live Docker, no human):
  1. The isolation probe passes.
  2. A base-passing `new` test is rejected at freeze.
  3. A clean packaged Task lands → `passed_verified` (`source: "acceptance"`), leak-free.
  4. A failing package is revised → v2 re-gates with 0 worker turns → lands solid green.
  5. Failing code triggers a leak-checked rework → passes.
  6. A moved base reports `overlap`, and a later path commit decays solid green.
  7. Force Land succeeds with no solid green, flags `task_landed`, the Board attention rail and the feature, and `POST …/board/seen` clears the attention item.

## Recommendation

1. Use **inline MCP file submission** for `freeze`/`revise`, so read-only coordinators work with zero approval cards and no plaintext files on the host.
2. Run the **isolation probe first** (M11.0), adding the worker `file-read*` and Docker-socket denies and `--network none` during `run.sh`.
3. Route both passing and failing acceptance runs through the **existing `reviewing`** (no new `WorkItemState`), with private coordinator reports and public count-only summaries.
4. Anchor the Force Land signal in `task_landed`, the Board feature and the existing `rail.attention`, cleared by **Mark seen** or a later verified Land.

## Open for the person

1. **Test-phase network default:** disconnect the container network after `setupCommands` (stronger against exfiltration; tests that need live internet must opt in), or keep c2c's single `bridge|none` per container?
2. **Public binding requirement:** may a privately mapped acceptance `new` test alone grant `passed_verified` (which solves new modules and E2E-only samples), or must the sample also have a passing public `sample.test` in `board.json`?
3. **Default image/cache:** configure one default Docker image and `:ro` cache path per project in Settings (recommended), or require the coordinator to pass `image` on every freeze?
