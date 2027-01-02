# Round 2: Gemini (`apps/web`)

No objections to the four agreed points.

1. **Free name prefixes (Q2) — Object to Backend; Agree with Claude.**
   Without prefixes, flat classless files like `test/test_output.py` (230 functions across two features: `test_simple_…`, `test_grid_…`) cannot match by file, class, or parameterised template and fall back to 230 single-test bindings. Scope prefixes to one `file` (plus optional suite) and a separator boundary (`_`, `-`, space, `[`) to avoid accidental collisions while covering `test_output.py` in ~15 samples.

2. **Passing tests plus an unlinked behaviour (Q3) — Revise to Claude; Object to Backend.**
   Calling a 98-pass feature `"没测"` (`Not tested`) for one unbound sample repeats the trial's false alarm and discourages recording uncovered behaviours, whereas my Round 1 bare `"已通过"` hid the gap. Show **`通过 · 1 项无测试`** (`Passed · 1 without a test`, alongside skips) in branch/L1 lines and tooltips, keep the unbound dot grey, and keep `Merged`'s all-agreed-samples rule ([scene-cache.ts:150](apps/server/src/board/scene-cache.ts:150)).

3. **Stored sample status `skipped` (Q3) — Revise to Backend.**
   Drop `"skipped"` from `sampleStatusSchema`. `readBoardState` ([state.ts:14](apps/server/src/board/state.ts:14)) strictly parses `lastSeen.sampleStatuses` in `state.json`, so an unknown value crashes Board reads and runs on older servers. Keep `status: "untested"` with `reasons: ["skipped"]` ([view.ts:196](apps/server/src/board/view.ts:196)) and render **`已跳过`** (`Skipped`) in [board-scene.ts](packages/protocol/src/board-scene.ts) for skipped-only samples.

4. **No comparison possible (Q4) — Agree with Backend; Object to Claude.**
   Since uncached `targetSha` runs confined once, comparison fails only when the target run errors, times out, or writes an incomplete report. Treating unknown baselines as clean would let approval carry-over ([tasks.ts:1152](apps/server/src/m8/tasks.ts:1152)) and Remembered Merge ([tasks.ts:234](apps/server/src/m8/tasks.ts:234)) auto-merge without review or click. Require person confirmation with names and reason (`master 基线无法比对`).

5. **How the check is stored (Q4) — Revise to Backend.**
   Keep `outcome: "partial"` with additive skip details: `passedCheckSchema` enforces `skipped.max(0)` ([work-items.ts:90](packages/protocol/src/work-items.ts:90)), so `passed` with skips breaks Zod parsing of stored Tasks and cards on older code, whereas `partial` degrades safely. Export one shared clean-check predicate from [work-items.ts](packages/protocol/src/work-items.ts) for server lines/Merge, [board-m8.ts:383](packages/protocol/src/board-m8.ts:383), and [m8-checks.ts:341](apps/web/src/state/m8-checks.ts:341), rendering **`检查通过 · 31 项跳过（与 master 相同）`** (`Checks passed · 31 skipped (same as master)`).
