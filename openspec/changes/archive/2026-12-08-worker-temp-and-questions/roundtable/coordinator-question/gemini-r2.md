# Round 2 — Gemini

## Agree
- Coordinator `ask_question` for blocking decisions only; defer `options?`; briefing forbids prose duplication; third-Task confirmations and worker questions unchanged.
- Claude R2: `featureIds?`, auto-supersede on direct composer turns, answer priority ahead of ordinary turns / wakes (tasks.ts:104-107), quiet "Coordinator" label.
- Codex R1: transactional answer resolution + linked message + queued turn in one `projectState.write`; deliver to the currently authorized coordinator after session replacement (coordinator.ts:387-409); tests for 409 on repeated answers (index.ts:241) and foreign-session denial (index.ts:195-202).

## Revise
- Interrupted-briefing recovery (adopting Codex R1): coordinator.ts:344-367 marks carried turns complete before `promptAndWait` finishes, so an interrupted briefing loses the queued turn while `unansweredMessages` still replays the answer. Store private card metadata (question text + request chains) by card ID so `briefing()` recovers both via `message.questionCardId`.

## Object
- Codex R1 omitting `featureIds?`; leaving cards open on composer messages; no web change (no origin shown without `workItemId`, BoardM8Cards.tsx:168-179, ConversationCardView.tsx:174-191).

## Recommendation
1. Codex: `featureIds?` on `questionCardSchema` and board-m8.ts:330; coordinator `ask_question`, private card metadata, transactional delivery to the current coordinator with priority, auto-supersede, briefing, fake-ACP + MCP scope tests (session replacement, 409 repeat answer, foreign-session denial, interrupted briefing).
2. Gemini: "Coordinator" origin label + tests.
3. Live check: one Board-answered and one chat-superseded coordinator question.

## Open for the person
- Auto-supersede vs explicit Dismiss button.
