# Proposal

## Goal

When the coordinator is out of quota and the person chooses another agent or model, the waiting work goes on with that choice at once. Today the banner advises this very step, and it makes a waiting review "not reviewed".

## Constraints

- **Owner:** Codex for `apps/server`. In this session a Claude worker (Opus 5.6) covers the seat.
- **In scope:** `apps/server/src/m8` and its tests.
- **Out of scope:** `packages/protocol`; `apps/web`, except the quota banner's button and hint, added after acceptance; a changed choice without a quota error, which still waits for a message or the start; messages of the person, which still don't start the coordinator by themselves after a failed turn.
- **Follow:** the specs `coordinator` and `tasks/review`, and `design.md`.
- The confirmation before project context goes to another provider stays as it is. Nothing is sent before the choice is accepted.
- One attempt for each choice, no loop.

## Success Conditions

1. A server test chooses another model while a review waits for the reset time. The new coordinator starts once, without a message, and reviews the same candidate and attempt. The Task is never marked not reviewed. The same with another agent after the provider confirmation; a refused or unconfirmed choice changes nothing and starts nothing.
2. Task updates, upkeep and finished acceptance base checks that wait after the failed turn are delivered to the new choice once, in the same start, also if the quota error had no known reset time.
3. If nothing waits at the time of the choice, no session starts. A Task that becomes ready for review afterwards starts the new coordinator and is reviewed. The same after a server restart in between.
4. If only the person's messages wait, the choice doesn't start the coordinator. If Task work starts it, the messages are delivered with it once.
5. If the new choice meets a usage limit too, the review waits for the new reset time. If it fails for another reason, the Task goes to Ready as not reviewed, once.
6. Choosing the same agent and model again, or saving only the worker list, leaves the quota error and the waiting work as they are.
7. A choice without a quota error behaves as before: it waits for a message or the start, also across a restart.
8. The steps in `acceptance/scenarios.md` pass in a browser.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: a choice made during a quota error; what may start waiting Task work
- `tasks/review`: a review that waits for the usage limit follows another choice
- `web/conversation`: where the quota banner's button leads (added after acceptance)
