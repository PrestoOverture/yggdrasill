# Tasks

Groups 2, 3, 4 and 5 don't depend on each other. Group 6 starts when they are all merged.

## 1. Claude: pattern

- [x] 1.1 Write `specs/browser-access/spec.md` from the docs, the code and its tests, as the pattern for the rest; `openspec validate migrate-docs-to-specs --strict` passes

## 2. Codex: foundation and agents

- [x] 2.1 Write `projects`, `sessions` and `orchestration-presets`; each requirement names its evidence in `coverage/foundation.md`
- [x] 2.2 Write `agents/connections` and `agents/settings`, same evidence rule
- [x] 2.3 Add evidence for `browser-access` and report anything in it that the code contradicts
- [x] 2.4 Finish `coverage/foundation.md`: every old section assigned to this group has a row; `openspec validate migrate-docs-to-specs --strict` passes

## 3. Codex: coordinator and Tasks

- [x] 3.1 Write `coordinator`, `tasks/lifecycle` and `tasks/worker-confinement`; evidence in `coverage/tasks.md`
- [x] 3.2 Write `tasks/checks`, `tasks/review`, `tasks/acceptance` and `tasks/merge`, same evidence rule
- [x] 3.3 Finish `coverage/tasks.md`: every old section assigned to this group has a row; strict validation passes

## 4. Codex: Board

- [x] 4.1 Write `board/editing` and `board/evidence`; evidence in `coverage/board.md`
- [x] 4.2 Write `board/scene`, `board/relations` and `board/work-status`, same evidence rule
- [x] 4.3 Finish `coverage/board.md`: every section of `docs/board-format.md` and every architecture section assigned to this group has a row; strict validation passes

## 5. Gemini: web

- [x] 5.1 Write `web/shell`, `web/conversation` and `web/task-panel`; evidence in `coverage/web.md`
- [x] 5.2 Write `web/board` and `web/settings`, same evidence rule
- [x] 5.3 Finish `coverage/web.md`: every old section assigned to this group has a row; strict validation passes
- [ ] 5.4 Split the web requirements so each states one behaviour, with nothing lost and every row of `coverage/web.md` updated; strict validation passes

## 6. Claude: review, history and cleanup

- [ ] 6.1 Spot-check at least five requirements per spec against their evidence; every section of both old docs has a row in some coverage table; decide on each finding
- [ ] 6.2 Split `docs/archive/` and the record folders under `docs/` into dated archive entries; the `log.md` files together contain every line of the old progress log; `openspec validate --archived` passes
- [ ] 6.3 Create proposal-only changes for the Board UI (36.3) and for the Board publish recovery; both show in `openspec list`
- [ ] 6.4 Write `openspec/ideas.md` from the open items in `docs/roadmap.md`, `docs/prd.md` and `docs/board-vision.md`; it fits on one page
- [ ] 6.5 Move both old docs to `sources/` and remove the rest of `docs/` except `images/`; `git grep` finds no live link to a removed doc
- [ ] 6.6 Update `CLAUDE.md`, `AGENTS.md`, `openspec/config.yaml` and the Board's ignored paths for the new layout; no mention of the old docs as a source remains
- [ ] 6.7 Rerun the standing checks on `main`

## Workflow follow-up

- Archive this change, then check that all 23 specs are in `openspec list --specs`.
