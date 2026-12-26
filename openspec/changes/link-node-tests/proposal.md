# Proposal

## Goal

Tests run by Node's own runner (`node --test --test-reporter=junit`) count on the Board and in Task checks like those of any other runner, with the command people and agents already write. Today they give "0 results" or "matches no sample", so a Node project never gets any evidence.

## Constraints

- **Owner:** Codex. In this session a Claude worker (Opus 5.6) covers the seat, as the person asked.
- **In scope:** `apps/server`, mainly `src/board/junit.ts` and `src/board/body-hash.ts`, and its tests.
- **Out of scope:** `apps/web`, `packages/protocol`, a custom Node reporter, new environment variables, changes to people's test commands.
- **Follow:** the specs `board/evidence`, `tasks/checks` and `tasks/review`, and `design.md`.
- Never guess: a result that could belong to two files stays without a file.
- Reports of the other runners give the same results as before, and stored test body hashes don't change.
- Reading a report stays fast: no source is read when every case names its file, and `node_modules` and ignored files are never searched.

## Success Conditions

1. Tests that fail on the current code show, with real `node --test` output (Node 24.6, no file names) and with a fixture in the format of Node 24.12 and later (`file` on each case): a test outside any `describe`, a test in nested `describe`s and a subtest (`t.test`) each get the right file and full name, and are counted.
2. The same full name in two test files stays unidentified, is still counted, and the report problem says why when nothing matches.
3. A Node `AssertionError` is an assertion failure. A `TypeError`, a file that fails to load, a timeout and a failed hook are errors, so the control comparison doesn't call them falsified.
4. A manual Board run and a confined Task check on a small Node project both color a bound sample, tested through the server.
5. Existing report tests for Bun, Vitest, Jest, pytest and gotestsum pass unchanged.
6. In a browser, on a Node project: Run tests shows the results, a linked sample turns green, and it turns red after the code breaks. Recorded in `acceptance/`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/evidence`: which file a result belongs to when the report doesn't say, and which Node failures are assertions
