**Milestone 35 (the person's picks, 2026-12-19): Board after merges (problem 5), coordinator approvals invisible (problem 6), Board commits on `main` (problem 7), English left in the ZH UI.**
- Problems 5 and 7 change Board storage and status definitions, so they go to a roundtable: `docs/board-truth-roundtable/`.
  - Brief and Claude's round 1 are written.
  - Codex's round 1 is running.
  - Gemini's round 1 is scheduled for 2026-12-20 16:00, after its quota reset.
- 35.1 (Codex) is running: coordinator approvals in the Board's attention list, a "review waiting for your approval" link, the agent's own `purpose` on approval cards, codes for the mode and falsification notices, and the coordinator owning the Tasks it created after Stop.
- 35.2 (web) follows 35.1. A Claude worker does it while Gemini is out.
- 35.1 (`ca37054`, Codex; merged):
  - **Coordinator approvals on the Board.** They now appear in `scene.m8.decisions` and resolve through the existing endpoint.
  - **Reviews waiting on an approval.** A Reviewing Task whose coordinator waits on an approval carries `blockedBy: {kind: "coordinator_approval", cardId}`. An approval decision carries `reviewTask`.
  - **What an approval is for.** Approval cards and decisions carry the agent's own `purpose`, taken from description, reason or title and redacted. They also carry `touchesCheckout: true` when it is determinable, conservatively.
  - **Codes for localization.** The mode note now has `modeNote {code: "effective_mode", mode}`, and the falsification summary has `reasonCode: "auto_falsify_disabled"`.
  - **Briefing after Stop.** The restart briefing names the Tasks the coordinator created, when, and in answer to which request.
  - **Review.** Claude read the purpose extraction: it comes only from agent-supplied fields, and nothing is invented.
  - **Checks.** After merging main in the worktree: 975 pass, 4 skip, 0 fail. Typecheck and build pass.
- 35.2 (`da3a088`, a Claude worker in the Gemini seat; Gemini reviews on return; merged):
  - **Coordinator approvals on the Board rail.** They show the 主 Agent origin, the purpose line and a "会写入你的项目文件夹" warning, and can be approved there. When an approval blocks a review, the card adds "#n 的审查正在等这项批准".
  - **Blocked review.** A Reviewing Task blocked by an approval reads "审查在等你批准" on its row, the panel header and the Board L1 item. A "Show approval" link jumps to the card.
  - **Purpose on every approval card.** The purpose and the checkout warning also show in the tray, the conversation and the Task panel.
  - **Localized notices.** The mode note and the falsification skip are now localized.
  - **For Gemini's review.** The web click tests call components with stubbed React hooks, because no DOM library is installed. This is fragile.
  - **Checks.** After merging main in the worktree: 987 pass, 4 skip, 0 fail. Typecheck and build pass.

**Board truth roundtable closed 2026-12-20 (consensus; `docs/board-truth-roundtable/decision.md`).**
- **Q1.** Board edits move to the local ref `refs/yggdrasill/board/<branch>`. The snapshot is folded into candidates, and checks and acceptance bindings are pinned. A HUD badge offers publish and divergence choices. No more `ygg board:` commits on the branch.
- **Q2.** Every HUD pill counts features. Merged needs a declaration of completion or a passing bound test for the agreed behaviour, and "N Tasks merged" is shown separately. Verified counts features. "Nothing needs you" becomes "No decisions pending", followed by a clickable factual line.
- **Q3.** The coordinator owns `testCommand` (with JUnit) and bindings; the server only suggests recipes. The server validates reports. The Board shows three check-health states with one-click fixes. A coalesced upkeep wake follows each merge.
- **Gemini review of 34.2 and 35.2** (the Claude stand-in's web work): six findings.
  - **High:** "Show approval" does nothing in three places: the Board Task panel, the collapsed tray and the narrow drawer.
  - **Medium:**
    - The click tests stub React internals.
    - The demo clock anchor leaks across project switches and is mutated during render.
    - The mode note drops "Context could not be restored", and ZH punctuation breaks through the STRINGS proxy.
  - **Low:**
    - The instant worker-permission save races the dialog's Save button.
    - ZH mixes 批准 and 审批.
    - A settled refusal card still offers Merge.
  - Rework goes to Gemini as 35.3, running now.
- 36.1 (Codex, Board ref storage) and 36.2 (Codex, Board promises, report validation, check health and upkeep wake) are running.
- 35.3 (`82d1c51`, Gemini; merged): all six review findings fixed.
  - **"查看审批".** It now goes through `App`, backed by a pure navigation planner. It works from the Board Task panel (and zooms out from L2), from the collapsed tray, and from the narrow drawer. Gemini checked each case with real clicks in Chrome.
  - **Tests.** No test touches React internals any more; the click logic moved into pure helpers.
  - **Demo clock.** It is scoped per project and is no longer set during render.
  - **Mode note.** It keeps "Context could not be restored", and ZH parentheses render through `strings`. The mode-ID map is shared.
  - **Worker permission.** It is left out of the dialog's dirty check and its Save; Save is disabled while the permission is saving.
  - **Wording.** ZH approval copy now says 审批 throughout. A settled refusal card no longer has a Merge button.
  - **Checks.** After merging main in the worktree: 992 pass, 4 skip, 0 fail. Typecheck and build pass.
- 36.1 (`79409d6`, Codex; it paused on Codex quota and resumed at 21:10; merged): Board edits move to `refs/yggdrasill/board/<branch>`.
  - Writes are compare-and-swap updates on that ref. Branch HEAD, the index and the working tree no longer change, so there are no more `ygg board:` commits and no index patching.
  - Integration pins `boardRefSha` and folds the Board into the candidate. Confined, host and control checks use the pinned Board. Later edits stay pending and don't invalidate Ready.
  - Acceptance bindings are pinned at freeze. Changed bindings are reported as `frozenBindingRev`.
  - `commit_board` publishes the Board with Merge's safety rules. `keep_board` and `use_branch` resolve a divergence, and both histories are kept.
  - The HUD carries `boardSync {state: in_sync | pending | diverged, …}` and `boardSyncIntents`.
  - Follow-up: publication has no recovery journal if the process is killed between preparing the checkout and advancing the branch. A Git failure in that window is rolled back.
- 36.2 (`05f7ed1`, Codex; resumed after quota; merged): server side of roundtable Q2 and Q3.
  - New fields:
    - `m8.filterFeatureIds` makes every pill count features.
    - Merged counts a feature only with evidence: a declared completion or a passing bound test. `m8.touched` and `mergedTasks` are reported separately.
    - `m8.problems`.
    - `m8.decisionSummary` carries "no decisions pending" plus the failed, planned and untested counts.
    - `verifiedReason`.
    - `checkHealth`: not set up, report problem or runner error.
    - `reportProblem`: missing, empty, invalid or unmatched.
    - Unbound tests and unscoped failures.
    - Per-feature `scope`: planned, partial, deferred or complete.
  - `set_test_command` warns when no JUnit report is configured, and the server suggests six runner recipes.
  - A durable, coalesced upkeep wake follows each merge.
- **Merging 36.2 onto 36.1.** Four conflicts: HUD fields, imports, the landing return value and two docs paragraphs. Claude resolved them by keeping both sides.
  - Checks on `main` (`9c8b35a`): 1011 pass, 4 skip, 0 fail; typecheck and build OK.
- **Stopped here at the person's request (they are shutting the computer down).** Next: 36.3 (Gemini), the Board UI for both. Then a UI acceptance run.

## Status at end of session (2026-12-22)

**Pushed `58e514c..2c384a6` on the person's word**: 35.1–35.3, the Board truth roundtable, 36.1 and 36.2. No tasks are running and none are scheduled.

Last full checks were on `9c8b35a`: 1011 pass, 4 skip, 0 fail; typecheck and build OK. Only docs changed after that.

**Next, in order:**
1. **36.3 (Gemini, `apps/web`):** the Board UI for 36.1 and 36.2. Spec: `docs/board-truth-roundtable/decision.md`. The server fields are already on `main`.
   - Board sync badge: pending with "Commit to <branch>", diverged with the choices.
   - Pills that count features and highlight them; "N Tasks merged" as its own line.
   - "No decisions pending" with the clickable factual line.
   - The three check-health states with one-click fixes; unbound tests.
2. **UI acceptance 36:** Claude writes the scenarios and Gemini runs them, demo and live. Neither the 35.x UI nor 36.x has had a live acceptance run yet.
3. **Small leftover:** a recovery journal for `commit_board` (see 36.1).

The work after that is in `docs/roadmap.md` → Next.

**Archived 2026-12-22.** The project now uses OpenSpec: work in progress is in `openspec/changes/`, finished work in `openspec/changes/archive/`, and what comes next in `docs/roadmap.md`.
