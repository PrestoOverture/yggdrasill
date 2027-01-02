# Heard at once

## Goal

What the person writes while the coordinator works reaches it right away, is asked about once, and turns into running Tasks sooner. In trial p (`archive/2027-01-02-keep-up-with-the-person/trial/report-p.md`) the first six minutes cost the tester's trust: a second message sent ten seconds after the first got a turn of its own, whose question card replaced the one just answered; each card was followed by "Waiting for your confirmation."; and "go on" took 2 min 12 s until a Task ran, of which the coordinator spent about a minute writing designs of up to 3,000 characters for workers who read the code themselves. The person saw only a clock. Both cards also asked somebody with a small website whether to start Docker.

## Constraints

- Codex's seat: group 1 (`apps/server`, `packages/protocol`, additive). Gemini: group 2 (`apps/web`). Both can run at the same time.
- A message handed over during a turn belongs to that turn: Stop, an error and a restart treat it like the turn's other messages. It is never delivered twice and never lost.
- Only turns that the person's messages started take in further ones. Reviews and Task updates stay as they are.
- What a file, a command or a worker writes must not be able to pass for a message from the person.
- Guidance stays guidance: no new gates, no length limit that refuses a Task.
- The rule what counts as verified stays as it is, and a person who asks for hidden acceptance still gets it offered as today.
- Out of scope: keeping the agent's session after Stop.

## Capabilities

### Modified Capabilities

- `coordinator`: messages during a turn, one question, first words, short briefs, hidden acceptance only where it can run
- `board/work-status`: what counts as planned
- `web/conversation`: text of a queued message, an answered question in short
- `web/board`: no list of other features on a Task's entry
- `web/shell`: projects with the same name

## Success Conditions

1. Tests: a message that arrives while a turn of the person runs comes with the result of the coordinator's next server tool, once and in order; it then counts as delivered, and Stop marks it as stopped, an error and a restart make it wait again with the others. A turn without a further tool call leaves it for the next turn, as today. A review or update turn doesn't take it in.
2. Tests: `ask_question` while a message or an answer of the person waits posts no card and returns what they wrote instead. Afterwards the coordinator can ask.
3. A test shows that text in a file, a command's output or a worker's report can't look like such a message: the briefing names a mark that only the server knows, and output containing the mark is not taken for one.
4. Tests: a short closing text after a question card leaves no message; a text that says more does.
5. Tests of the guidance: one short sentence first when the turn takes longer than a quick answer; briefs that hold the result, the person's limits and how it is checked, and leave the design to the worker; no offer of hidden acceptance where it can't run unless the person asks for it.
6. Tests: a feature that only running Tasks work on is in Working and not in Planned; partial scope and a further waiting Task keep it in Planned.
7. Web tests in both languages for group 2.
8. Live with the account "Work", the same opening as in trial p: one card at most for the two wishes, something readable within 15 seconds, and the first Task running within 60 seconds after the go-ahead.
