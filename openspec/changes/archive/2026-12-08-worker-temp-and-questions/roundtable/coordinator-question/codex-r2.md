# Round 2 — Codex

## Agree
All three seats support a coordinator `ask_question` for decisions that block work and require the person's judgment. One durable card with a free-text answer; continue independent work. Resolve the card, save the linked person message, and enqueue its turn with the question text and original request chains in one transaction. Include open questions in restart briefings; keep existing wake rules. (m8/index.ts:235 · coordinator.ts:149)

## Revise
- **Accept `featureIds?`.** Validate supplied IDs against the Board as `create_task` does (tasks.ts:166). Matching features get L1 placement and map markers; project-wide cards L0 only. Also support Gemini's quiet "Coordinator" label in both rendered cards.
- **Accept auto-supersede.** When a send actually queues a coordinator turn, atomically cancel open coordinator-authored questions and carry their text and request chains into that turn. An unrelated message can clear a genuine blocker, so the briefing should tell the coordinator to re-ask if it still needs a decision. Task routes, approval hints, worker questions and third-Task confirmations keep their behaviour. (m8/index.ts:166)

## Object
Claude and Gemini propose letting answers overtake queued person messages. Keep FIFO among person turns, ahead of wakes. A newer answer can advance `lastCoordinatorReplySeq` past an older queued message and exclude it from the next restart briefing; answer priority would require per-message recovery accounting. (coordinator.ts:365 · store/m8.ts:181)

## Recommendation
1. Codex: tool, optional feature scope, transactional routing, restart context; fake-ACP tests for explicit answers, supersession, restart ordering.
2. Gemini: origin label in both surfaces, tested.
3. Claude: one Board answer and one composer supersession live.

## Open for the person
None for launch. Revisit dismissal if dogfooding shows moot questions linger.
