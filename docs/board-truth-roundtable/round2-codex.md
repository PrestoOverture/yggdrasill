# Round 2: Codex

## Q1. Agree
- Live edits go to `refs/yggdrasill/board/<branch>`. Integration includes the snapshot before the checks run, and Merge publishes that exact candidate. Publishing a Board-only change is an explicit action.
- The Board commit is pinned next to `targetSha` for the confined, host and control checks. Acceptance bindings are pinned at freeze. A later Board edit stays pending and does not invalidate a Ready candidate.
- Keep atomic ref updates, divergence detection, the checkout-overlap protections and the pending-publication badge.
- Other clones see only the last published snapshot. The README must say so.

## Q2. Revise (accept feature counts, with one qualification)
- **Merged N:** distinct active features touched by a landed candidate in HEAD history. A feature counts only when the Task declares it complete, or when a bound test passes on that candidate *for the agreed behaviour*.
  - An explicit "partial" status takes precedence.
  - Deferred features are excluded.
  - "N Tasks merged" is shown separately.
- **Objection to the qualification's absence:** an existing article-validation test can pass while a shared router gets a stub and the endpoint still returns 404. A passing test unrelated to the outstanding behaviour can't establish completion, so the feature stays Planned.
- **Verified N:** counted in features everywhere. A feature needs at least one sample, and every sample needs fresh, qualifying proof. When acceptance is unavailable, explain the zero.
- **Problems N:** unresolved failures, parked Tasks, acceptance concerns and broken runs, deduplicated. Unscoped problems are shown too. Stale stays separate.
- **Nothing needs you:** no pending approvals, questions or Ready Merges, always followed by the factual line. Agreed scope is saved before dispatch, so wiring Tasks that were never created stay visible.
- Colours: accepted as proposed, including red for failures uniquely attributable to a feature without samples.

## Q3. Agree
- The coordinator owns `testCommand` and the bindings.
- The server suggests runner recipes but never fills them in: a detected runner can bypass the repo's real test script, workspace selection or setup.
- JUnit goes through `$YGG_JUNIT_PATH`, set at alignment or before dispatch. If reporter support needs code, it goes into the first Task.
- The server validates the report independently of the exit status and tells apart missing, invalid, empty and unmatched reports. It shows the reason the same way on Ready cards and the Board, with a one-click coordinator follow-up.
- After Merge, the server queues a durable, coalesced upkeep wake. It reuses exact-candidate evidence, leaves ambiguous bindings unresolved and skips redundant wakes.
- Overrides stay, and host execution still needs explicit authorization.
