# Design

Decided in a roundtable on 2027-01-01 (`roundtable/`), two rounds, by consensus.

## Decision

1. **Shape.** A merged Task is one commit whose only parent is the tested target. The server builds it from the merged tree before the checks, and the tested commit is the one that lands. The worker's own commits stay in local refs for History, diffs and repair, and never reach a branch of the person.
2. **Proof.** For each candidate the server keeps a private, immutable record under the candidate's SHA: Task, attempt, target, tree, worker tip and Board pin, held by a private commit with the candidate and the worker tip as parents. Cleanup of the worker's checkout uses it in place of ancestry. Without proof the checkout stays. Two builds never share a SHA.
3. **Message.** The worker writes subject and body with a tool at the end of its turn, for the whole change, in the repository's language and style: its contribution guide, then recent subjects, else English. Without one, the server derives a short subject from the changed paths. The Task's title stays in the person's language and is not the fallback.
4. **Person's edit.** An untouched message costs one click. An edited one is saved with "Update message and recheck", which rebuilds, runs the checks again and keeps the approval, and then needs a Merge click. The edit survives rebuilds for a moved target and ends when the worker changes something.
5. **Identity.** Author and committer come from the person's Git configuration for that repository. Without one, today's Yggdrasill identity is used and the Merge tab says so. No internal identifiers in the message. Commit signing isn't done, and the Merge tab says so when the repository asks for it.
6. **Board file.** A Merge never writes `.yggdrasill/board.json`. Only "Commit to branch" does. The checks use the pinned local Board. If the person deletes the file from the branch, the Board is simply local again: no divergence, nothing blocks.
7. **No settings.**
8. **Before this change.** Ready Tasks from before land exactly as checked. A rebuild takes the new shape. Old trailers stay readable. No history is rewritten.

## Alternatives

- **A Merge updates the file where the branch already tracks it** (Claude, and Gemini in round 1). Dropped: earlier versions published the file without asking, so tracking isn't consent, and it pollutes reverts and contributions.
- **A toggle for that** (Gemini, round 1). Dropped with it.
- **The coordinator writes the message at approval** (Claude, round 1). Dropped: the commit would change after its checks, and a review can be missing.
- **Accept another commit with the same tree as checked.** Dropped: checks, acceptance and revert evidence are all keyed by the SHA.
- **Identifiers in Git notes** (Gemini, round 1). Dropped: notes can be changed.

## Dissent

None on the decision. Claude notes the cost: a shared Board is out of date in other clones until someone clicks "Commit to branch".

Left for later: several commits per Task, signing, a local backup of an unshared Board.
