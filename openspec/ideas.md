# Ideas

Not decided and not scheduled. When one is picked, it becomes a change and leaves this page. Decided work is in `openspec list`.

## Waiting for the person's choice

- **Confirming an edited coordinator profile.** When the coordinator's profile changes in place, for example to another endpoint, the next message is refused until the person selects the coordinator again.
  - **The gap:** saving only the worker pool also counts as that confirmation, without saying so.
  - **Not a bug:** selecting the same profile again needs no extra confirmation. That was decided in M11, because the question also appeared after ordinary restarts.
  - **Claude suggests:** a worker-pool save stops confirming the provider, and the refused message gets a "Confirm and send" button. Without the button, the web app has no direct way to confirm.
- **The coordinator can probably reach Docker** and write the shared worker adapter cache. Suspected from the code, not tested.

## Found in use, not planned yet

- **A coordinator that can't start fails silently.** With a model the agent doesn't accept, a message to it stays queued and the only sign is a red dot in the header. The reason is in the server's events. Seen live on 2026-12-25.
- **A kill during Merge may leave staged changes behind.** Merge records "checkout prepared" only after Git has updated the files, so a kill just before that leaves changes that nothing cleans up. Suspected from the code, not tested. Board publication now saves its record first, and Merge could do the same.
- **A commit made outside the app** turns the Board's badge amber only after the Board is loaded again.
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
