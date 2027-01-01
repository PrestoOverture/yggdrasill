# Keep up with the person

## Goal

Somebody who interrupts, sends several wishes in a row and presses Stop is never misled and never waits without a sign. The live testers of 2027-01-02 (trials m and n) got everything they asked for, but Stop during a review turned a Task into a plain green "Ready" with an English reason, four messages in a row were handled one by one over five minutes, the coordinator called a queued Task "running", and the reply field of a long question was out of sight.

## Constraints

- Codex's seat: group 1 (`apps/server`, `packages/protocol`, additive). Sonnet 5.6 takes it while Codex is out of quota. Gemini: group 2 (`apps/web`).
- Stop keeps its meaning: nothing starts by itself because of it. A stopped review is a signal to the person, not a gate: the Task can still be merged without a review after confirming, as during any review.
- No new dialog, setting or approval. The coordinator's guidance stays short: replace sentences rather than adding beside them.
- No server text decides what the person reads: a reason for a missing review travels as a code, the words are the web app's.
- Out of scope: time estimates; drafting the Board of an existing project without being asked; which features a Task touches besides its declared ones; native conflict handling.

## Capabilities

### Modified Capabilities

- `tasks/review`: a review the person stopped; the reason for a missing review
- `coordinator`: several waiting messages in one turn; what a new Task really does; no second confirmation
- `web/conversation`, `web/task-panel`, `web/shell`: how this looks; the reply field; Escape; steady header

## Success Conditions

1. A test stops the coordinator's turn while it reviews: the Task stays in review, marked as waiting because the person stopped it, also after a restart; nothing starts by itself. The next start of the coordinator, by a message or by other work, reviews the same candidate. Merging meanwhile needs the usual confirmation for unreviewed work.
2. Tests for every way a review is missing: the verdict carries a code besides its summary, older stored verdicts without one still load.
3. A test sends four messages while a turn runs: the next turn holds the three or four waiting ones in order, each once. Stopping that turn marks all of them as stopped; an error or a restart makes all of them wait again.
4. A test creates more Tasks than can run at once: the result of `create_task` says which one runs and which one is queued and why. Tests of the guidance for the rest.
5. Web tests in both languages for group 2, including the reply field of a question with a 60-line proposal in a 1440×900 window being in view without scrolling.
6. Live with the account "Work", a tester who keeps interrupting: none of the points above is reported again.
