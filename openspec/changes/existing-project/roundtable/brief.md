# Roundtable brief: an existing project on the Board

A tester played a maintainer who takes over a Python library (`tabulate`, 549 tests, 31 of them skipped because optional packages are missing) and wants to trust changes without reading code. Report: `../trial/report-q.md`, screenshots in `../trial/shots/`. Most of it went well: four Tasks merged, all real. What failed is how the Board starts and what its states say. This roundtable decides four questions. Nothing is decided yet.

Read: the report, `openspec/specs/board/editing`, `board/evidence`, `tasks/checks`, `tasks/merge` (Check confirmations), `web/board`, and the code you need: `apps/server/src/http/board.ts` (`draftBoard`), `apps/server/src/board/draft-prompt.ts`, `apps/server/src/mcp/board-tools.ts`, `packages/protocol/src/board.ts`, `board-scene.ts`, `api.ts`, `apps/server/src/m8/land.ts`, `m8/alignment.ts`.

## Facts about the person that bound the answer

- Trust the agent, minimal UI, no approval queues. Checks are signals for agents; hard gates only for safety, always overridable. What matters is aligning before work starts and understanding quickly what came out.
- Define what a state promises before deriving rules for it.
- Solid green ("verified") comes only from hidden acceptance tests that fail before and pass after the change. This is settled and not up for debate.
- Names and states are plain words. The person reads Chinese.

## Questions

### Q1. One way to start a Board
"Draft board" runs in a session of its own (`POST /board/draft`), outside the conversation. Its agent uses its own shell, so it can ask for an approval, and the web shows that only as read-only history: no approve, no refuse, no stop, and the button stays grey for good. Beside it, "Ask the coordinator to bind" sends an ordinary message to the coordinator, which has the `inspect` tool and needs no approval. Keep the separate session and give it approve, refuse and stop; or send drafting through the conversation and remove the session and its route (a non-additive change of `packages/protocol/src/api.ts`); or something else? Should adding an existing project lead to a drafted Board without a click, with an offer, or not at all? The last part is for the person to decide; give your view.

### Q2. Binding many tests
The coordinator needed 9 minutes for 549 tests: about 3 minutes to work out how pytest's expanded case names match the binding rule, then five `apply_board_changes` calls of 65-97 seconds each, spent on typing one sample and one binding per test. The result was useful (samples in plain words, 0 unbound) but slow and silent, and every later test needs the same. A sample holds exactly one test (or one parameterised template). Options include: bindings that cover a file, a class or a name prefix; a tool operation by which the server creates samples from a group of tests; fewer samples that don't try to cover every test; or doing it in the background in parts with visible progress. What should a Board hold for a library with hundreds of tests, what does the person read there, and how does the agent write it quickly? Say what changes in `board.json` and whether old Boards and old versions stay readable.

### Q3. What "not tested" and "passed" promise
A feature takes its worst sample status, and a skipped test makes its sample "untested". So a feature with 98 passing and 3 skipped tests reads "not tested", and the summary "4 not tested" counted half the library. What should each state promise to somebody who doesn't read code, and what does a feature with passing and skipped tests show? "Passed, not verified" stood on every other feature, because without Docker nothing can be verified; `ideas.md` has an open point on that. Does the overview need to say it?

### Q4. Skipped tests and Merge
A check with any skipped test is "partial". Every Merge then needs a second confirmation ("please confirm the skipped tests", without a list), and a Task that builds on another waits for the Merge instead of starting when the lower one is Ready. Here the same 31 tests are skipped on the target branch too, whatever the Task does. When should a skipped test ask something of the person, when of an agent, and when of nobody? What does the server need to know to tell these cases apart, and what happens when it doesn't know?

## Not up for decision, will simply be fixed

Names of the skipped tests in the Checks tab; "Automatic falsification is off · 0 · 0 · 0" hidden when it is off; Python tests told apart so that adding a test isn't "existing tests modified"; the coordinator says that "Run tests" is on the Board.

## Answer format (round 1)

For each question: your recommendation, the main reason, what changes in the specs and in `packages/protocol` (additive or not), the biggest risk, and a rough size (S/M/L). At most 250 words per question. Read-only: don't edit any file.
