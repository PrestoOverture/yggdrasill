# Codex — round 1

## 1. Direction

Keep deterministic gates for safe execution, repository integrity, and configured regression checks. Give the coordinator responsibility for checking the diff against the brief, choosing evidence, and routing corrections. Workers implement and repair. The person sets intent, resolves genuine tradeoffs, and chooses what lands. The drift would be making every uncertainty about intent into another mandatory test run. (PRD, Principles)

| Mechanism | Decision |
|---|---|
| Confined integration | **Keep as a gate.** Run the pinned check inside the existing boundary. Keep candidate-specific confirmation for partial or unavailable checks. (architecture.md:341) |
| Conflict markers | **Keep as a gate.** The scan catches newly introduced markers before spending a suite run. Keep it narrow and report the paths for repair. (architecture.md:521) |
| Existing tests modified | **Signal only.** A changed assertion deserves scrutiny and may be the correct consequence of a changed requirement. (architecture.md:537) |
| Revert falsification / solid green | **Signal only for Land.** Keep assertion-based proof and provenance for the sample badge. Retain the decided default of one extra confined run per eligible candidate. (architecture.md:528) |
| Verify | **Signal only.** Keep it on demand for hand commits and other ungated work. Today it costs two confined runs per request. (architecture.md:535) |
| Dependency blocker | **Keep as a dispatch gate.** Dependents start from a landed prerequisite. The coordinator decides whether to repair, replace, or remove that dependency. (architecture.md:521) |
| Watchdog | **Signal only.** Silence warrants investigation. The timer already runs without agent polling. (apps/server/src/m8/tasks.ts:902) |
| Land refusals | **Keep as a gate.** Git must advance the exact tested candidate on a clean checkout. A moved target gets a fresh attempt. (apps/server/src/m8/tasks.ts:620) |

## 2. M9.3 hidden acceptance packages

Defer packages until the review pilot shows a recurring defect that a private assertion could catch. Then trial one opt-in black-box package. Probe first with a trusted harness outside the candidate process. Require package secrecy, verdict integrity, and private diagnostics. A failed hidden check can be overridden at Land. Record the reason against the exact candidate SHA and package version, and carry the failure into History. The Git and confined integration gates still apply. (architecture.md:496)

Deferred cost is zero. A selected Task adds two targeted base runs per package version and one targeted run per candidate, zero extra full suites, and up to one authoring turn per version. Isolation, versioning and diagnostic routing are the main implementation costs.

## 3. Organisational correction

Add a brief-to-diff check to the existing coordinator Ready turn. Compare scope, intended behaviour and test changes. For ambiguous contracts or changed assertions, ask a read-only reviewer for file-backed findings on the exact candidate. Use a second provider selectively and reserve roundtables for unresolved design decisions. Route substantive findings to the worker for one rework round, then return unresolved tradeoffs to the person. (architecture.md:332)

Show the finding, fix and remaining decision on the existing Task card. Budget roughly 2k extra input tokens in the existing coordinator turn. Selected Tasks add one reviewer turn capped at 8k input and 600 output tokens and 90 seconds. Rework adds up to one worker turn, one recheck turn and the normal candidate runs on the replacement SHA. Review itself adds zero suite runs.

## 4. Before dogfooding on other projects

1. Cut coordinator approval noise for routine reads with scoped read tools. Keep critical permissions actionable in the existing card.
2. Finish 15.10/15.11. Verify running and collision states, the L2 action, and the branch verified count. The current web code already handles progress and conflict responses.
3. Put evidence on failed cards, clarify host-check errors, and make the worker probe independent of model cooperation. Warm setup caches if pilot timings justify it. Add the Board's upcoming-change summary before expanding approval surfaces. (roadmap.md:142, progress.md:549, apps/web/src/state/board-scene.ts:2126)

## 5. Pilot

On a disposable clone, run `bun test`, `bun run typecheck`, and `bun run build`. Replay clean Tasks and seeded cases covering scope drift, weakened assertions, blocked dependencies, and moved targets with fake ACP and scripted Land clicks. Require clean Tasks to reach Land without extra runs or prompts, seeded findings to reach the worker with evidence, and stale reviews to lose applicability. Measure turns, suite runs, latency and interruptions. Scripted agents verify routing. Reviewer judgment needs a separate evaluation.

## Recommendation

1. Close the daily-use gaps.
2. Pilot coordinator-led correction and selective review.
3. Revisit hidden packages after examining misses.

## Open for the person

Which changes warrant independent review by default once pilot costs and misses are known?
