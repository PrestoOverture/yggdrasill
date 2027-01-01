# Proposal

## Goal

What a Merge writes into the person's Git history is something they would push and show to others without cleaning it up first. In the trial on 2027-01-01 a maintainer called it the one thing to fix: three Tasks became eight commits.

## Constraints

- **Owner:** decided in the roundtable in `roundtable/`. Then Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`.
- **In scope:** the commits a Merge creates, their messages and author; whether and when `.yggdrasill/board.json` reaches a branch; what the person sees about it before Merge.
- **Out of scope:** rewriting history that exists; pushing; pull requests.
- **Follow:** the specs `tasks/merge`, `board/editing` and `web/task-panel`.
- What was tested is what lands. Merge recovery after a crash keeps working, and projects with merged Tasks, Ready Tasks and a committed Board from before keep working.

## Success Conditions

Written after the decision.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tasks/merge`, `board/editing`, `web/task-panel`: to be detailed after the decision
