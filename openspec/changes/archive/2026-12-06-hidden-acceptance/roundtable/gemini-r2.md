# Gemini — round 2

### Differences

1. **Freeze file transport (inline MCP vs streamed): agree with Claude; revise mine.** Keep inline files over coordinator-only MCP, because read-only coordinators cannot stage host files without failing or triggering approval cards. Stream them directly into the Docker volume (e.g. `tar` over stdin) instead of staging a host temp dir, so no plaintext lands on the host disk.
2. **Candidate-forgery threat and harness/candidate separation: object to Codex; agree with Claude (revise mine).** Requiring black-box process separation before activation would block in-process unit packages (`apps/web/src/state`, server modules). Workers never see the package, the network is off during tests, and the M10 diff review catches code that probes `/acceptance` or forges `/out`. Document in-process forgery as a known limit now; defer UID/process separation to optional black-box hardening.
3. **Land re-run when the target is unchanged: agree with Claude (hold mine); object to Codex.** `integration.ts:126-157` already merges `targetSha` + `tipSha` into `candidateSha`, and `tasks.ts:850` rebuilds on a moved target. With an unchanged target, `candidateSha` *is* the merged tree (identical tree SHA). Re-running at Land adds latency to the click with no new signal.
4. **Public `board.json` binding requirement: agree with Codex; revise mine.** Require a fresh pass on a sample's public `board.json` test *when one exists*: never show solid green over a red or unrun public test. Acceptance-only samples may earn `passed_verified` from their mapped `new` test.
5. **Network off during the test phase: agree with Codex (hold mine); object to leaving the network on in `run.sh`.** Disconnecting container networking between `setupCommands` and `run.sh` (or `--network none` with `:ro` caches) closes exfiltration cheaply.
6. **Clearing the forced-Land signal: agree with Codex (aligns with mine); revise Claude.** **Mark seen** clears the unread emphasis in `rail.attention`, which prevents a queue. The calm feature warning clears only on a later passing package or a revert, and the override history is kept.
7. **Whether Verify restores acceptance proof: agree with Codex; revise mine and object to Claude.** Because `feature.paths` can miss shared helpers, restoring solid green on a later HEAD weakens the Land-bound guarantee. Keep Verify diagnostic-only; only a qualifying Land grants `passed_verified`.
8. **Revert run during the transition: agree with Claude and Codex; revise mine.** Keep the revert run active until acceptance passes the Real Test, so Tasks never lose solid green mid-transition. Switch revert to reference-only afterwards.
9. **Task split: revise to merge all three.**
   1. Land the additive protocol + `ContainerEngine` / isolation probe first. This proves the boundary early and unblocks `apps/web` in parallel.
   2. Then Codex's store and MCP tools → lifecycle → Board evidence (revert still active).
   3. Then the clone Real Test.
   4. Finally, flip revert to reference-only.

### My final position

1. Stream inline MCP files directly into the Docker volume before `create_task`. No host plaintext, no new `WorkItemState`.
2. Prove worker confinement (Seatbelt metadata + Docker-socket deny) and the test-phase network-off up front. Accept in-process candidate forgery as a known limit, mitigated by the M10 diff review.
3. Run acceptance once on the merged `candidateSha` before `reviewing`. Re-run only on rework, revision or a moved target. Keep Verify diagnostic-only.
4. Grant `source: "acceptance"` on a qualifying Land, requiring any bound public test to pass. Clear forced-Land attention via **Mark seen**, and feature warnings via a later passing package or a revert.
5. Ship protocol + isolation probe first so web and server can work in parallel. Keep revert active through the Real Test, then flip it to reference-only.

### Still open for the person

1. **In-process unit packages vs black-box separation:** accept in-process candidate forgery as a known limit for M11 (recommended), or limit activation to separated black-box processes?
2. **Acceptance-only samples:** let a mapped acceptance `new` test grant solid green when no public `board.json` test exists (recommended), or require every solid-green sample to also have a passing public binding?
3. **Forced-Land clearing:** should **Mark seen** clear only the attention rail (recommended), or also the feature warning?
4. **Post-switch revert control:** turn off automatic revert runs after the switch (recommended; on-demand, reference only), or keep running them automatically?
