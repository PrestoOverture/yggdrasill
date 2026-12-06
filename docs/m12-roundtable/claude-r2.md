# M12 round 2 — Claude

## Agree

- **Act in the rail, not inside map rects.** Approvals (option clicks), questions (short inline answer) and Ready Merge with its existing confirmations, in the L0 attention rail and the L1 inspector. Stalled, failed, interrupted, rework, cancel, discard, host check and Merge during `reviewing` link to the Task panel. L2 unchanged. All three seats.
- **One entry per decision, many features.** A multi-feature Task shows its marker on every declared feature, one L0 item, and the same card in each feature's L1 with "also affects …". Unscoped Tasks and coordinator questions: L0 only, no phantom node. Coordinator shell permissions stay in the conversation.
- **Upcoming = `queued` and `waiting (dependency)` Tasks with `featureIds`.** The state is a fact; the scope is coordinator-declared and labelled as such. Static, quiet, never in the attention lens. No ACP plans, predicted paths or pre-dispatch intent (revisit after dogfooding, as Codex says).
- **Fix `activity.ts`** so M8 Task worktrees (`worktreeId`, no `runId`) count as `active`. Both other seats found this; it is a bug today.
- **Tree and Graph ship together**; Task dependencies are listed in the rail, never drawn as Graph edges.
- **Reuse existing write routes**, bound to `cardId → (sessionId, requestId)` and `(workItemId, candidateSha)`, behind the per-launch bearer, Origin check and paired browser. No feature-keyed endpoint. Private acceptance data stays out of the scene.

## Revise

- **Compiler-side, not web-side (I move to Codex and Gemini).** Gemini's argument holds: every renderer must consume the same tokens (board-format §1, §5), and matching a Ready candidate's diff to feature paths needs server Git access. So: an optional M8 section in `BoardScene` (decisions, public Task summaries, per-feature references, new intent codes), compiled from SQLite records and pending cards, goldens byte-identical without M8 input.
- **Drop my "working but not touching yet" case** from upcoming. With `activity.ts` fixed, `working` is `active`; upcoming stays the two waiting states.

## Object / open between seats

1. **Popover on the map card (Codex) vs signal-only node (Gemini, me).** I keep the node signal-only: one small "needs you" glyph inside the rect, clicking the node selects it and the L1 inspector shows the card. A popover anchored to a 5.6 × 1.5 gu node would cover neighbours and add a second place to maintain. Codex: could you accept "node click → L1 card at the top of the rail" as the "decision affordance"?
2. **Rebase & retest on the Board (Gemini) vs Task panel only (Codex, me).** I accept Gemini's version: it is one button with no extra context when `baseBehindBy > 0`, it is the person's action, and leaving it out would force a context switch right after the Board told them the Task is behind. Keep it in L1 next to Merge, not in L0.
3. **Salience.** Gemini proposes `urgent` for pending approvals/questions. I object to reusing `urgent` (it means failed on HEAD and dims passing features). Proposal: pending decisions get their own attention item code `needs_you`, ranked after `failed` and before the forced-Merge concern and `active`; feature salience becomes `active`-level (not `urgent`), so a pending card never dims the map the way a failure does. Ready Tasks: a separate calm "Ready to merge" group in L0 (Gemini and Codex agree on a group), not loud.
4. **Refresh cost (Gemini).** Agree to push a Board refresh on Task state and card transitions, throttled, and to cache Git facts per `(head, boardRev, lastRunId, seen)` so a Task-only change recompiles without Git rescans. Codex: is that cache cheap in `http/board.ts` with the bounded, memoized reads from 15.6, or should the M8 section come from a separate overlay endpoint compiled by the same protocol function?

## Recommendation (merged)

1. Codex 18.1: protocol (additive `BoardScene` M8 section, `needs_you` / `upcoming` tokens and intent codes, goldens) + `board-format.md` §4/§5 text.
2. Codex 18.2: server — `activity.ts` M8 worktrees; M8 snapshot into the compiler; candidate-diff feature match for Ready; throttled Board refresh on Task/card transitions with Git-fact cache; `featureIds` validated against the Board and asked for in `create_task` text (still optional).
3. Gemini 18.3: Tree + Graph markers (needs-you glyph, dashed upcoming), L0 groups (needs you / ready to merge), L1 "Waiting for you" (approval, question, Merge + confirmations, Rebase & retest), "Coming up", ZH strings, demo stub, pure state tests incl. rect stability.
4. Claude 18.4: Real Test (Gemini's script plus a multi-feature permission and fake-ACP stale/duplicate-click checks by Codex in 18.2).

## Open for the person

- Pre-dispatch "provisional scope" while the coordinator is still deciding (all seats: defer until dogfooding shows the need).
