# Clear handover

## Goal

What the person is told around a Merge, a discard or a question is true at that moment, said once, and in words they know. Both live testers of 2027-01-02 (`openspec/changes/archive/2027-01-02-unattended-chains/acceptance/report-live-k.md`, `report-live-l.md`) got their work without a rescue, but stumbled over two summaries of one Merge, "can't merge at once" in the middle of a Merge that worked, a discard that didn't mention the two Tasks on top, "paused" for a Task that was running, a message that seemed to vanish, and plans written twice.

## Constraints

- Sonnet 5.6 for Codex: group 1 (`apps/server`, `packages/protocol`, additive). Gemini: group 2 (`apps/web`).
- No new dialog, setting or approval. Texts get shorter, not longer.
- The server states facts; the coordinator's guidance stays short. Replace sentences rather than adding beside them.
- Out of scope: what is verified without independent proof; the first language of a browser that reports English; the brief itself, which stays what the worker got first.

## Capabilities

### Modified Capabilities

- `tasks/merge`, `tasks/lifecycle`: one wake for a merged line; what runs when a lower Task ended
- `coordinator`: words, and a question without a second copy of it
- `web/task-panel`, `web/conversation`, `web/settings`, `web/shell`: discard, messages in order, a line that is being merged, Escape, counts

## Success Conditions

1. A test merges a line of five in one click while the coordinator is free: it gets one wake that holds all five, also when a Task takes longer than the two seconds of batching. A line that stops leads to one wake for what merged.
2. A test discards a lower Task while the next one runs: the wake names which Task still runs to the end of its turn and which wait.
3. Tests of the briefing: a question's message isn't repeated in prose; no names of environment variables, Board ids or functions in messages to the person unless they asked about the code.
4. Web tests in both languages: discard names the Tasks on top; a message sent to a Task stands at its place in time; a line that is being merged says so and how far it is; Escape closes Settings right after it opened; each "needs you" count equals the entries below it.
5. In the next live trial no tester reports one of these again.
