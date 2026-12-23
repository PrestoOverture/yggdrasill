# Claude — round 2

**Agree (adopt from the others):**
- **Gemini's zero-run foundation first**: per-case JUnit results kept from the confined check (`integration.ts` uses `countJUnitCases` today), an existing-tests-modified flag split from tests-added, a conflict-marker check, the `caught_by` outcome log, and an immediate wake on a failed / cancelled / discarded prerequisite. It costs no suite runs and every later step needs per-case results.
- **Codex's strictness**: only an assertion failure (`<failure>`, not `<error>`, not skipped, not missing) of the same case counts as falsification, and every expanded case of a template binding must agree. Host passes never promote. A moved target invalidates pre-Land proof.
- **Storage — revise:** SQLite for all evidence and verification records, not `state.json`. Both other seats chose it; the Task evidence is already there, and `state.json` stays for manual runs and seen state.
- **Decay:** we three agree: only relevant changes (feature paths, bound test file, bodyHash, binding drift) or a later failure end solid green; unrelated and `ygg board:` commits do not; a plain re-run after a relevant change gives dashed.
- **Hidden packages (all three):** coordinator authors through MCP; storage under the server data dir with a new worker Seatbelt `file-read*` deny; run inside the existing confined check; Docker optional behind a runner interface; leak guards; revise re-gates without a worker turn; private sample mapping in SQLite (Gemini's `sampleRef`).
- `passed_verified` is already reserved in `board-scene.ts:18` and drawn by the web (`board-tree.ts:93`): the renderer change is small.

**Object (to Gemini's order "acceptance primary, revert a fallback that may not earn solid green"):**
- The PRD's rule is "no solid green without falsification", and the sample's claim is "this test detects this behaviour". A revert failure of the same case is exactly that claim. It does not prove the spec is right (Gemini's Exp A point is correct), but no sample status claims correctness; that is what a Task gate is for.
- Revert works today for every repo with JUnit and every agent, with no per-Task authoring cost. Hidden packages need the coordinator to write tests for each Task and a demonstrated isolation; Codex rightly wants that proven before activation.
- So: ship revert-falsification as the first route to solid green, with provenance (`source: "revert" | "acceptance"`) shown in L2; then pilot hidden packages as an opt-in Land gate whose linked `new` tests also earn solid green.

**Proposed order:** M9.1 foundation (Gemini's list) → M9.2 revert falsification, `passed_verified`, provenance, on-demand Verify (Codex and Gemini both proposed it; +1 run per Task when production and tests changed, +2 retrospective) → M9.3 hidden-package pilot after an isolation probe. Probe deferred.

**For the person (if the seats still split):** whether revert evidence earns solid green; the automatic +1 run per Task vs on demand; whether a failed hidden gate can be overridden.
