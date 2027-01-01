# Proposal

## Goal

What a Merge writes into the person's Git history is something they would push and show to others without cleaning it up first. In the trial on 2027-01-01 a maintainer called it the one thing to fix: three Tasks became eight commits, with an unfamiliar author and a tool file in each Merge.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. The server group lands first.
- **Decision:** `design.md`. Each of its points is binding.
- **In scope:** the commits a Merge creates, their messages and author; when `.yggdrasill/board.json` reaches a branch; what the person sees and can change before Merge.
- **Out of scope:** rewriting history that exists; pushing; pull requests; signing; the layout of the Diff tab.
- **Follow:** the specs `tasks/merge`, `tasks/lifecycle`, `board/editing`, `web/task-panel` and `web/board`.
- Protocol changes are additive. Projects with merged, Ready and running Tasks and a committed Board from before keep working.
- Every safeguard for the person's checkout stays: local edits, locks, crash recovery, moved targets.
- Messages from workers and the person are data: length and control characters are checked, secrets are redacted, and they never reach a shell.
- Texts are short and plain, in English and Chinese. Chinese texts avoid the word 说.

## Success Conditions

1. A server test merges a Task with two worker turns and finds one new commit on the branch, with the tested target as its only parent, the person's configured name and address, no `Ygg-` text and no change to `.yggdrasill/board.json`, also when the branch tracks that file.
2. Server tests show that this commit is the one the checks ran on, and that a target that moved still leads to a rebuild with fresh checks.
3. Server tests show that the worker's checkout and branch are removed after such a merge, that they stay when the record is missing or doesn't match, and that a stop at each step of a Merge recovers to one landing or none.
4. Server tests cover the message: written by the worker in the repository's style, replaced by a later turn, the fallback from changed paths, refused input, and the missing Git identity.
5. Server tests show that an edited message rebuilds, runs the checks, keeps the approval and waits for a click; that it survives a rebuild for a moved target; and that it ends when the worker changes something.
6. Server tests show that a Ready Task from before lands with its old shape, and that checks, Board results and acceptance evidence work with a Board that is only local.
7. A server test deletes the Board file from the branch and finds no divergence, a working Merge and the local Board unchanged.
8. Web tests show subject, body, author and "1 commit" before Merge, the edit with its recheck, and the notices for a missing identity and for signing.
9. Web tests show no "Commit to <branch>" badge in a project whose branch has no Board file, and where the Board can be shared instead.
10. The steps in `acceptance/scenarios.md` pass in a browser with real agents.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/merge`: one commit per Task, its message and author, cleanup without ancestry
- `tasks/lifecycle`: the worker writes the commit message
- `board/editing`: a Merge doesn't publish the Board; a deleted Board file
- `web/task-panel`: commit preview and message edit in the Merge tab
- `web/board`: the badge only for a shared Board
