# Round 1: Codex (gpt-6.3-astra, xhigh)

## Q1. Allow unrelated local changes at Merge · M
Replace the clean-checkout requirement with a path-overlap rule. Preserve unrelated staged, unstaged, untracked and ignored files. Refuse overlapping changes, including file/directory collisions and case aliases. Keep the guards for branch, exact SHA, full checkout, conflicts and in-progress Git operations. Never stash, reset or overwrite automatically.
Reason: the blanket refusal is at land.ts:44. Two-tree `read-tree -m -u` already carries forward independent index and working-tree changes. Keep explicit ignored-file protection. Disable rename detection consistently and enumerate real untracked paths to avoid false directory overlaps.
Changes: architecture 374, 537, 625. Behaviour relaxed, no protocol change. Refusals keep the Task Ready and name the blocking paths.
Risk: restorePreparedCheckout (land.ts:115) checks the whole index and tree. Scope both checks to the candidate's changed paths and recheck obstructions in reverse. Reverse only a journaled, complete update on the original target; otherwise preserve files and report that recovery is needed. Crash tests are needed for unrelated staged edits, overlapping edits made after the crash, and partial updates. If preservation can't be shown for a class of changes, keep the stricter rule for that class.

## Q2. Align on consequential choices and add Stop · L
Use the briefing and enforce it on the server.
- When to align: the person asks for it, or consequential choices are left open (scope, stack, persistence, compatibility, acceptance environment). A specific request consistent with earlier decisions, or explicit delegation, counts as already aligned.
- How: read first, then put one short plan through `ask_question`, with defaults, exclusions and how to verify. Wait for substantive agreement or delegation before creating Tasks, writing the Board or freezing acceptance.
- Enforcement: once the coordinator declares alignment pending, the server durably blocks those mutations for that request chain, including wakes. Today Board authorization checks only the selected session (mcp/server.ts:38). The briefing discourages questions today (coordinator.ts:242).

Stop sits beside the coordinator activity above the composer, including during approval waits. It is bound to the active turn. It immediately revokes that turn's authority to change things, calls sessions.cancel (manager.ts:771) and prevents an automatic replay. Existing Tasks, Board commits and submitted checks are kept. Stop says what is still running; Task Cancel stays a separate control.
Changes: Coordinator questions, mutation and restart rules. Protocol is additive: an optional alignment purpose, the active turn ID and a project-scoped Stop endpoint.
Risk: the agent may skip declaring ambiguity. If blind reruns repeat this, require an explicit alignment basis before the first change.

## Q3. Leading address with visible destination · M
Only a leading `#n` followed by whitespace and content routes directly; leading whitespace is trimmed first. Any other mention is prose for the coordinator. A removable destination chip with the Task title shows before send. Removing the chip sends the text to the coordinator. Warn inline when addressing a Ready or Reviewing Task.
Both the server (m8/index.ts:182) and the web (m8-cards.ts:80) parse a mention anywhere in the text. A queued message supersedes review (tasks.ts:260), and worker acceptance clears the Ready evidence (tasks.ts:482).
Reassign offers Coordinator for queued person routes. It atomically cancels the worker delivery, updates the route card and queues the original entry, with its anchors, as a coordinator turn.
Error cases: an unknown destination returns 404; an unavailable one returns 409 with a coordinator offer. Server and web share one parser through protocol.
Changes: replace the routing paragraph (496) and reconcile the contradictory closed-Task rule (527). The Reassign wire change is additive, but routing behaviour changes on purpose.
Risk: a message like "#1 why did Merge fail?" is still ambiguous. If the visible destination fails usability testing, require explicit chip selection.

## Q4. Make delivered person instructions part of review · M
Record each instruction at send time. Coordinator reads see it immediately, and every applicable review wake includes it. No extra coordinator turn per redirect.
- What counts: direct Task messages, `#n` routes, and worker-question answers with their question context.
- Queued is kept apart from delivered. Only instructions delivered to the final destination amend the review brief.
- Instructions are kept in chronological order; a later explicit decision supersedes an earlier one. Genuine contradictions are asked about.

The delivery ledger already exists (tasks.ts:241). Review wakes (coordinator.ts:310) and ordinary wakes (:367) carry no authoritative person amendments.
Changes: review (644) and restart briefing (840). On restart, Task-directed messages must not replay as new coordinator requests. Protocol is additive: an optional candidate-bound person-message count and latest message ID on WorkItem, Ready evidence and Board Ready. The card shows "Your instructions · 2", linking to the Task thread; this shows delivery, not compliance.
Risk: prompt size. Bound and redact the text, mark omissions, and let the coordinator fetch the rest. Keep the person's instructions apart from untrusted worker reports.
