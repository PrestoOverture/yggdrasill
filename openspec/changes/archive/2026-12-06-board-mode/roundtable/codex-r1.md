# M12 round 1 — Codex

## 1. What can be acted on from the Board

Put a decision affordance on the feature card. Activating it opens the existing permission options in a popover anchored to the card, with the Task number and request title. The L0 rail offers the same action. L1 also supports answering Task questions and merging Ready candidates through the existing evidence and confirmation flow. Keep early unreviewed Merge, rebase and retest, rework, and cancel in the Task panel. Stalled and base-behind notices link there. L2 stays focused on sample evidence and Verify. The forced-Merge diamond remains an evidence marker, with a link to the outcome. (architecture.md M8 Shell; M11 acceptance visibility)

Index each decision under every declared feature still on the Board, with one L0 entry per decision. Any feature opens the same card. Tasks with no matching feature get a project-level rail entry. Coordinator questions can appear there too. Coordinator shell permissions stay in the conversation. (`packages/protocol/src/project-conversation.ts:69`)

## 2. What counts as upcoming

Show queued Tasks and dependency waits. The Task state and blocker are server facts. The feature scope is coordinator-declared intent, even when every ID matches. Show a quiet, static "Upcoming" marker inside the fixed feature rect, with Task titles and blockers on focus or in L1. Remove it when the Task leaves the upcoming states. `active` continues to reflect observed activity, and `changed` continues to reflect changes since last seen. The compiler can show these independently when different Tasks touch the same feature. (`apps/server/src/m8/tasks.ts:129`; board-format §§3.3, 5.4)

Defer pre-Task intent. If the gap matters in dogfooding, add an explicit coordinator proposal that can be replaced, withdrawn, or linked to a created Task. ACP plans are agent-authored text. Predicted paths and inferred feature mappings would carry the same uncertainty. (`apps/server/src/agents/acp/updates.ts:166`)

## 3. Interruption budget

Give unresolved person-owned waits an actionable rail entry and a visible feature affordance. Group Ready merges in the rail. Keep upcoming work quiet in the Attention lens, with details on hover, keyboard focus, or selection. Preserve autonomous-worker behavior and the existing failure and concern emphasis. Mark seen acknowledges evidence. A pending decision clears when its authoritative state settles. (board-vision principle 8; board-format §5.4)

## 4. Data and protocol

Add an optional, revisioned M8 section to `BoardScene` with canonical decision entries, public Task summaries, and per-feature references. Compile the mapping and presentation tokens from current project records and actionable cards. Keep `featureIds` optional at creation. Refresh from relevant M8 revisions and on reconnect, rejecting stale responses. Reading durable records also covers a pending card older than the loaded conversation page. (`apps/server/src/http/board.ts:88`; M8 revision publishing in `m8/ledger.ts:13`)

Reuse existing write routes. Approval posts the selected option to the project-scoped card endpoint, which resolves the stored `(sessionId, requestId)` against the live pending request. Preserve Origin checks, the per-launch bearer and paired-browser authentication. Reuse the existing SHA-bound Merge flow and confirmations. Keep private acceptance data out of the scene. (`m8/index.ts:302`; `http/handler.ts:38`; `m8/tasks.ts:1049`)

## 5. Graph view

Ship parity in the same milestone. Both views share feature IDs, selection, and the inspector. Reuse the feature affordance and rail. Show Task dependencies in the rail so Graph edges retain their existing feature-relation meaning. (board-format §§11.4–11.6)

## 6. Cost and order

Codex owns the additive schema, server projection, and fake-ACP regression tests. Gemini owns the shared controls and Tree/Graph wiring. Verify observed activity during dispatch: the diff scan currently selects `runId` sessions, while M8 workers receive `worktreeId`. Cover the M8 diff fallback with a fixture. (`board/activity.ts:56`; `m8/tasks.ts:377`)

Use offline fake-ACP tests for stale and duplicate clicks, reconnect, and fixed geometry. Separately, dogfood a fresh clone with a coordinator and workers. Observe one queued Task, one dependency wait, and one multi-feature permission. Click once from a feature card and verify it settles everywhere. Merge its prerequisite from the inspector, then observe the dependent Task leave Upcoming and show activity on a real touch. Use autonomous workers for the rest.

## Recommendation

1. Ship card approval, the scoped Upcoming signal, and the shared rail.
2. Add Task answers and Ready Merge through the same inspector.
3. Revisit explicit pre-Task proposals after dogfooding.

## Open for the person

Is seeing scoped work as soon as a Task is queued enough, or should the Board also show provisional scope while the coordinator is still deciding what to dispatch?
