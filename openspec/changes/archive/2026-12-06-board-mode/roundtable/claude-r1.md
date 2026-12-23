# M12 round 1 — Claude (written blind, before reading the other seats)

## 1. What can be acted on from the Board

The Board should be an **entry point to the same decisions, not a second inbox**. One decision, one card, resolved through the existing endpoint bound to `(sessionId, requestId)` (approvals) or the card id (questions, Merge); it can be answered from the conversation, the Task panel or the Board, and resolving it anywhere clears it everywhere.

On the Board:
- **Permission approvals, questions and Merge (with its existing confirmations)**: yes. These are the things the person is the only one who can do.
- **Stalled / base-behind**: shown, not acted on from the map (the inspector links to the Task panel).
- **Rework, cancel, reassign**: stay in the Task panel / conversation. They are instructions, and instructions already have a place (composer with a feature chip).
- **Coordinator's own approval cards**: conversation only; they are not about a feature.
- **Forced-Merge concern**: already on the Board (M11); unchanged.

Where:
- **Feature node (Tree leaf / Graph node)**: one small "needs you" glyph inside the existing rect when any open Task linked to that feature has a pending approval, question or Ready card. No text, no count on the map.
- **L1 inspector**: a "Waiting for you" block at the top with the real card UI (options / answer box / Merge), one entry per Task.
- **L0 attention rail**: one item per Task ("#4 waits for you · approval"), ranked under `failed` and above `active`. Click → zoom to the Task's first feature and select it.

Linking a Task to features: its `featureIds` (set at `create_task`), plus features whose paths its live session or worktree touches (`board/activity.ts` already computes this per session). A Task on several features shows the glyph on each, but its card appears once per inspector and once in the rail. A Task with no feature link appears only in the rail under "Not on the map".

## 2. "About to change"

Only what the server knows: **open Tasks that have not started touching code** — `queued`, `waiting (dependency)`, and `working` Tasks whose declared features show no path activity yet. Their `featureIds` are a coordinator claim, so they are the inference layer: drawn faint.

Not included: worker ACP plans (noisy, change every turn), predicted paths, the coordinator's plan before it dispatches (that lives in the conversation; once it becomes a Task it appears on the map).

Visual (inside the existing rect, nothing moves): `active` keeps its pulse; **upcoming = a dashed outline or hollow marker** on the node with hover / inspector text "Coming up: #6 Rename profile store (waits for #5)"; `changed` keeps its dot. In the inspector a "Coming up" list under "Working now".

When a Task merges, if its actual diff touched features it never declared, the inspector can say so once ("#6 also changed X"); cheap, optional, later.

## 3. Interruption budget

- Loud: only "needs you" (failed stays loudest). It is already an interruption the person has today, just placed where they look.
- Quiet: "upcoming" adds no salience and does not count in the attention lens; it is a hover / inspector detail with a faint marker.
- No toasts, no new sounds, no per-feature counters. Autonomous workers already remove most approval cards, so the glyph should be rare.

## 4. Data and protocol

Prefer a **web-side overlay**: the web store already holds Tasks and cards live over WebSocket (`apps/web/src/state/m8-*.ts`), and approval / question cards already carry `workItemId` (`project-conversation.ts`, `cardOrigin`). A pure function in `src/state` joins open Tasks and pending cards to scene features by `featureIds` and the scene's `workingNow` sessions. This is not a status token (board-format §5), so renderers deriving it does not break the rule; the overlay never changes status or salience.

Server / protocol, all additive and small:
- the scene's `workingNow` sessions should carry `workItemId` when the session belongs to a Task (so the join is exact);
- the coordinator briefing and `create_task` description ask for `featureIds` whenever the Board has a matching feature (keep it optional);
- no new resolution endpoint; the Board calls the existing ones with the per-launch token.

## 5. Graph view

Both views at once: the overlay is keyed by feature id and drawn inside node rects, so the Graph costs little extra. Splitting them would leave the Graph silently missing decisions.

## 6. Cost and order

1. Codex (small): `workItemId` on scene sessions; `featureIds` guidance in coordinator text; tests.
2. Gemini: overlay state function + tests; node glyph and upcoming marker (Tree and Graph); inspector "Waiting for you" (reusing the existing card components) and "Coming up"; rail items; ZH strings; demo stub data.
3. Claude: Real Test.

Real Test on a clone, manual worker mode, coordinator + two workers: ask for two changes where the second depends on the first. (a) Before work starts both features show the upcoming marker, nothing moved; (b) the first worker's permission request shows the glyph on its feature and an item in the rail; approving it from the inspector resumes the worker and clears the card in the conversation too; (c) Merge from the inspector merges with the same confirmations; (d) the dependent Task's marker turns `active` once it starts; (e) all leaf and Graph node rects identical before, during and after; (f) the attention lens ignores upcoming.

## Recommendation

1. The Board is an entry point to existing cards; same card resolves everywhere.
2. Act on the Board: approvals, questions, Merge. Everything else links to the Task panel.
3. Upcoming = open Tasks not yet touching code, inference layer, faint, no salience.
4. Web-side overlay; protocol only adds `workItemId` to scene sessions.
5. Tree and Graph together. One Codex task, then one Gemini task, then Real Test.

## Open for the person

- Should Merge be clickable on the Board, or only approvals and questions?
- Is an upcoming marker useful when most Tasks start immediately (concurrency 2)? It matters mainly for dependency chains and a full queue.
