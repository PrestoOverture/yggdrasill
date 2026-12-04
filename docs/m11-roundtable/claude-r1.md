# Claude — round 1 (written before reading the other seats)

## 1. Authoring flow
- Freeze happens before the Task exists. Coordinator-only MCP tools, alongside `create_task` in `apps/server/src/mcp/task-tools.ts`:
  - `acceptance_freeze({ files: {path: content}, image, setupCommands?, network?, baseSha?, features: {test → featureId} })` returns `{packageId, state: "checking"}`. Files travel inline through MCP: the server writes them straight into the Docker volume. There is no staging dir on the host, so no file-write approval card and nothing for a worker to find. Size and count are capped.
  - `acceptance_status`.
  - `acceptance_revise({packageId, files, reason})`.
- `create_task` takes an optional `acceptancePackageId`, which must be `frozen`. The Task does not wait in a new state. The coordinator gets a wake when the base check ends (frozen / rejected / infra_error, with the per-test problems), the same way as today's dependency and review wakes.
- Rejected → the coordinator fixes the package and freezes again with a new id. No person involved.
- Leak guard: `create_task` and `message_task` refuse briefs or messages that contain the package id or any test name, as c2c does with contracts. The worker never receives the id; it is server-side Task metadata.

## 2. Runner and isolation
- Docker through a `ContainerEngine` interface. Tests use a fake engine; the live test is opt-in.
- The image and setup commands come from the package, defaulting to a project setting (for this repo, a Bun image + `bun install --frozen-lockfile`). This is separate from the confined Seatbelt check. The check answers "is the old still fine" on the host; the container answers "is the new right". Cache: read-only dependency mounts only, as in c2c.
- **Isolation is stronger here than in c2c**, because workers already run under Seatbelt. The probe must show that a worker cannot:
  - reach the Docker socket (`~/.docker/run/docker.sock`, `/var/run/docker.sock`): deny `network-outbound` to the unix socket and `file-read*` on it;
  - read Yggdrasill's data dir or the package metadata.
  The leak scan of worker events stays as a second signal (`packageExposed`).
- Candidate code in the container can read `/acceptance` and write `/out`, as in c2c. Our threat is drift, not an adversary that writes package-reading code without having seen the package. Accept this and record it as a known limit. Splitting the harness and the service into two containers does not work for unit-level packages.

## 3. Task lifecycle
- Order: worker done → confined checks (old still fine) → **acceptance patch run** → `reviewing`. The reviewer is the author, so it sees per-test results, including `detail`, and decides:
  - code wrong → `request_rework` with findings in contract terms, never quoting the package;
  - package wrong → `acceptance_revise`. That re-gates the current candidate without a worker turn and posts a new review wake.
- The revert control keeps running after approval until the switch (task 17.4). After that it is off by default and Verify stays on demand. It is reference only either way.
- Land: exact-SHA Land with an unchanged target needs no rerun, because the candidate tree is the merged tree. A moved target rebuilds the candidate (`task_rebuilding`) → checks → acceptance on the new tree, plus a base run on the new target that reports `overlap` / `base_regressions` as advisory.
- Failure with no progress: the existing M10 no-progress rule puts the Task in Ready with the concern "acceptance failing: n tests". Land then needs `confirmAcceptanceFailed` (409 otherwise), which is logged as `override: "acceptance_failed"`, `caughtBy: "acceptance"`.
- Protocol, all additive and optional:
  - `WorkItem.acceptance {packageId, version, state, base, patch, merged?, overlap?, exposed}`;
  - `create_task.acceptancePackageId`;
  - Land `confirmAcceptanceFailed`;
  - verification `source: "acceptance"`;
  - a new attention item code;
  - outcome values.
  No new Task state.

## 4. Board
- The person thinks in features: "remove the code, does the feature disappear". So the package maps its `new` tests to **features** at freeze. The mapping is private, in SQLite.
- After Land, a feature with a passing package shows its proof. The bound samples of that feature go solid green with `source: "acceptance"`, and L2 shows "Acceptance: k tests, red on base @sha, green @landed sha". This still requires each sample's own public binding to pass.
- Test names may be shown after Land: the package's job for that Task is done. Contents stay in the volume.
- Decay: the existing stale rules (feature paths, binding, bodyHash, later red).
- Verify on an acceptance-bound sample reruns the package on HEAD. Green restores solid green only when no commit since the proof touched the feature's non-test paths outside an acceptance-gated Land. Otherwise it stays dashed with the reason "changed since proof; needs a new package".
- After the switch, existing `source: "revert"` greens are shown as dashed "revert reference", not solid. Solid green then means one thing only.

## 5. Forced-Land signal
- One attention item per feature, `acceptance_overridden`: "Landed with failing acceptance: <feature> — n tests failing (Task #k)". It sits in the Board's "Needs your attention" rail and marks the feature with the warning outline at L0. A single conversation card is posted at Land.
- Not a queue: nothing waits on it, and there is no approve button. It clears when a later landed Task's package passes for that feature, or when the person opens it and chooses "Mark as looked at", which is recorded.
- The Ready card before Land states the failure in plain words. The Land confirmation says "will not be verified".

## 6. Cost and order
- Per Task with a package:
  - 2 container runs at freeze;
  - 1 per candidate (each rework and revision adds 1);
  - 1 per moved target (+1 base run when the target moved);
  - 1 coordinator authoring turn and the base-check wake.
  Tasks without a package cost nothing extra.
- Order:
  1. 17.1 Codex: protocol (additive) and the package store and runner (volume, digest, base check, watchdog, fake engine), with the freeze/status/revise tools.
  2. 17.2 Codex: isolation probe and Seatbelt socket deny, plus the leak scan. This gates activation.
  3. 17.3 Codex: lifecycle (patch run before review, revision re-gate, Land override, moved target, outcomes).
  4. 17.4 Codex: Board (`source: "acceptance"`, mapping, decay, attention item, revert → reference).
  5. 17.5 Gemini: web (Ready acceptance block, Land confirmation, L2 provenance, attention item and feature outline). This runs in parallel with 17.4 once 17.3's protocol is merged.
- **Real Test M11**, on a clone with a fresh data dir and live Docker:
  1. a package whose `new` test passes on base is rejected and the coordinator re-freezes it by itself;
  2. a good package → worker → green → review → Land → the feature turns solid green with `source: "acceptance"`;
  3. a deliberately wrong package → the coordinator revises it → re-gate without a worker turn;
  4. a stubborn defect → forced Land → no solid green, and the attention item is visible;
  5. the probe shows no worker access to the socket or the volume, and `packageExposed` is false;
  6. a later commit to the feature's paths turns it dashed.

## Recommendation
1. Freeze before `create_task`, with files inline over MCP and no host staging.
2. Docker volume and runner as in c2c, plus a Seatbelt deny on the Docker socket for workers.
3. Acceptance runs before review; the author decides rework or revise.
4. Map to features; solid green only from acceptance after the switch.
5. Forced Land: one clearable attention item per feature, never a queue.

## Open for the person
- Whether "Mark as looked at" may clear the forced-Land signal, or only a later passing package.
- Whether to keep running the automatic revert control after the switch.
