# Proposal

## Goal

A person who looks at the Board for thirty seconds, a few times a day, sees everything that waits for them, answers it there, and asks for new work there. In the trial on 2027-01-01 a busy user lost 17 minutes to a question the Board didn't show, and had to leave the Board five times (`trial/report-c.md`).

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. The server group lands before the web group that uses it.
- **In scope:** questions, notes before Merge and replies as seen from the Board; writing to the coordinator from the Board; what the coordinator starts by itself; processes that Tasks leave behind; the Diff tab; the findings listed in the specs of this change.
- **Out of scope:** starting a Task on another Task's unmerged work (change `unattended-chains`); what a Merge writes (change `clean-history`); withdrawing queued messages.
- **Follow:** the specs listed under Capabilities.
- Protocol changes are additive. No new settings and no new approval steps.
- The Board's composer is the same as the conversation's: same routing, drafts, guards and errors. It isn't a second implementation.
- Nothing stops a process that the server can't attribute to the ended Task or check.
- Texts are short and plain, in English and Chinese. The coordinator is "主 Agent"; Chinese texts avoid the word 说.

## Success Conditions

1. Server tests show that the coordinator's guidance asks for every decision it waits for with `ask_question`, the first alignment included, with a proposal short enough to answer from the card.
2. Server tests show that an approval can carry a short note for the person, that it is redacted and limited, and that it reaches the Ready Task of exactly that candidate.
3. Server tests show guidance that the coordinator starts only work the person asked for or agreed to, makes small requests on the same files one Task instead of a chain, and widens the test command only after the added tests passed.
4. Server tests show that a process left behind by a worker or a check is stopped when the worker's session or the check ends, also after a server restart, and that processes of other Tasks and of the person keep running.
5. Web tests show one composer on the Board, also on an empty one: a message, a `#n` message and a feature's "Ask an agent" are sent without leaving the Board, and a draft is the same in both views.
6. Web tests show on the empty Board an open question with its answer field, a coordinator error and the coordinator's activity.
7. Web tests show the mark for unread replies and that it goes away when the conversation is seen, and the note before Merge wherever Merge is offered.
8. Web tests show that a Task that waits for another isn't counted as working, and that a feature whose Task waits for an answer doesn't read "Working now".
9. Web tests show the list of changed files in the Diff tab, with lock files and the Board file folded, and long lines readable in the panel's width.
10. The steps in `acceptance/scenarios.md` pass in a browser with real agents.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: questions as cards from the first turn; only agreed work; safe test command
- `tasks/review`: a note for the person before Merge
- `tasks/worker-confinement`: processes left behind
- `web/board`: composer and waiting items on the Board, the note, "Working now"
- `web/shell`: unread replies, coordinator activity, Tasks that wait for another
- `web/conversation`: the note before Merge
- `web/task-panel`: the Diff tab
- `web/settings`: agents that couldn't be checked start collapsed
