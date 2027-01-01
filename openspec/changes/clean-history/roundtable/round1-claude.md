# Round 1: Claude

## 1. Shape
One commit per Task on the target branch, with the target tip as its only parent. The server already builds the candidate with `commit-tree` from a merged tree, so only the parents change: the same tree, one parent. The tested commit still is the commit that lands, and it still descends from the tested target, so the fast-forward of the checkout and its recovery stay as they are.

The worker's commits stay reachable under a private ref (`refs/yggdrasill/tasks/<id>`), so History, diffs and revert evidence can still read them, and no branch or log shows them. What changes:
- Cleanup asks today whether the candidate contains the worker tip. It must compare with the recorded worker commit of the landed candidate instead.
- A worker that goes on after its target moved takes the target by merge. That happens in its own checkout and never lands.
- Ready Tasks from before hold a two-parent candidate. Land them as they are. New builds use the new shape.

Against it: a large Task loses its steps, which matters for bisecting. Tasks are meant to be small, and today's worker commits are turns, not steps.

## 2. Message and author
The coordinator writes the message when it approves the candidate. It sees the diff and the log anyway. Guidance: follow the repository's recent subjects in language and style; with fewer than five commits, use the person's language. A subject of at most 72 characters, plus a short body when the reason isn't obvious. The server checks only length and control characters. Without a message (review skipped or unavailable) the Task title is the subject.

Author and committer are the person's own Git identity from the repository's config, as with any tool they run. Without one, today's identity stays. One short trailer is enough for recovery (`Ygg-Task: <number>-<attempt>`). If recovery can use the recorded commit instead, no trailer at all. I prefer none.

The Merge tab shows the message. Editing it gives a new commit with the same tree, so checks hold. I would show it now and add editing in the same change only if it's cheap, since telling the coordinator works too.

Setting the message at approval changes the commit after the checks ran on the candidate. The tree is the same, so record "tested tree" and accept a commit with that tree and that parent. This is the one delicate point.

## 3. Board file
The Board stays in its local ref and isn't written to the branch by a Merge, unless the branch already tracks `.yggdrasill/board.json`. To share it, the person clicks "Commit to branch", which exists. From then on the file is tracked and Merges keep it up to date, as today. So no setting is needed: the file's presence in the branch is the choice, and it travels with the repository.

Against it: a lost clone loses a Board that was never shared. It can be drafted again. Its tests and features live in the code.

The header's "Commit to main" shouldn't look like pending work in such a project. It becomes a quiet action in a menu, "Share the Board in this repository".

## 4. Settings
None.

## Cost and risk
The server part is medium: candidate parents, cleanup, trailers used by recovery, follow-up bases. The risk is in recovery after a crash, which has good tests. The web part is small.

## Later
Keeping several commits for one Task; pull requests; signing. If the person signs commits, an unsigned commit under their name may be refused by a remote. The Merge tab should then say so.
