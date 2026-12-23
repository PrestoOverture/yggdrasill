# Proposal

## Goal

OpenSpec is the only place that says how Yggdrasill behaves and what was done to it. Today the answer is spread over a 216 KB architecture doc, a separate Board format doc, a 250 KB progress log and 15 record folders, which someone has to keep in step by hand.

## Constraints

- **Owner:** Codex writes the server, protocol and Board specs. Gemini writes the web specs. Claude reviews every spec, moves the history and removes the old docs.
- **In scope:** `openspec/`, `docs/`, `CLAUDE.md`, `AGENTS.md`, and links to the old docs elsewhere.
- **Out of scope:** product code and tests. A bug or a mismatch found on the way is reported, not fixed. `docs/images` stays, because the READMEs use it.
- **Follow:** `design.md` in this change for the spec list, the writing rules and the coverage tables. `specs/browser-access/spec.md` is the pattern for the other specs. This change migrates whole areas on purpose, so the "only what this change touches" rule for specs doesn't apply to it.
- Delta specs go in this change folder. `openspec archive` creates the main specs.

## Success Conditions

1. Every spec listed under Capabilities exists, and `openspec validate migrate-docs-to-specs --strict` passes.
2. Every section of `docs/architecture.md` and `docs/board-format.md` has a row in a `coverage/` table: the spec that now holds it, or the reason it was dropped.
3. Every requirement was checked against the code. Each coverage table names the test or source file behind each requirement, and lists every place where the old doc and the code disagreed.
4. Claude spot-checks at least five requirements per spec against the named evidence, and finds none that is wrong. If one is, that whole spec goes back.
5. Each past milestone is a dated entry in `openspec/changes/archive/` with its goal, what was done, its commits, its test results and its roundtable and acceptance records. `openspec validate --archived` passes.
6. `docs/` holds only `images/`. `git grep` finds no live link to a removed doc outside `openspec/changes/archive/`.
7. Planned work shows in `openspec list`.

## Capabilities

### New Capabilities

- `browser-access`: who can reach the local server, pairing a browser, browser sessions
- `projects`: registering a project, its identity, picking a folder, project settings
- `agents/connections`: the agent registry, ACP connections, normalized events, liveness
- `agents/settings`: profiles, models, login and quota state, secrets
- `sessions`: session lifecycle, permission modes, approvals, replay after reconnect
- `orchestration-presets`: the older preset runs the server still offers
- `coordinator`: the one conversation per project, coordinator access, briefing, wakes, questions, alignment
- `tasks/lifecycle`: Task states, routing, dependencies, waits, watchdog, recovery
- `tasks/worker-confinement`: what a worker may write, run and reach
- `tasks/checks`: confined checks, setup and cache, host checks
- `tasks/review`: candidate review by the coordinator, revert evidence
- `tasks/acceptance`: hidden acceptance packages, from authoring to evidence
- `tasks/merge`: integration, Ready, Merge, refusals, rebuilds
- `board/editing`: Board data, agent and person edits, revisions, where edits live and how they are published
- `board/evidence`: test runs, reports, status rules, freshness, verification, check health
- `board/scene`: the compiled scene, levels, content budgets, stable positions
- `board/relations`: relations between features and the Graph
- `board/work-status`: Tasks, decisions and counts shown on the Board, upkeep after Merge
- `web/shell`: layout, sidebar, panels, languages, reconnect
- `web/conversation`: the conversation, live bar, pending decisions, cards, composer
- `web/task-panel`: the Task thread, diff, checks and Merge
- `web/board`: how the Board is shown and used
- `web/settings`: agent, project and browser settings

### Modified Capabilities
