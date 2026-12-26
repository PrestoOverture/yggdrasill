# Proposal

## Goal

The Board shows the project as it is now, also after a commit made in a terminal, and nothing the person was about to merge disappears while its checks run again. Two texts on the Board that mislead say what they count.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. In this session one Claude worker (Opus 5.6) covers both seats, protocol first.
- **In scope:** noticing outside changes of the current branch in `apps/server`; one additive optional field on the Board scene in `packages/protocol`; the Board, the tray and the Task row in `apps/web`.
- **Out of scope:** uncommitted edits; which Tasks may merge; how a remembered Merge works; the Problems filter; the Board at 400 px.
- **Follow:** the specs `board/editing`, `board/work-status`, `web/board` and `web/conversation`, and `design.md`.
- No Git process and no scene is started on a timer; nothing runs while no browser is connected.
- Texts are short and plain, in English and Chinese. Chinese texts avoid the word 说.

## Success Conditions

1. A server test commits, switches the branch, and changes the tracked Board outside the app. Connected clients get one Board notice for each within three seconds, and none when nothing changed or no client is connected. It works for a linked worktree and with packed refs.
2. The app's own commits and merges cause no extra scene compile, counted in a test.
3. Web tests show that a Task whose Merge was taken back stays in the tray and in the Board's "Ready to merge" group while its checks run again, without a Merge button, and gets the button back at Ready. If the checks fail, it leaves.
4. Web tests show that choosing "Unmapped files" dims no feature and lists the files in the rail, with a count when there are more than shown.
5. Web tests show that a branch says how many of its samples passed unverified, also when none is verified.
6. The steps in `acceptance/scenarios.md` pass in a browser, in English and Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/editing`: outside changes of the branch reach an open Board
- `tasks/merge`: when the mark of a taken-back click ends
- `web/conversation`: the tray while checks run again
- `web/board`: the Ready group while checks run again; unmapped files; unverified samples of a branch
