# Ideas

Not decided and not scheduled. When one is picked, it becomes a change and leaves this page. Decided work is in `openspec list`.

## Waiting for the person's choice

- **The coordinator can probably reach Docker** and write the shared worker adapter cache. Suspected from the code, not tested.

## Found in use, not planned yet

- **A commit made outside the app** turns the Board's badge amber only after the Board is loaded again.
- **Coordinator leftovers:** after Stop, nothing marks the message that won't be answered; a model once set on a profile can't be cleared ("Invalid model ID"); the header pill sometimes shows the raw model ID, and its tooltip can keep an old error; a failed turn shows a raw reason, also as a coordinator reply; the keyboard focus is lost after Stop, after saving a new model in the settings, and after a double click on a notice button; the briefing lists each waiting message twice.
- **Small Board leftovers:** "More ▸ Unmapped" dims every feature, and a branch with no verified sample doesn't mention its unverified ones. More are at the end of `openspec/changes/archive/2026-12-25-board-truth-ui/acceptance/report-2.md`.

Other smaller findings from 2026-12-23 are under Findings in `openspec/changes/archive/2026-12-23-migrate-docs-to-specs/coverage/`.

## Using it

- **Use Board mode on real work.** Then decide whether the coordinator should propose Tasks before dispatch, and whether an outdated question needs a Dismiss button.
- **A second project for daily use**, chosen with the person: a read-later app, an expense tracker, or a podcast library.
- **Try the other agents live**, once the person has signed in: Qwen, Kimi, MiniMax, OpenCode, MiMo, DeepSeek. Gemini CLI is never tested on the personal account.

## Proving it

- **Does it save attention?** Do the same work once through chat (with the best one-page explainer) and once through Yggdrasill. Measure the time to understand and the time to instruct, and count clarifications and rework. This is the core claim, and nothing has tested it yet.
- **Does it lower maintenance cost** over many changes to one project?

## Product

- More presets: pipeline, best-of-N.
- The roundtable preset has no screen since the project conversation replaced the old view.
- A desktop app, or the Board as an MCP App inside other clients.
- Token use per Task and per project.
- What the Board shows for software with no interface.
- Hidden acceptance on a remote Docker host over SSH, if local disk gets tight.
