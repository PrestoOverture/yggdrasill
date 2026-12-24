# Proposal

## Goal

The Board shows what the server already knows: whether its edits are published, which features each count means, and why checks can't be trusted. Today those facts are in the scene, but the web app doesn't draw them.

## Constraints

- **Owner:** Gemini. For this change Claude workers (Sonnet 5.6) cover the seat, as the person asked on 2026-12-24. The worker that runs the UI acceptance is not the one that wrote the code.
- **In scope:** `apps/web`.
- **Out of scope:** `apps/server` and `packages/protocol`. The fields are on `main`; report a missing one instead of adding it.
- **Follow:** the decision in `openspec/changes/archive/2026-12-22-board-truth/roundtable/decision.md`; the specs `board/editing`, `board/evidence`, `board/scene`, `board/work-status` and `web/board`.
- UI text in English and Chinese. The passive view stays minimal, with details behind a click.

## Success Conditions

1. With unpublished Board edits, the header shows a quiet badge with "Commit to <branch>". One click makes one commit, and a refusal names the path in the way.
2. With a diverged Board, the badge turns amber and offers both versions and asking the coordinator to reconcile. Neither version is dropped without a choice.
3. Each of the five counts highlights exactly the features the server lists for it. "N Tasks merged" is its own line and opens the list.
4. With nothing waiting, the Board says "No decisions pending", followed by a clickable line of facts.
5. Each check-health state (not set up, report problem, runner error) shows with one click to ask the coordinator to fix it. Unbound tests are listed on their feature, with one click to ask for a binding.
6. A sample checked with an older binding says so on the Ready card and in its detail.
7. The UI no longer says "unfalsified". A passing sample without independent proof says "Passed · unverified" with a one-line explanation, and a Verified count of zero shows the server's reason.
8. UI acceptance passes on the demo and on a live server. It also covers the coordinator approvals and blocked reviews from 35.1–35.3, which have had no live run.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web/board`: publication badge and choices, counts that highlight, merged Tasks, the summary when no decision waits, check health, unbound tests, wording for unverified passes
- `web/task-panel`: the frozen binding note on Ready
