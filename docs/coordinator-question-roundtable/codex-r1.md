# Round 1 — Codex

## 1. Should the coordinator have a question tool?
Yes, for decisions that block work and require the person's judgment. A prose question can scroll out of view and gives the Board nothing actionable. Real Test M12(d) exercised the project-wide rail using an unscoped worker question because the coordinator lacked the tool. One durable card makes the decision visible in both places and ties the answer to the exact question. The cost is another way to interrupt the person, so reserve cards for genuine blockers and keep ordinary discussion in prose. (progress.md:853 · board-vision.md:92)

## 2. Tool shape and answer routing
Use `ask_question({text})` during an authorized coordinator turn. The briefing should say to state the decision and why it matters, post it once, and continue independent work. Free text is enough for this first version. Use the card's inline answer form in the conversation or Board. A plain composer message follows normal routing and leaves the card open, even if it sounds like an answer. (coordinator.ts:171 · m8/index.ts:166)

Resolve the card, save the linked person message, and enqueue a normal coordinator user turn in one transaction. Carry the original question text and request chains into that turn. This preserves context after session replacement and keeps follow-up Tasks subject to the original request's confirmation rules. Use normal user-turn ordering ahead of wakes. (m8/index.ts:235 · coordinator.ts:382)

## 3. Data, protocol, and restart
The existing card, `questionCardId` link, and answer endpoint cover the wire contract. Store request-chain metadata privately by card ID. The current handler already supports unscoped third-Task confirmation cards through a separate branch, which should retain its behavior. Keep wake rules as they are. On restart, recover the question and chain from durable records even if an earlier briefing accepted the answer turn and was then interrupted. Deliver the answer to the project's currently authorized coordinator. (project-conversation.ts:43 · architecture.md:821)

## 4. Board and web
Reuse M12's project-wide L0 entry, inline answer, and shared resolution by card ID. An unscoped card produces an empty feature list, so L1 and map markers need no changes. (board-m8.ts:318 · architecture.md:839)

## 5. Cost and proof
Mostly server-side. The fake ACP fixture already supports scripted MCP calls. Test that a coordinator card appears once in L0, survives restart, stays open after unrelated chat, and clears everywhere after one answer. Verify the answer reaches the coordinator with question context and request chain, a repeated submission returns 409, and worker answers and third-Task confirmations retain their behavior. Update the MCP scope test to verify foreign-session denial. A short live check can cover whether the coordinator uses the tool sparingly and continues correctly after a Board answer.

## Recommendation
1. Add the tool, transactional answer delivery, and restart coverage.
2. Verify the existing Board flow end to end, then run one live interaction.

## Open for the person
Should the person be able to dismiss a question that has become moot? Start with explicit answers and revisit dismissal if stale cards accumulate.
