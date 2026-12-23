# Ideas

Not decided and not scheduled. When one is picked, it becomes a change and leaves this page. Decided work is in `openspec list`.

## Waiting for the person's choice

Found while writing the specs on 2026-12-23, by reading the code. Nothing was reproduced or fixed. The full lists are under Findings in `openspec/changes/archive/2026-12-23-migrate-docs-to-specs/coverage/`.

1. **Checks run unreviewed code with too much access** (Claude suggests fixing this first, as one Codex change).
   - The code can reach Docker, and so possibly the hidden acceptance tests, against the M9 decision.
   - It can read `~/.ssh`, `~/.aws` and the other paths hidden from workers.
   - The workers' own Docker block covers only fixed sockets, not Colima, OrbStack or TCP.
   - Suspected: a candidate's `.pnpmfile.cjs` can run during dependency setup, with network access.
2. **What counts as Merged.** The code accepts any passing bound test. The Board truth decision asks for the test of the agreed behaviour. Claude suggests following the decision.
3. **Provider consent.** Saving the same edited coordinator profile again skips the provider-change confirmation.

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
