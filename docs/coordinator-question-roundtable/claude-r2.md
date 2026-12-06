# Round 2 — Claude

## Agree (all three seats)
- Coordinator gets `ask_question`, for decisions that block work only; the briefing says so and says not to repeat the question in prose. No `options` for now.
- The answer resolves the card, stores the linked user message and queues a coordinator user turn in one transaction, carrying the question text and the original request chain(s) (Codex, Gemini), ahead of ordinary turns and wakes (Gemini; same as worker answers).
- Open coordinator questions are listed in the restart briefing; no wake-rule change, no timer.
- Third-Task confirmation cards (`db.decisions`) and worker questions keep their behaviour.

## Revise
- **Composer message while a coordinator question is open: I move to Gemini.** A normal coordinator turn from the composer settles open coordinator-asked questions as cancelled (superseded) and carries their text into that turn, so the coordinator can treat the message as the answer or re-ask. This removes zombie cards without a Dismiss button, and answers Codex's open question (moot questions) without new UI. My round-1 "stays open until the coordinator supersedes it" leaves a stale "needs you" on the Board whenever the person simply answers in chat, which is the most natural thing to do.

## Keep
- **`featureIds?` (Gemini and I; Codex omitted it).** Validated like `create_task`. A coordinator question about one feature ("rename the profile store or keep it?") belongs on that feature's L1 and map glyph, the same path Task-scoped questions already take; unscoped stays L0 only. It is optional, additive, and the compiler change is one line.
- **Origin label (Gemini):** agree — a quiet "Coordinator" label when the card has no Task, in the Board card and the conversation card.

## Recommendation
1. Codex: protocol (`featureIds?` on question cards, request schema) + server (tool for the active coordinator, transactional answer delivery with chain context and priority, auto-supersede on composer turns, briefing) + architecture text + fake-ACP tests.
2. Gemini (after protocol): "Coordinator" origin label + tests.
3. Claude: short live check — one coordinator question answered from the Board, one superseded by a chat reply.
