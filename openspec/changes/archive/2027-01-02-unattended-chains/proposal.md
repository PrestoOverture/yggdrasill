# Unattended chains

## Goal

Work that builds on other work goes on while the person is away. Today a Task that depends on another waits until the person has merged the first one, so a line of three needs three visits. In one trial the user called this a reason to go back to a single chat (`openspec/changes/archive/2027-01-01-stay-on-the-board/trial/report-c.md`, P0-2). In another the coordinator gave up the line and made one large Task, which can't be refused in parts.

When done, the person comes back to up to five Tasks in order, each checked and reviewed on its own, and merges them with one click or one by one.

## Constraints

- **Decided in `design.md`.** What it leaves for the person is built in the narrower way.
- Codex: groups 1 to 4 (`packages/protocol`, `apps/server`). Gemini: group 5 (`apps/web`). Protocol changes are additive; old saved projects load.
- Only the person's click brings work to their branch.
- Out of scope: a base made from several unmerged candidates, moving a Task within a line, starting before the lower Task is Ready, a setting.

## Capabilities

### Modified Capabilities

- `tasks/lifecycle`: when a Task starts, what it waits for, limits, changes below
- `tasks/merge`: what a candidate builds on, the order of a line, merging a line
- `tasks/review`, `tasks/acceptance`: what is compared
- `coordinator`: how to cut Tasks
- `board/work-status`, `web/conversation`, `web/task-panel`: what the person sees

## Success Conditions

1. Real-Git tests with the fake agent: four Tasks in a line become Ready without a click while the branch doesn't move. The branch then gains exactly the four checked commits in order, without a rebuild, through one click on the line and, in another test, through four.
2. A test reworks the lowest Task so that it drops a file it had added. Each Task above leaves Ready at once and can't be merged, also after a server restart in between. When the line is Ready again, no candidate holds that file, no worker of the upper Tasks had a turn, and each got a fresh review.
3. Tests for a message-only change below (new commits, checks, approval kept), a conflict (one repair turn), a discarded lower Task (work kept, one wake), a late result of an older build (dropped), and a lower Task that fails its checks (nothing starts on it).
4. A merge request for an upper Task while the lower one is unmerged is refused by the server, with any confirmation, and changes nothing.
5. A merge of a line whose second Task can't land merges the first, says so, and leaves the rest Ready.
6. The sixth Task of a line, and the seventh Task of a project that builds on unmerged work, wait and say why.
7. A revert control for an upper Task compares with the lower candidate. A hidden package is accepted only with that candidate as its checked base.
8. Web tests in both languages for the waiting text, "On top of #2", "Merge #2 first", and the line's button with its list.
9. Live run with the account "Work" by `acceptance/scenarios.md`.
