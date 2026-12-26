# Proposal

## Goal

One click on Merge is enough, and the person never relays between agents to finish a merge or repeats a decision a worker should have received. In the dogfood run of 2026-12-25, 10 merges took 18 clicks, a conflict in one README line could not be solved without the person, and a change of mind had to be stated twice (`../fewer-approvals/dogfood-run-e.md`, issues 3, 4, 5 and 7).

## Constraints

- **Owner:** Codex for the server groups, Gemini for the web groups. In this session Claude workers cover the seats, as the person asked on 2026-12-24: Opus 5.6 for the server, Sonnet 5.6 for the web app.
- **In scope:** `apps/server`, `apps/web`, `packages/protocol` (additive).
- **Out of scope:** hidden acceptance rules, host checks, and who may merge: only the person's click ever starts a merge.
- **Follow:** `tasks/merge`, `tasks/lifecycle`, `tasks/review`, `web/conversation`, `web/board`, `web/task-panel`, and `design.md` here.
- The person's checkout is never touched except by the existing Merge step. Recovery after a kill keeps working at every new step.
- The person must always be able to take the click back.

## Success Conditions

1. With three Ready Tasks on one branch that don't conflict, one click on each merges all three. A test covers it, including a server restart while the second is rebuilding.
2. A remembered click does not merge, and the Task waits at Ready with a reason, when: the rebuilt checks are not a full pass, acceptance or review didn't approve, the worker had to change something, a new message reached the Task, or the person took the click back. A test covers each.
3. When the target and a Task added different lines at the same place in one file, the worker gets the files with both versions, edits them, and the next integration succeeds without a person. The test uses real Git and fails before the change. It also covers other files changed on the target, a file deleted on one side, and markers left in place.
4. A message sent to a Task before its worker starts is part of the worker's first prompt and stated to override the brief. Several waiting messages arrive together in one turn, in order. Tests cover both, and that none is lost or delivered twice after a restart.
5. After a merge whose worker folder holds only ignored files such as `node_modules`, the folder and the branch are gone. Untracked, changed or hidden files still keep it. Tests cover both.
6. Commits in the project's history read `<Task title> (Task #n)` and `Merge Task #n: <Task title>`, with no internal IDs in the subject. Recovery after a kill still recognises merges made before and after this change.
7. Web tests cover the waiting merge on the Task row, the Task panel and the Board rail, and taking it back.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/merge`: the remembered click, conflict repair, cleanup, commit messages
- `tasks/lifecycle`: messages before the first turn and several at once
- `web/conversation`: a merge that waits for its rebuild
