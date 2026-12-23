# Roundtable brief — M12: Board mode (act on the Board, see what is coming)

Date: 2026-12-06. Seats: Claude, Codex, Gemini (equal). Read-only: do not edit any file. Do not read other files in `docs/m12-roundtable/` besides this brief.

## Why

The person wants the Board to be a place to act, not only to look. Two requests (progress.md 2026-12-04 and roadmap → Next item 2):

1. **Approve directly on Board cards.** Today the person sees a feature on the Board, but to answer what a worker is waiting for they open the Task panel over the Board (right panel, Thread / Diff / Checks / Merge) or go back to the conversation.
2. **Show on the Board what agents are about to change.** Today the Board shows only what is changing now (a feature is `active` when a running session's recent tool calls or a managed worktree's diff touch its paths, `apps/server/src/board/activity.ts`) and, in the Task panel, the Task brief. Queued Tasks, Tasks waiting on a dependency, and the coordinator's intent before dispatch are not on the map.

## Current state (read the code; these are pointers, not a design)

- PRD principles (`docs/prd.md`, `docs/board-vision.md` principle 8): trust the agent; humans are interrupted only for what agents cannot resolve; "code draws, agents fill, code checks, humans confirm"; facts only from scripts.
- What the person can be asked today (`packages/protocol/src/project-conversation.ts`): approval cards (worker permission requests, resolved only by clicking an option, same card in the conversation and the Task panel), question cards (a worker or the coordinator asks; a typed reply may answer), Ready cards (Merge, with confirmations: checks unavailable / partial, unreviewed, acceptance failed), stalled / base-behind flags. With `workerAutonomy: "autonomous"` most worker permission cards disappear. The coordinator's own approval cards (non-quiet shell reads) also exist.
- Tasks (`packages/protocol/src/work-items.ts`): `featureIds` (set by the coordinator at `create_task`), `overlappingWorkItemIds`, `dependsOn`, states `queued, working, waiting (approval | input | dependency), reviewing, ready, landing (UI: merging), landed, …`.
- Board (`docs/board-format.md`): fixed coordinates (rects never move across levels, lenses, panel open/closed), salience `urgent > active > changed > normal > quiet`, attention rail at L0, inspector docked on the right on the Board, Tree and Graph views, the amber forced-Merge concern marker (M11), status tokens computed by the compiler, never by renderers.
- Shell and right panel: `docs/architecture.md` → "Project conversation and Tasks (M8)" → Shell; `apps/web/src/views`, `apps/web/src/state/m8-*.ts`.
- Real Test M8–M11 notes in the last ~150 lines of `docs/progress.md`.

## Questions

1. **What can be acted on from the Board.** Which of the existing person-facing decisions (permission approvals, questions, Merge and its confirmations, stalled / base-behind, rework or cancel, the forced-Merge concern) belong on the Board, and which stay in the conversation / Task panel? Where on the Board: feature node, rail item, inspector, L1 / L2? How does a decision about a Task attach to features when the Task has several `featureIds`, or none?
2. **"About to change".** What counts: queued Tasks, dependency-waiting Tasks, `featureIds` declared at `create_task`, the coordinator's stated plan before it dispatches, a worker's ACP plan, predicted paths? Which of these are facts (server-known) and which are agent claims (inference layer)? How does it look on the map without moving any rect, and how is it distinguished from `active` (changing now) and `changed` (changed since last seen)?
3. **Interruption budget.** How do we keep this from turning the Board into an approval queue or a noisy picture (principle 8)? What is loud, what is quiet, what is shown only on hover / in the rail?
4. **Data and protocol.** What new data does the scene need (e.g. per-feature pending decisions, upcoming Tasks)? Compiler-side or web-side? Is every protocol change additive? Any server change (e.g. making `featureIds` required or derived, an API to resolve a card from a feature)? Security: card resolution must stay bound to `(sessionId, requestId)` and the per-launch token.
5. **Graph view.** Same behaviour in the Graph, or Tree only first?
6. **Cost and order.** Task split by owner (protocol → server → web), order, and a Real Test on a clone of this repo that proves it (with a coordinator and workers, no person, or with the person only where unavoidable).

## Constraints

- Shared files additive only; justify any non-additive protocol change.
- Board rects never move (`board-format.md` §3.3). Renderers never derive status tokens.
- No network or real agent CLIs in tests.
- Codex owns `apps/server` and `packages/protocol`; Gemini owns `apps/web`.
- Minimal UI; trust the agent; no fixed time limits or counts.

## Answer format

Markdown, at most ~900 words. One section per question, then "Recommendation" (short ordered list) and "Open for the person". Cite files and sections for claims about current code.
