# Codex — round 2

- **Agree with Claude on solid green.** A bound case earns `passed_verified` when it passes on the confined candidate and the same case fails at an assertion on the exact tested target with only the candidate's test changes applied. Pin the runner, require every expanded case to agree, and withhold credit for ambiguous overlays, missing cases, skips, crashes, or timeouts. Start with one qualified runner. (`docs/prd.md:37`)
- **Revise Gemini's acceptance claim.** Independent acceptance checks the behavior its assertions cover. Experiment D still missed real defects. A frozen, privately mapped `new` case can earn solid green when it fails on the applicable base, passes on the candidate, and the current public binding also passes. Show provenance in L2. Unmapped cases and `keep` cases contribute to the Task gate. (c2c `docs/progress.md:46`)
- **Agree with Gemini's foundation and Claude's revised order and storage.** Preserve current suite counts while capturing case identities and failure kinds. `parseJUnit` drops unidentified cases and collapses `<failure>` and `<error>`, so a parser swap would weaken the gate. Qualify assertion classification for the supported runner. Add the test-edit flag, conflict-marker check, `caught_by` log, and immediate coordinator wake with the terminal prerequisite's cause. Keep the landed-base rule and existing check timeout and cancellation. (`apps/server/src/board/junit.ts:94`, `apps/server/src/m8/tasks.ts:580`)
- **Revise my round-one timing.** Default to on-demand Verify. Reuse an eligible confined pass for one extra run. Retrospective verification without one takes two runs against an explicit clean base/candidate pair. An unchanged test can qualify, so `testsChanged` alone is a poor trigger. Store evidence in SQLite and promote it at exact-SHA Land with zero reruns on an unchanged target. Rebuild proof when the target moves. Keep current stale rules, including dirty paths and binding drift. A fresh pass after relevant changes returns to dashed until reverified. (`apps/server/src/board/view.ts:140`)
- **Object to reusing ordinary confinement as the hidden runner.** Worker read-deny protects storage. The pilot must also demonstrate that candidate code cannot read the staged package or forge verdicts, and that private diagnostics stay out of worker-visible channels. Keep coordinator authoring, immutable versions, and revision without a worker turn. Choose the runner after testing those boundaries. (`apps/server/src/m8/confinement.ts:61`)

## Final position

1. **M9.1** Zero-extra-run foundation.
2. **M9.2** On-demand revert falsification, solid green, and visible provenance.
3. **M9.3** Opt-in hidden-package Land gate after isolation is demonstrated. Defer per-hunk probes.

## Still open for the person

Choose the pilot repository and run budget, decide whether projects can opt into automatic revert checks, and decide whether a failed hidden gate can be overridden.
