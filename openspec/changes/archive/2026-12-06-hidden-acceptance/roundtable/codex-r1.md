# Codex — round 1

## 1. Authoring flow

Freeze before dispatch. The selected coordinator calls `freeze_acceptance` with package files streamed into a Docker volume, then uses `get_acceptance_status` or receives a completion wake. `create_task` accepts an optional coordinator-only package reference and atomically checks that the version is frozen, belongs to the project, and matches the dispatch base. For dependencies, freeze after they land. A rejected freeze returns private findings to the author, who can fix and retry or explicitly create an unpackaged Task.

Keep package IDs, names, and diagnostics out of worker prompts, events, and shared Board data. Validate briefs and every worker-bound message, including rework findings. Describe failures to workers in contract terms. (`apps/server/src/mcp/task-tools.ts:36`; c2c `docs/acceptance-design.md:60`)

## 2. Runner and isolation

The author pins the image digest and setup commands at freeze under local project policy. Keep Seatbelt checks and setup as they run today. Acceptance uses one disposable container per run through `ContainerEngine`, with networking off during tests and optional read-only download caches from trusted locations. Each run starts with fresh build and scratch state.

With c2c's shared execution privileges, candidate code can read the read-only package and forge a report in writable `/out`. Pilot black-box tests with a trusted harness and a separately confined candidate process inside the container. Probe both boundaries before activation. Worker sessions must lack access to the Docker endpoint and private package data. Candidate processes must lack access to the harness, package, and report, with only the intended test interface available. Scan live worker events and withhold proof on suspected exposure. (`docs/architecture.md:347`; c2c `docs/acceptance-design.md:40`)

## 3. Task lifecycle

Run acceptance after eligible confined checks and before `reviewing`. The author sees private results in the ordinary review wake and can rework the code or call `revise_acceptance`. A revision becomes active after two fresh base runs and rechecks the same candidate without a worker turn. Liveness and no-progress handling release unresolved candidates to Ready with a concern.

At Land, rerun acceptance on a fresh snapshot of the exact merged tree before advancing Git. Bind evidence and force confirmation to candidate SHA, attempt, and package version. Recheck those identities and the target after the run. A moved target follows the existing rebuild path with fresh approval and a new-base run. A `new` case already passing there reports `overlap` and earns no proof.

Keep existing Task states. Add optional acceptance summaries, a Land confirmation, a separate logged acceptance override, a Board concern, and the `acceptance` provenance value. These are additive. (`docs/architecture.md:593`; `apps/server/src/m8/tasks.ts:796`)

## 4. Board

Bind frozen `new` cases privately to feature and sample IDs in SQLite. Credit each bound case only after two assertion failures at freeze and passes on both patch and merged tree. If the sample also has a public test binding, require a fresh pass there. L2 shows **Hidden acceptance** and the landed SHA.

Reuse decay for changed feature paths, test bodies or bindings, dirty relevant paths, and later applicable failures. Verify can rerun the frozen harness on HEAD for diagnosis. Only qualifying Land grants proof. Keep M9.2 during the pilot, then render existing revert greens as dashed where the pass remains fresh, with revert provenance retained in L2. (`docs/architecture.md:540`; `apps/server/src/board/verification.ts:285`)

## 5. Forced Land signal

Show one amber line on Ready and carry it into the landed conversation card: **"Landed with an acceptance concern. Review affected features."** Link the Task from the affected features and group them into one attention-rail entry. For unmapped changes, keep the Task link in the conversation. Seeing it clears unread emphasis. A verified repair or revert clears the active concern, while history keeps the override. Force Land grants no solid green and creates no approval queue. (`packages/protocol/src/board-scene.ts:754`)

## 6. Cost and order

A clean packaged Task uses one existing confined suite run and four acceptance containers: two freeze, one patch, one Land. The eligible legacy control adds one suite run during transition. A moved target adds a base run plus rebuild checks. Revision adds two base runs and a patch rerun. Rework adds a worker turn, confined check, and acceptance rerun. Authorship adds coordinator work within the existing two roles.

On a disposable clone, use fake ACP and scripted Land to exercise a new Board API behavior: reject a weak freeze, catch seeded drift, re-gate a revision without a worker turn, and prove solid green and decay. Also test moved-base overlap, restart, and forced Land with a persistent concern and no green. Run the isolation probe separately with opt-in Docker. (c2c `docs/roadmap.md:117`)

## Recommendation

1. Codex defines the additive protocol, then builds the isolated runner and proves the boundary.
2. Codex implements freeze, review, Land, and Board evidence. Gemini implements the Ready, L2, and attention views.
3. Pass the clone pilot before switching solid-green provenance. Keep per-hunk probes advisory and deferred.

## Open for the person

Is a black-box pilot sufficient for the first release, or should activation wait for an isolated way to test in-process behavior?
