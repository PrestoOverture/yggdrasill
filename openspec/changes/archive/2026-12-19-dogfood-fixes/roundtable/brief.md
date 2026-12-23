# Roundtable brief: fixes from the 2026-12-18 dogfood round

Four fresh testers used Yggdrasill as new users to build the RealWorld (Conduit) backend from a spec-only repo. Findings: `docs/dogfood/2026-12-18/summary.md` (ranked list) and the four reports in the same folder. This roundtable decides four design questions that change coordinator behaviour, routing semantics or a Merge gate in `docs/architecture.md`. Already in progress and not up for decision: the Merge refusal reason will name the files (server) and be shown next to the Merge button (web).

Read: `docs/prd.md`, `docs/architecture.md` (Conversation/Tasks/Merge/"Advance the checked-out branch"/"Gates"/routing paragraph that starts "An explicit `#n` Task reference"/Coordinator questions), the summary, and the code you need (`apps/server/src/m8/land.ts`, `apps/server/src/m8/coordinator.ts`, `apps/server/src/m8/tasks.ts`, routing code in server and web).

## Facts about the person that bound the answer

- Trust the agent; minimal UI; no approval queues. Checks are signals for agents; hard gates only for safety, and overridable.
- 2026-12-17: "Agent 的询问已经没啥用了，主要是看人能不能在下达任务之前和 Agent 对齐清楚." Approval prompts barely matter; alignment before Tasks start is what matters.
- Real users are impatient: if simple actions don't do what they expect, they stop trusting the product.
- Person-visible names are plain (Merge, Task, Board).

## Questions

### Q1. Dirty registered checkout at Merge
Today Merge refuses unless the registered checkout's working tree and index are clean (untracked files count). Seen in 4/4 runs: Finder's `.DS_Store`, a generated `junit.xml`, an uncommitted README edit, `package-lock.json` drift after `npm install`, and an ignored file overlapping a file the candidate adds. Should the rule stay, or change (for example to what `git merge` allows: refuse only when local changes or untracked/ignored files overlap paths the candidate changes)? Consider crash recovery of a half-applied checkout update (`restorePreparedCheckout`), and what the person sees when it still refuses.

### Q2. Vague request: align before work starts, and a way to stop
"Build the backend from the spec" went straight to a Task (one run), or to a Board, a hidden acceptance package and a dispatch with a self-chosen stack (another run). The coordinator briefing currently says to make ordinary decisions itself and use `ask_question` only when blocked. When the person asked for alignment, it was done well (scope card, A/B/C decision cards, waiting for "go"). There is no Stop control for a running coordinator turn. Decide:
- When the coordinator must align before creating Tasks, a Board or an acceptance package, and how (briefing wording only, a server rule, or both). Say what counts as aligned.
- Whether to add Stop, where it appears, and what it does to Tasks or Board commits already created in that turn.

### Q3. `#n` routing
Any `#n` anywhere in a composer message routes the whole message to Task n ("…pause or cancel Task #1…" went to worker #1; on a ready Task it reset the candidate). Reassign cannot target the coordinator. Decide the routing rule (leading `#n` only, an explicit chip, a visible choice before send, or something else) and whether Reassign should offer the coordinator.

### Q4. The coordinator doesn't know what the person told a Task
When the person redirects a Task with `#n`, the coordinator isn't told. At review it treats the change as unrequested and asks about it, or sends the Task back to undo it (3/4 runs). Decide what the coordinator learns, when (at send time, at review, both), and whether the Ready card should show that the person redirected the Task.

## Answer format (round 1)

For each question: your recommendation, the main reason, what changes in `docs/architecture.md` / `packages/protocol` (additive or not), the risk, and a rough size (S/M/L). Keep each question under 250 words. Read-only: do not edit any file.
