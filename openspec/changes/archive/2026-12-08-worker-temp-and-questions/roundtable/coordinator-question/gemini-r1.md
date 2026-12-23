# Round 1 — Gemini

## 1. Should the coordinator get a question tool?
Yes — for blocking decisions only. Prose is fine for synchronous back-and-forth, but the coordinator also acts asynchronously on server wakes while the person works on the Board. Today the only coordinator `question` card is the server's 3rd-Task fanout guard (m8/index.ts:226-229). A blocking prose question: (a) is invisible on the Board (never enters L0 / L1; board-snapshot.ts:15-16); (b) has no durable pending state across restarts (`lastCoordinatorReplySeq` advances when the reply finishes, coordinator.ts:365-367; restart briefings keep only 10 truncated messages, coordinator.ts:147-148); (c) routing is ambiguous (answering in chat while mentioning `#n` routes to that Task, index.ts:169-173). Costs: two ways to ask, prose+card duplication, zombie cards if the person replies in the main composer — manageable.

## 2. Shape, briefing, delivery, open cards
- Shape: `ask_question({ text, featureIds? })`, `featureIds` validated like `create_task`; defer `options?`.
- Briefing (coordinator.ts:171-190): only when a human decision blocks next work; never for casual follow-ups; do not repeat the question in prose; pass `featureIds` when specific features are affected; a question never stalls a `reviewing` Task.
- Answer delivery: `answer()` (index.ts:235-268) handles only `db.decisions` and `card.workItemId` — add a coordinator branch: persist the linked user message (`questionCardId`), queue a `user` turn carrying the question text and its `chainId`/`relatedChainIds`, `unblock` + `pump`. In `pump()` run answer turns ahead of ordinary user turns and wakes, matching worker priority (tasks.ts:104-107).
- Person types in the main composer instead: when `send()` queues a coordinator user turn (not `#n`, not approval hint), auto-settle open non-decision coordinator questions as `cancelled` (superseded) and note their text in that turn's context. No zombie cards, zero extra buttons; the coordinator can re-ask. Decision confirmations and worker questions untouched.

## 3. Protocol / server
Protocol additive: optional `featureIds?` on `questionCardSchema`; `askCoordinatorQuestionRequestSchema`; `compileBoardSceneM8` uses `card.featureIds` when no Task. Server: register coordinator `ask_question` (active coordinator only, redact text, store chain ids server-side); include open coordinator questions in `briefing()`. No wake change, no watchdog timer.

## 4. Board / web
M12 already renders scoped and unscoped question cards. Gap from fix m2: with no Task, no origin label shows. Add a quiet "Coordinator" label when there is no Task (Board card and conversation card).

## 5. Cost / order
Codex: protocol + server + architecture. Gemini: origin label + tests (parallel). Tests with fake ACP; live check: one wake-triggered coordinator question on the Board, no prose duplication.

## Recommendation
1. Coordinator `ask_question({ text, featureIds? })`; defer `options?`.
2. Coordinator delivery in `answer()`, answers prioritized, open questions in briefings, auto-supersede on direct composer turns.
3. Quiet "Coordinator" origin label when no Task.

## Open for the person
- Auto-supersede on a direct composer message vs keep open with a Dismiss button?
- Keep `options?` deferred?
