# Round 1: Gemini (gemini-4-neon)

## Q1. Dirty checkout · S
Match `git merge` (fast-forward). Refuse only when local tracked or index changes, untracked files or ignored files overlap the paths changed in `targetSha..candidateSha`. Check directory prefixes and `core.ignorecase`, extending the ignored-file loop at land.ts:47-53. Keep `read-tree -m -u` (land.ts:91-97). Scope `restorePreparedCheckout` (land.ts:115-126) to verify and reverse only the touched paths.
When Merge still refuses, show the named files beside Merge on all three surfaces (ConversationTaskRow, TaskPanel, BoardM8Cards) with a plain hint: "commit, stash, or move these files, then retry Merge". No force-overwrite button.
Changes: architecture Merge, Advance, Recovery and Gates sections. No protocol change.
Risk: the scoped restore must check staged, unstaged and untracked overlap carefully, including renames and submodules.

## Q2. Align-first via briefing and tool wording (no hard server gate) + Stop · M
- Briefing: replace "make ordinary decisions yourself" (coordinator.ts:242) and reinforce the `create_task` / `acceptance_freeze` descriptions (task-tools.ts:69-108). When material, hard-to-reverse choices are open (scope, stack or architecture, a broad spec-only goal), inspect the repo, present a concise plan or options, and end the turn before creating Tasks, a new Board or an acceptance package. Small unambiguous requests proceed.
- Aligned means: an explicit reply confirming or adjusting the plan, an answer to an alignment `ask_question`, or scope/stack (or "decide and go") supplied up front.
- Stop: a Stop button next to Send (ConversationView.tsx:1066-1075) while the coordinator is running or starting. Tooltip: "Stop coordinator turn (Tasks keep running)". It cancels only the active coordinator turn and its pending coordinator approval, and marks the streaming message interrupted. Created Tasks and Board commits are kept.
- Changes: additive `POST /api/projects/:projectId/conversation/stop`, which reuses `sessions.cancel` and the existing frames.
- Why no gate: a hard gate would become an approval queue. If a later dogfood shows slips, add a soft guard on empty-repo first turns.

## Q3. Leading `#n` only + live routing pill · M
- Match only at the start, in both server (index.ts:182) and web (m8-cards.ts:80): `/^\s*#([0-9]+)(?![\p{L}\p{N}_])/u`. Update the placeholders to say "start with #n".
- While typing, a pill above the textarea reads "→ Sending to #n · <title>" and has a one-click "Send to Coordinator" toggle. For a ready or reviewing Task, the pill includes the candidate-reset warning.
- Reassign always shows on queued route chips, even with one Task, and lists Coordinator first. The server atomically cancels the queued Task message and queues a coordinator turn.
- Protocol (additive): `{routeCardId, target: "coordinator"}` in the reassign request, and optional `reassignedTo: "coordinator"` on the routed card.
- Risk: "#1 won't merge" still goes to #1 unless toggled. A worker may dequeue the message before Reassign.

## Q4. Person instructions at review · S
- Put the delivered `source: "user"` Task messages (redirects and question answers, with timestamps) into `reviewText` (coordinator.ts:315-348). They go outside `<untrusted_worker_data>`, as authoritative amendments that supersede conflicting parts of the brief. If they conflict with a hidden package, review uses `acceptance_revise` rather than rework.
- Also include them in `get_task` and in bounded restart briefings. No wake at send time.
- UI: no change to the conversation row. On the Ready detail surfaces (Board Ready card, TaskPanel Land tab, `task_ready` card), one quiet line such as "Includes 1 direct instruction", linking to the Thread.
- Protocol (additive): optional `userRedirectCount` on WorkItemCandidate/WorkItem and BoardM8Ready.
- Risk: a redirect to #1 that affects #2 isn't seen until #1 reaches review.
