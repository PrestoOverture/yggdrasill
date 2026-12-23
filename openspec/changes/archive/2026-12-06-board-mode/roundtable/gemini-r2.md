# M12 round 2 — Gemini

## Open differences

1. **Map card popover (Codex) vs signal-only node opening L1 rail (Claude, Gemini) — Object to popover; Agree with Claude.**
   Map rects (`5.6 × 1.5 gu` Tree, `4.6 × 1.5 gu` Graph) must stay signal-only. A canvas popover occludes adjacent nodes/edges, requires pan/zoom repositioning, and breaks down when a feature has multiple pending cards, a question input, or Merge confirmations—splitting approvals from questions/Merge. A compact glyph inside the fixed rect, whose click opens L1 ("Waiting for you" atop the docked 340 px rail) while L0 renders the same actionable card directly, reuses one card UI with zero canvas occlusion.

2. **Rebase & retest on the Board (Gemini r1) vs Task panel only (Codex, Claude) — Revise; Agree with Codex and Claude.**
   Rebasing risks merge conflicts and triggers a full retest cycle needing diff/thread context. Keep inline Board actions to **approvals, questions, and Ready Merge** (with existing confirmations); surface `base_behind`, `stalled`, `reviewing`, rework, and cancel as pointers opening `TaskPanel`.

3. **Pending-decision salience & Ready L0 group — Revise `urgent`; Agree with Codex on calm Ready group.**
   In `board-scene.ts:759-767`, `urgent` means `failed` on HEAD and dims passing features to `quiet`. Reusing it conflates broken tests with a waiting click. Use a dedicated attention code (e.g. `decision_pending`, ranked after `failed` and unseen forced-Merge concerns, above `active`), keep node `salience` tied to code/test/activity facts, and keep nodes with pending decisions un-dimmed (`normal`) under the `attention` lens (like `checkNext` in board-format §11.5).
   Put `ready` Tasks in a **separate calm L0 "Ready to merge" group**, not mixed with blocking approvals: a waiting worker halts progress now, whereas Merge waits for the person's schedule.

4. **Server-compiled scene (Codex, Gemini) vs web-side overlay (Claude) — Object to web-side overlay; Agree with Codex.**
   A web-only join misses pending cards older than the loaded conversation page, violates pre-compiled tokens (board-format §5), and lacks Git access to match candidate diffs against `feature.paths`. Add an optional, revisioned M8 section to `BoardScene` (`version: 4`). Keep Task-only refreshes cheap by caching Git-derived `BoardView` facts in `http/board.ts:88-105` by `(head, boardRev, lastRunId, lastSeenTs, runningVerifyId)` and overlaying fast SQLite Task/card state on relevant M8 revisions (ignoring text deltas), rejecting stale responses.

5. **Upcoming scope — Revise; Agree with Claude's `working` bridge.**
   Include `queued`, `waiting (dependency)`, **and** `working` Tasks with declared `featureIds` that have no observed path/worktree activity yet; otherwise a Task vanishes between dispatch and its first edit. Label declared scope as planned (`inference`), draw a quiet dashed border (zero salience, ignored by `attention` lens), and switch to `active` (fact) on first observed touch.

6. **Additional point — Fix M8 worktree activity tracking.**
   `activity.ts:63-74` filters worktrees by `session.runId`, missing M8 workers that only set `worktreeId`. Both Codex and I flagged this; include it in Codex's task so `upcoming → active` works reliably.

## Recommendation

1. **Protocol & spec (Codex):** Additive `version: 4` M8 decision/ready/upcoming fields, `decision_pending` attention code, and intents in `BoardScene` + board-format.md; golden scenes byte-identical without M8 input.
2. **Server (Codex):** Fix M8 `worktreeId` matching in activity.ts; project durable M8 Tasks/cards into `compileBoardScene`; validate optional `featureIds` and prompt the coordinator to supply them; cache Git facts for cheap Task refreshes; reuse existing `(sessionId, requestId)` / `candidateSha` write routes; add fake-ACP tests.
3. **Web (Gemini):** Signal-only decision glyph + quiet dashed upcoming marker in Tree and Graph (`BoardNodeContent.tsx`); L0 (deduplicated decisions, unscoped Tasks/coordinator questions, calm "Ready to merge") and L1 ("Waiting for you", "Upcoming") reusing existing card/Merge UI; pure state tests for fixed rects, lens rules, and deduplication.
4. **Real Test (Claude):** Repo clone with coordinator + workers verifying `queued`/`waiting`/`working` → `active`, multi-feature approval cleared everywhere from the rail, Ready Merge with confirmation, unscoped Task in L0, and fixed Tree/Graph rects.

## Open for the person

1. Should Ready Tasks with warnings (partial/unavailable/failed acceptance checks) confirm inline in L1, or open `TaskPanel` (Diff tab) before confirming?
2. Should `ready` Tasks always appear in a calm L0 "Ready to merge" group, or stay on feature nodes/L1 until `base_behind` / `ready_overdue`?
3. Is showing upcoming scope once a Task is created enough, or do you also want provisional pre-dispatch intent?
