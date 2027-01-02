# Signs of life, and a Board that knows a Task is Ready

## Goal

Somebody who waits can tell an agent that thinks from one that hangs, and a Task that only waits for the Merge click doesn't make the Board look worse. In trial t (`openspec/changes/existing-project/trial/report-t.md`) two stretches of 103 and 171 seconds showed nothing but a growing "2 min ago" while the agent had sent a thought every three seconds, and with Task #1 Ready the Board said "in progress 2" and turned two green features into "not tested".

## Constraints

- Codex's seat: group 1 (`apps/server`, `packages/protocol`). Gemini: group 2 (`apps/web`), after it.
- `packages/protocol` stays additive. No new view, no setting, no percentage and no guess how long it takes.
- The activity stays free of content: no thought, command, path or title. Only a time is added.
- What the person decides later stays as it is: how a feature with passing tests and an agreed behaviour without a test is called once no Task works on it.
- A feature never looks better than its own tests: hiding the gap is limited to agreed behaviours of a feature that an unmerged Task names.

## Capabilities

### Modified Capabilities

- `tasks/lifecycle`, `coordinator`: time of the last sign; an agreed example is part of the brief
- `board/evidence`: agreed behaviours while their Task is open
- `board/work-status`: a Ready Task isn't work in progress
- `web/conversation`: what the lines say while an agent thinks
- `tasks/checks`: why a test was skipped

## Success Conditions

1. Tests: thoughts and message text that arrive during a turn move the time of the last sign for a worker and for the coordinator, at most one update per Task or project in five seconds from this alone. Tool updates stay as quick as today. No content in the payload.
2. Tests: a feature with 40 passing tests to which an open Task adds an agreed behaviour without a test stays passed while the Task is queued, working, in review, Ready or merging, in its state, its branch and the overview's count. The behaviour itself says that it is planned. After the Merge, or when the Task was cancelled, today's rule holds.
3. Tests: a feature whose only open Task is Ready isn't in Working, whether the Task names it or its checkout touches it. If a second Task works on it, it is.
4. Test: the coordinator's instructions say that an example or sample output the person agreed to goes word for word into the brief and into a behaviour on the Board, and that the review compares it.
5. Web tests in both languages: an agent that thinks for two minutes and sent something three seconds ago reads as thinking with recent signs; one that is silent for more than a minute says for how long. Both for the coordinator's bar and the Task row.
6. Live, in the next trial: no stretch in which the tester takes a thinking agent for a hanging one, and no feature that turns "not tested" because of a Task.
