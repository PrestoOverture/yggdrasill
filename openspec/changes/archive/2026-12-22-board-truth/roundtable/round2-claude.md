# Round 2: Claude

## Q1. Agree
All three seats propose the same design:
- live edits go to `refs/yggdrasill/board/<branch>`;
- the snapshot is folded into the candidate before checks;
- checks are pinned to the Board commit;
- Merge lands `board.json` with no extra commit;
- a one-click publish handles Board-only work.

I also adopt:
- Codex's divergence handling: detect a tracked Board that moved and keep both versions;
- Codex's pinning of acceptance bindings at freeze;
- Gemini's quiet HUD badge, "Board edits pending merge · Commit to <branch>".

Size L.

## Q2. Revise
- **Merged N.** I keep counting features, not Tasks, because the person reads the Board by feature. Codex's Task count goes in the rail as separate info ("N Tasks merged").
  - I adopt Gemini's rule: a feature counts only when a landed Task touched its paths *and* the Task declared it complete or a bound test for it passes.
  - Deferred features are excluded.
  - A Task that leaves a stub declares the feature partial, and the feature stays Planned.
  - Path-only overlap shows as "Touched" in details (Codex).
- **Verified N.** I revise to features everywhere (Codex and Gemini): a feature with at least one sample, all of whose samples have fresh, qualifying proof. One unit in the HUD and the filters. When acceptance can't run, the 0 gets a one-line reason.
- **Problems N.** I adopt Gemini's list. Failed and parked Tasks and errored Board runs count. Stale stays separate.
- **untested, Passed · unverified, colour.** I agree with both seats' wording. Drop "unfalsified" from the UI. A feature with 0 samples turns red on a failing test under its unique paths.
- **"Nothing needs you".** I merge the two proposals:
  - the heading only promises "no decisions wait for you": no approval, question or Ready Merge (Codex);
  - it is always followed by one factual line on anything stuck, failed or unstarted in the agreed work (Gemini).
  
  A failed or stalled Task counts as a Problem, not as a decision.

## Q3. Revise
I drop server auto-fill of `testCommand`. The server suggests recipes. The coordinator sets the command, with `$YGG_JUNIT_PATH`, at alignment or before the first dispatch.
I agree with all three seats on:
- a JUnit warning on `set_test_command`;
- report validation that tells apart missing, empty, invalid and unmatched reports (Codex);
- three check-health states with one-click coordinator prompts (Gemini);
- a durable, coalesced post-merge upkeep wake carrying changed paths, test names and the coverage gap, skipped when nothing is new;
- never running host commands automatically.
