# Round 2: Claude

**Agreed by all three in round 1:** one single-parent commit per Task, built before the checks, and the tested commit is the one that lands; worker commits stay in local refs; cleanup gets a new proof; old candidates land as they are; the person's Git identity; no internal identifiers in the branch; the message follows the repository's language and style and is shown before Merge.

**Who writes the message: revise.** Codex is right that it has to exist before the candidate is built. The worker writes it at the end of its turn. That removes the delicate point of my round 1, a commit that changes after its checks. Gemini's second writer (the coordinator seeds it on `create_task`) isn't needed: one writer, and the Task title as the fallback, not a text derived from changed paths, which says nothing.

**Editing: revise.** Editing in the Merge tab rebuilds and rechecks, and the approval carries over. Re-keying all evidence to the tree is a larger change for a rare case. A saved edit followed by Merge must not need a second click: it counts as a remembered click.

**Board file: keep, against Codex.** A Merge updates `.yggdrasill/board.json` only if the target already tracks it. Codex's objection is fair: earlier versions published the file without asking, so for those projects tracking isn't consent. But explicit-only publication leaves every shared Board stale from the next Merge on, and adds a click that the person must remember. New projects never get the file without a click. Projects from before keep what they have, and removing the file from the branch ends it: the server must take a missing file as "not shared", not as a conflict.

**Gemini's toggle: object.** It serves contributors to a repository that tracks a Yggdrasill Board but doesn't want it updated. We have met nobody like that. Add it when one appears.

**Local notes or SQLite for identifiers:** either, whichever Codex finds safer for recovery. They must survive a restart and never reach a branch.

**Lost verdicts:** Gemini's point that a lost clone loses human verdicts is real but small. The header says that the Board is local. No prompt.
