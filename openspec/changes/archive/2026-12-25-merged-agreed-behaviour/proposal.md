# Proposal

## Goal

"Merged" on the Board means that the behaviour agreed with the person was delivered. Today any passing bound test on the feature counts, so a feature can say Merged while the part the person asked for is still missing.

## Constraints

- **Owner:** Codex. For this change a Claude worker (Opus 5.6) covers the seat, as the person asked on 2026-12-24.
- **In scope:** `apps/server`, mainly `src/board/scene-cache.ts`, its tests, and the coordinator's instructions if they need the rule.
- **Out of scope:** `packages/protocol`, `apps/web`, sample colours and the Verified count.
- **Follow:** Q2 of `openspec/changes/archive/2026-12-22-board-truth/roundtable/decision.md` and the spec `board/work-status`.
- **What counts as agreed:** the feature's samples with the layer `intent` or `verdict`. Samples marked `fact`, `inference` or `hypothesis` describe what the code does, so they don't count.
- The other two routes stay as they are: a completion that names the candidate, and a qualifying hidden proof on that candidate. An explicit partial scope still rules out Merged.

## Success Conditions

1. A test shows a landed candidate whose only passing bound test belongs to an `inference` sample. The feature is Touched, not Merged.
2. A test shows a feature with two agreed samples, one passing and one unbound or failing. It isn't Merged, and with planned scope it stays Planned.
3. A test shows the same feature becoming Merged when a later landed candidate passes every agreed sample.
4. Tests show that completion and hidden proof still qualify a candidate on their own.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/work-status`: which public test evidence makes a feature Merged
