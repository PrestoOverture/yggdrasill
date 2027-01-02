# Said in order

## Goal

The conversation reads in the order things were said, agreeing to a plan takes one click, and a finished Task isn't called "planned". Trial r (`archive/2027-01-02-heard-at-once/trial/report-r.md`) confirmed the faster start and left these: since messages reach the running turn, the coordinator's answer to the third message was added to its bubble above that message; the card said "just reply OK" but made the person type it, and its last lines were cut although there was room; and with three Tasks ready to merge the Board said "planned 3", with the features of all five Tasks listed on each of them.

Trial s added one more case: the person's wish waited 55 seconds behind the Board edits after a Merge, and that turn's closing words, already out of date, then stood below the wish (twice).

## Constraints

- Codex's seat (Sonnet 5.6 while Codex is out): group 1 (`apps/server`, `packages/protocol`, additive). Gemini: group 2 (`apps/web`), after the protocol of group 1 and after group 4 of `existing-project`.
- One button at most on a card, and only when the coordinator recommends something that one short answer can start. No buttons for the other options.
- What a person types always goes before the button: with text in the field the button doesn't send.
- Out of scope: whether a Merge goes on by itself after a repaired conflict. That is for the person to decide.

## Capabilities

### Modified Capabilities

- `coordinator`: place of a reply after messages came in during the turn; a short answer that accepts a question's recommendation
- `board/work-status`: Ready Tasks count as in progress, and name only their own features
- `web/conversation`: the button, the height of a question card
- `web/shell`: which of two projects with the same name is open

## Success Conditions

1. A test: the coordinator has begun a message, takes in a message of the person with a tool result and goes on writing under the same message ID: the conversation has its first part, the person's message and then the rest as a message of its own, also after a restart. Without a message in between nothing is split.
2. Tests: with three Ready Tasks the features they name are in Working and not in Planned; a Ready Task's entry names only its own features; a Task that names none lists what it touches; merged and verified counts don't change.
3. Tests: `ask_question` takes an optional short answer; it is stored with the card, redacted like its text, and answering with it is the same as typing it. Cards without one load as before.
4. Tests: a message that arrives during the turn after a Merge ends that turn after its current tool call; its closing words don't appear below the message; tests left unbound come with a later update; a card posted in that turn still appears; a review runs to its end.
5. Web tests in both languages for group 2; at 1440×900 a plan of sixteen lines is readable without scrolling inside the card, and the reply field of one of sixty lines stays in view.
6. A test: a message that arrives behind a tool result of nine kilobytes comes with a later, smaller result or in a turn of its own, and the words that hand it over ask for an answer to it. In trial u (`openspec/changes/runs-the-tests/trial/report-u.md`) Antigravity had put such a result into a file, and the coordinator never saw the person's sentence.
