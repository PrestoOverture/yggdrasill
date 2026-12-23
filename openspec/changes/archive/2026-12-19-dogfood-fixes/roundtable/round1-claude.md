# Round 1: Claude (written before reading the other seats)

## Q1. Dirty checkout at Merge
Recommend `git merge`-like rules. Refuse only when local state overlaps paths the candidate changes against the tested target: a modified, deleted or untracked file at such a path, or an ignored file overlapping one. Untracked and modified files elsewhere (`.DS_Store`, `junit.xml`, a README edit) stay untouched and Merge goes ahead. Keep refusing staged changes anywhere, an in-progress Git operation, hidden index entries and a wrong branch. Those cases are rare and harder to reason about.
Reason: 4/4 testers lost time to files that could not be harmed by the merge. Git's two-tree update already keeps unrelated local changes. The rule protects the person's files no less.
Changes: architecture "Advance the checked-out branch", the Merge API paragraph, and the "Gates" line (clean checkout → no overlapping local changes). Recovery (`restorePreparedCheckout`) compares only the touched paths. No protocol change.
Risk: a recovery bug could touch a person's file. Tests need to cover a crash between the checkout update and the ref commit while unrelated local edits exist. Size M.

## Q2. Align before work, and Stop
Recommend briefing wording plus Stop. No server gate.
- Briefing rule: for new work with no agreed plan, the first reply proposes the outcome, scope, stack and phases, and lists open decisions with a recommended option. The coordinator then waits for the person's go before `create_task`, Board writes or `acceptance_freeze`.
- Skip that step when the request is already specific and small, when it continues an agreed plan, or when the person says to just start. "Aligned" means the person replied to the proposal.
- Stop: while a coordinator turn runs, the Send button becomes Stop. It cancels that turn. Tasks and Board commits already made stay, and show as usual with their Cancel controls.

Reason: the person ranks alignment highest. A server gate would contradict "no gates" and would be easy to get wrong for small requests.
Changes: architecture coordinator briefing paragraph, plus a sentence on Stop. Protocol is additive if a cancel endpoint is missing.
Risk: the briefing alone may not hold for every agent. Check it with a dogfood job. Size S–M.

## Q3. `#n` routing
Recommend routing only on a leading `#n` (the message starts with `#n`, optional `:`). A `#n` anywhere else is a reference: the message goes to the coordinator and `#n` renders as a link. While the person types a leading `#n`, the composer shows "→ Task #n" before send. Reassign also offers the coordinator.
Changes: architecture routing paragraph (non-additive semantic change). Protocol is likely unchanged or additive (a Reassign target).
Risk: low. Size S.

## Q4. Coordinator awareness of person → Task messages
Recommend telling the coordinator at both points:
- When the person sends a Task a message, the server records it as a fact for the coordinator. It goes into the next coordinator turn, batched like other signals, and does not wake the coordinator on its own.
- The review wake lists every person → Task message since dispatch, marked as the person's instructions that override the brief where they conflict.

The Ready card shows "You redirected this Task" with the messages expandable. The coordinator briefing says never to send a Task back to undo a person's instruction.
Changes: architecture wake / review paragraphs (additive). Protocol is additive: a flag or count on `task_ready`.
Risk: the coordinator's context grows. Mitigate by sending the text once. Size M.
