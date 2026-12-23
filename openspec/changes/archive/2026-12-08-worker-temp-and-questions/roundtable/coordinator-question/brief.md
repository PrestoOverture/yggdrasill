# Roundtable brief — Should the coordinator have a question tool?

Date: 2026-12-07. Seats: Claude, Codex, Gemini (equal). Read-only: do not edit any file. Do not read other files in `docs/coordinator-question-roundtable/` besides this brief.

## Why

Found in Real Test M12 step (d) (`docs/progress.md`, "Real Test M12 passed"): the Board rail was built to show unscoped coordinator questions in L0 ("Project-wide" chip, no map marker; `docs/architecture.md` → "Board mode … (M12)", Deduplication), but the coordinator has no way to post one. `ask_question({text})` is registered only for Task workers (`apps/server/src/mcp/task-tools.ts`, `tools.kind === "worker"`). `docs/architecture.md` (Coordinator MCP Task tools paragraph) even says "A coordinator question can also record the person's decision before starting a third Task from one request", but no tool provides it. Today the coordinator asks in prose inside its conversation reply; the person answers by typing a normal message.

## Current state (pointers, not a design)

- PRD principles (`docs/prd.md`, `docs/board-vision.md` principle 8): trust the agent; humans are interrupted only for what agents cannot resolve; minimal UI.
- Question cards (`packages/protocol/src/project-conversation.ts`; architecture "Cards" table): `question {text, resolution}` with `sessionId` and optional `workItemId` (absent for the coordinator). Answer route `POST /conversation/cards/:cardId/answer`; a typed reply may also answer. Question answers are delivered to the worker before ordinary follow-ups.
- Coordinator wake rules (architecture "Facts bypass the coordinator", "Scheduling and restart"): the coordinator is woken for completions, failures and blockers, coalesced, never during a person's turn; person messages are turns. Restart briefings carry every unanswered person message.
- M12 Board: pending question cards appear in L0 "needs you" / L1 "Waiting for you"; unscoped ones in L0 only.
- Coordinator briefing text: `apps/server/src/m8/coordinator.ts` (~line 180).

## Questions

1. Should the coordinator get a question tool at all, or is a prose question in its reply enough? What concrete failure does a card fix (missed question, not on the Board, lost across restart, answer routed to the wrong place), and what does it cost (more interruptions, two ways to ask)?
2. If yes: shape (`{text}` only, or `featureIds?` for Board placement, or options?), when the coordinator should use it (briefing rule), and how the answer reaches the coordinator (a person turn linked to the card? delivered before other queued turns?). What happens to an open coordinator question when the person just types something else?
3. Data / protocol: additive changes only? Any server change to wake / restart rules?
4. Board / web: anything beyond what M12 already renders for unscoped questions?
5. Cost and order; how to prove it in a test (fake ACP) and, if needed, a short live check.

## Constraints

- Shared files additive only; justify any non-additive protocol change.
- No network or real agent CLIs in tests.
- Codex owns `apps/server` and `packages/protocol`; Gemini owns `apps/web`.
- Minimal UI; trust the agent; no fixed time limits or counts.

## Answer format

Markdown, at most ~600 words. One section per question, then "Recommendation" (short ordered list) and "Open for the person". Cite files and sections for claims about current code.
