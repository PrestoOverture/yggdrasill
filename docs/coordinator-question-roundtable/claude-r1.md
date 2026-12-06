# Round 1 — Claude (written blind)

## 1. Tool or prose?
A tool, used rarely. A prose question has three concrete failures: it is buried in a long reply and easy to miss; it is not a tracked decision, so the Board's "needs you" (built in M12 for exactly this case) never shows it; and nothing links the person's later message to it, so if the person answers hours later after other messages, the coordinator must guess. A card fixes all three at small cost. Interruption cost is controlled by the briefing rule, not by withholding the tool: prose questions already interrupt, just invisibly.

## 2. Shape and rules
`ask_question({text, featureIds?})` for the coordinator, same card kind as workers (`workItemId` absent). `featureIds` optional, validated against the Board like `create_task`; with them the card shows on those features' L1 and as a map "needs you" glyph, without them L0 only. No options list (a typed answer is enough; approvals already cover option clicks).
Briefing: use it only when you cannot proceed without the person's decision (scope choice, irreversible action, conflicting instructions); otherwise decide and say what you decided. One open coordinator question at a time is a natural limit but I would not hard-code a count.
Answer: the answer is a person turn to the coordinator carrying `questionCardId` (as with worker answers), delivered as the next coordinator turn. If the person types something else while it is open, that is a normal turn; the card stays open until answered or the coordinator cancels/supersedes it (a `cancel` on its own question, or it is cancelled when the coordinator posts a new one). Restart briefing lists open coordinator questions.

## 3. Data / protocol
Additive: register the tool for `kind: "coordinator"` too; optional `featureIds` on the question card; answer routing to the coordinator session. No wake-rule change beyond "an answer is a person turn".

## 4. Board / web
Nothing new beyond M12 except honouring `featureIds` when present (already the path for Task-scoped cards).

## 5. Order
Codex: tool + routing + briefing + tests with fake ACP (post, answer from conversation and Board route, answer after other messages, restart briefing). Gemini: only if `featureIds` placement needs web work. Short live check: ask a live coordinator an ambiguous request and see that it posts one card instead of prose.

## Recommendation
1. Add `ask_question({text, featureIds?})` for the coordinator; same card; answer as a linked person turn.
2. Briefing: only for decisions it cannot make; otherwise decide and report.
3. No options, no counts.

## Open for the person
None expected.
