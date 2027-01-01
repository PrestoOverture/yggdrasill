# Proposal

## Goal

A newcomer who goes from an empty folder to a working app doesn't meet the tool's own traces or puzzles on the way. The second trial on 2027-01-01 (`trial/report-a2.md`) finished every job in 44 minutes with no approval prompt and ended with "I would use it". What was left: worker checkouts inside `.git` forced a workaround into the user's code, six minutes without a sign of progress, replies hidden below the fold, and tests that only a click ties to the Board.

## Constraints

- **Owners:** Codex for `apps/server` and `packages/protocol`; Gemini for `apps/web`, after the protocol part it needs.
- **In scope:** where worker checkouts live; what a running Task says about itself; binding a merged Task's tests; the coordinator's wording; scrolling, the commit subject next to a one-click Merge, the coordinator's reply on the Board, and the worker pool before saving.
- **Out of scope:** what "unverified" means on the Board and when it is shown (P1 of the report): the person decides, see `openspec/ideas.md`. No new settings. No progress log in the conversation: one line per Task.
- Existing checkouts of running and Ready Tasks keep working where they are.
- Group 1 starts after `stay-on-the-board` group 1 is merged, because both change the coordinator's guidance and how processes of a checkout are found.

## Success Conditions

1. A server test shows that a new worker checkout and an integration checkout lie outside every `.git` folder and outside the project, that a Task from before the change finishes where it is, and that cleanup and recovery after a restart work for both places.
2. In a live run a Vite + Vitest project is built, tested and merged without a change to its file access settings because of the checkout's place.
3. Server tests show that a Task says what its worker does now (kind of tool or thinking), that this ends with the turn, and that it holds no command, path or other content.
4. Server tests show that tests added by a Task are bound after its Merge without the person, that it happens once per Merge, and that a test which fits no sample is left alone.
5. Guidance tests show: the coordinator uses the button names of the person's language, and doesn't send the person notes about its own tool use.
6. Web tests show: the newest message is in view after sending and after a reply when the person was at the end, and not moved when they had scrolled up; nothing hides behind the bars at the bottom.
7. Web tests show the running Task's activity in its conversation row and on the Board; the commit subject next to every Merge button; the coordinator's latest reply or question on the Board after sending from there; and that the chosen coordinator becomes the first worker, said before saving.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/lifecycle`: where checkouts live, activity of a running Task
- `tasks/worker-confinement`: other checkouts, now that they aren't inside the Git directory
- `coordinator`: binding tests after a Merge, wording
- `projects`: identity of the first commit (done with this proposal)
- `web/conversation`: scrolling, activity, commit subject
- `web/board`: activity, commit subject, the coordinator's reply
- `web/settings`: worker pool before saving
