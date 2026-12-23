# Round 2: Codex

- **Q1: agree.** Allow unrelated staged, unstaged, untracked and ignored files. Refuse overlapping changes, including directory collisions and case aliases. Keep the branch, SHA and Git integrity checks. Before reversing an update, recovery verifies the journaled update against the candidate on every affected path. Partial updates and edits made after a crash are kept for inspection. Crash-recovery tests are essential. A refusal names the blocking files and leaves the Task Ready.
- **Q2: revise; accept briefing-first.** Ship the briefing and tool-description changes plus Stop first. Both observed failures skipped alignment entirely, so the gate would have missed them.
  - Aligned (Gemini's definition) means explicit agreement, a substantive adjustment that resolves the open choices, or delegation.
  - Blind-test the original vague request verbatim. Add the server gate if the coordinator declares alignment pending and proceeds anyway, including through a wake or restart.
  - Stop sits beside Send. It revokes the active turn's authority to change things, cancels its pending approval and prevents replay. Tasks, Board commits and submitted checks are kept.
- **Q3: agree.** One shared parser for a leading `#n`. Embedded mentions stay prose. The destination shows before send, with a Coordinator option and an evidence-reset warning. Reassign atomically redirects queued deliveries to the coordinator and keeps the original message and anchors. Unknown destinations return 404; unavailable ones return 409 with a coordinator option.
- **Q4: agree.** Record instructions immediately. Expose delivered instructions through `get_task`, every applicable review wake and bounded restart briefings, with no extra wake at send time.
  - Direct messages, redirects and worker-question answers amend the brief in chronological order, outside untrusted worker data.
  - Cancelled and reassigned deliveries are excluded from the original Task's review.
  - A conflicting hidden package is revised with `acceptance_revise`.
  - Ready details show a candidate-specific instruction count, linking to the thread. The count shows delivery, not compliance.
