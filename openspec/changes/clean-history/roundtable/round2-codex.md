# Round 2 — Codex

## Claude

**Agree** on one single-parent commit per Task, private worker history, configured Git identity with a visible fallback, and preserving existing checked candidates. Show legacy candidates’ actual history and Board effects before Merge. Rebuilding adopts the new format.

**Object** to writing the message at approval. `buildCandidate` precedes checks and review, and review can be unavailable or bypassed. `makeAcceptanceLand` explicitly requires the candidate SHA, target, package version and integration ID to match. Switching to tree equivalence would weaken an existing guarantee.

**Object** to treating a tracked Board as consent. Every project affected by the trial’s unwanted publication already meets that condition. An upgrade would perpetuate the problem.

## Gemini

**Revise** the message proposal. Let the worker supply a structured subject and optional body during its existing turn, reflecting cumulative changes and amendments. Coordinator guidance is welcome, but a separate seed is unnecessary. Follow repository instructions and recent representative subjects, falling back to concise imperative English. If the worker supplies no usable message, derive a short subject from changed paths. `create_task` explicitly requests titles in the person’s language, making them a poor fallback. Keep regeneration diagnostics local.

**Agree** on editing before Merge. An unchanged candidate costs one ordinary Merge click. Editing costs **Update message & recheck**, then **Merge**, plus any required confirmations. Clear host evidence and remembered clicks. Preserve the edit across target-only rebuilds. `enterReview` already carries approval when the worker tip is unchanged, integration is conflict-free, checks fully pass and no hidden acceptance package is attached. Keep those conditions.

**Object** to the default-on publication toggle. Leave the target’s Board bytes or absence unchanged. Pin `boardRefSha` independently for checks, frozen bindings and promotion. Update `startReady`, `prepareBoardEvidence` and verification freshness accordingly. Keep a quiet local-status indicator and explicit **Commit to branch** action. Explain that losing the clone loses unpublished edits.

A committed deletion must stay deleted. `boardPosition` can report divergence when a local ref survives deletion. Preserve both histories and offer **Keep Board edits** or **Use branch version**. Keeping edits leaves them local until explicit publication.

**Revise** recovery. Keep identifiers in an immutable private integration record keyed by candidate SHA, binding Task, attempt, target, tree, worker tip and Board pin. Reserve unique SHAs atomically. Mutable notes and matching branch tips alone cannot prove integration. Retain checkout journals, Task-specific reflogs, legacy trailer readers and ancestry checks for old candidates. Missing cleanup proof preserves the checkout. Leave historical commit counting unchanged.

## Final position and dissent

I accept single-parent commits, worker-authored editable messages, exact-SHA checks, configured identity, private recovery evidence and explicit-only Board publication without settings. My dissent is automatic publication inferred from tracking, including behind a default-on toggle, and carrying checks across changed commit SHAs.
