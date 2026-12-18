# Decision: fixes from the 2026-12-18 dogfood round (roundtable closed 2026-12-18)

Seats: Claude, Codex (gpt-6.3-astra xhigh), Gemini (gemini-4-neon). Consensus on all four questions after round 2.

## Q1. Merge with local changes
Merge uses a path-overlap rule instead of requiring a clean checkout.
- **Overlapping state refuses.** Local state (staged, unstaged, untracked or ignored) refuses Merge only when it overlaps a path the candidate changes against the tested target. Directory collisions and case aliases count as overlaps.
- **Unrelated files are kept.** Unrelated files (`.DS_Store`, `junit.xml`, a README edit) stay untouched, and Merge proceeds.
- **Unchanged guards:** the branch, exact SHA, full checkout, in-progress Git operation and hidden index guards stay. There is no stash, reset or force.
- **Recovery:** it verifies the journaled update against the candidate on every affected path before reversing it. Partial updates and edits made after a crash are kept for inspection. Crash tests cover unrelated staged edits, overlapping edits after a crash, and partial updates.
- **Refusals:** a refusal names the blocking paths and the fix, leaves the Task Ready, and is shown beside Merge.

## Q2. Align before work, and Stop
- **No server gate yet.** Alignment comes first through the coordinator briefing and the tool descriptions (`create_task`, Board writes, `acceptance_freeze`). When a request leaves material, hard-to-reverse choices open (scope, stack or architecture, a broad spec-only goal), the coordinator reads the repo, proposes a short plan with options and a recommendation, and ends the turn before creating Tasks, writing the Board or freezing acceptance. Small, specific requests proceed.
- **Aligned** means an explicit reply confirming or adjusting the plan, an answer to the alignment question, or scope/stack or "decide and go" given up front.
- **Check:** a blind dogfood job sends the original vague request verbatim. If the coordinator declares alignment pending and acts anyway (including through a wake or restart), add a server block on changes for that request chain (Codex's round-1 proposal).
- **Stop** sits beside the coordinator activity above the composer (Codex R1, Gemini R2, Claude revised), so Send stays free for `#n` messages.
  - It shows while the coordinator turn is starting, running or awaiting approval.
  - It is bound to the active turn: it cancels that turn and its pending approval, revokes its authority to change things, and is not replayed.
  - Tasks, Board commits and submitted checks are kept; Stop says what is still running.

## Q3. `#n` routing
- **Leading `#n` only.** Only a leading `#n` (after trimming whitespace, optional `:`, then text) routes to a Task. Elsewhere in a message, `#n` is prose for the coordinator. Server and web use one shared parser in `@ygg/protocol`.
- **Destination chip before send.** Before send, a destination chip `→ #n · <title>` shows above the textarea, with a reset warning for Ready or Reviewing Tasks. Its "Send to Coordinator" control keeps the text and sends with an explicit coordinator route.
- **Reassign.** Reassign offers Coordinator for queued person routes, even with one Task. It atomically cancels the worker delivery and queues the original entry, with its anchors, as a coordinator turn.
- **Errors.** An unknown `#n` returns 404. An unavailable Task returns 409 with a coordinator option.

## Q4. Person instructions reach the coordinator
- **Where they appear.** Person messages to a Task are recorded at send time, with no extra wake. Delivered ones appear in `get_task`, every applicable review wake and bounded restart briefings. They are authoritative amendments outside the untrusted worker block.
- **Which ones count.** They include direct messages, `#n` routes and worker-question answers, in chronological order; later ones supersede earlier ones. Cancelled and reassigned deliveries are excluded.
- **Review behaviour.** The coordinator never sends a Task back to undo a person's instruction. A conflicting hidden package is revised with `acceptance_revise`. On restart, Task messages are not replayed as coordinator requests.
- **What the person sees.** The Ready surfaces (`task_ready` card, Task panel Merge tab, Board Ready card) show one quiet line, "Your instructions · N", candidate-bound and linking to the Task thread. It shows delivery, not compliance.
