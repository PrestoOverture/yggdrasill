# Proposal

## Goal

A Task update or a review that the coordinator had taken when it ran out of quota isn't lost. The person comes back after the limit has reset and finds the work reviewed and handled, not stopped or marked "not reviewed".

Seen on `main` with the fake agent: a review turn that ends in a usage limit with a reset time is dropped, and the Task goes to Ready as "not reviewed" at once. A Task update that a failing turn had taken is dropped in the same way.

## Constraints

- **Owner:** Codex for `apps/server`, Gemini for `apps/web`. In this session one Claude worker (Opus 5.6) covers both seats, server first.
- **In scope:** `apps/server/src/m8`, `apps/server/src/store/m8.ts`, the quota check in `apps/server/src/agents/acp/adapter.ts`, and in `apps/web` the state text of a Task whose review waits for the reset.
- **Out of scope:** `packages/protocol`; quota errors of Task workers; when a person's message starts the coordinator; asking a provider for the remaining quota.
- **Follow:** the specs `coordinator`, `tasks/review`, `agents/settings` and `web/task-panel`, and `design.md`.
- No loop: one attempt for each reset time or start.
- Turns and Tasks stored before this change still load and work.
- Texts are short and plain, in English and Chinese. The coordinator is "主 Agent"; Chinese texts avoid the word 说.

## Success Conditions

1. A server test lets a turn that took a Task update end in a usage limit with a reset time. After that time the coordinator starts once and receives the update once. Upkeep after a merge and finished acceptance base checks behave the same.
2. A second usage limit at that moment waits for its own reset time, and nothing is lost. The same with a server restart before the reset, and with one after it.
3. After an error without a known reset time, the update waits and is delivered with the next start by the person or by new Task work. It starts nothing by itself, also after a restart.
4. Updates that arrive while one waits are delivered with it in one turn, at most 12 Task signals.
5. A review whose turn ends in a usage limit with a reset time stays in review, and the coordinator reviews the same candidate after that time, also across a restart. A candidate that becomes ready for review meanwhile waits too.
6. Without a known reset time, or after any other error, the Task goes to Ready as not reviewed, as before. The person can merge a waiting Task without a review at any time, as before.
7. A Codex error with code -32003 counts as a quota error whatever its text says. Another error whose text mentions spending doesn't.
8. Web tests show that a Task whose review waits for the reset says so with the time, in the Task panel, the sidebar, its row and on the Board, in both languages.
9. The steps in `acceptance/scenarios.md` pass in a browser.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: Task updates of a failed turn; what starts at the reset time
- `tasks/review`: a review waits for a known reset time
- `agents/settings`: which failures count as a quota failure
- `web/task-panel`: a review that waits for the reset
