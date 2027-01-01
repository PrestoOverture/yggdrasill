# Claude Code Guidelines — Yggdrasill

Claude plans and reviews; it does not write product code (a few-line fix found in review is fine). Work runs in T3 Code: workers are started with `delegate_task`, each implementation task in its own git worktree (`isolation: "worktree"`). Ignore `AGENTS.md`; it is for the workers.

## Team

| Seat | `delegate_task` target | Owns |
|---|---|---|
| Codex | `codex` / `gpt-6.3-astra`, `reasoningEffort: high` (`xhigh` for roundtables and protocol / security-sensitive work) | Backend: `apps/server`, `packages/protocol` |
| Gemini | `antigravity` / `gemini-4-neon` for building; `gemini-4-carbon` for roundtables. Never the Orchestrator models | Frontend: `apps/web` |
| Claude | — | OpenSpec changes, review, merge, archive |

`packages/protocol` is the contract between the two sides. Codex owns it; a protocol change lands before the frontend task that uses it.

## Where things live (OpenSpec)

The project uses OpenSpec 2.4.2, installed globally (`npm install -g @fission-ai/openspec@2.4.2`). Upgrade only when the person agrees, then run `openspec update`. The workflow is our own schema, `openspec/schemas/yggdrasill`.

| What | Where |
|---|---|
| How the system behaves now | `openspec/specs/<area>/spec.md` |
| Work in progress | `openspec/changes/<name>/`: `proposal.md`, `specs/`, `design.md` (when needed), `tasks.md`, plus `roundtable/` and `acceptance/` when used |
| Finished work, back to the first day | `openspec/changes/archive/YYYY-MM-DD-<name>/`. Look things up there; don't read it at startup |
| Standing rules for every change | `openspec/config.yaml` |
| What comes next | Decided: a change with only a `proposal.md`, shown by `openspec list`. Not decided: `openspec/ideas.md`, one page |

Every area has a spec. If a spec and the code disagree, find out which is right and fix the other in a change. Don't start new docs, status or progress files; `docs/` holds only the README images.

## Session startup

1. Run `openspec list` and `openspec list --specs`; read the `proposal.md` and `tasks.md` of each open change. Read specs only when the work needs them.
2. Tell the user what was done last (newest archived change and `git log`), what is open, and what comes next.

At the end of a session, the open changes must match reality, so the next session can start from them.

## Choosing a mode

Claude decides. Use the **roundtable** when the work changes the architecture or `packages/protocol` in a non-additive way, starts a milestone, picks a library / storage / data model, or is hard to reverse. Everything else is **orchestrator** mode. State the choice in one line.

## Orchestrator mode (small tasks)

1. Create the change with the `openspec-propose` skill. `proposal.md` is a Goal Contract (below); `tasks.md` has one group per seat. Run `openspec validate <name> --strict`.
2. Commit the change to `main` before dispatching, so every worktree has it.
3. Route by ownership: backend → Codex, frontend → Gemini. Cross-cutting work: protocol group first, then backend and frontend in parallel.
4. One `delegate_task` per task group, `isolation: "worktree"`. The message names the change folder and the group ("Implement group 2 of `openspec/changes/<name>`"); it doesn't repeat the contract. Follow the task's `next`; don't poll.
5. Review (below). Rework is a new `delegate_task` naming the change and group, with the findings and any objections.
6. Merge into `main` and re-run the checks on `main`.
7. When every group is merged and acceptance has passed: tick the last group, run `openspec archive <name> --yes`, check the updated specs, commit. Its "must have a Why section" warning is expected: our proposal uses Goal instead.

A few-line fix with no change in behaviour needs no OpenSpec change.

## Goal Contract

The way every problem is defined. It is the format of `proposal.md`:

- **Goal** — one or two sentences: what should be true when done, and why. Describe the outcome, not the implementation steps.
- **Constraints** — the owner seat; scope (directories/files it may touch) and what is out of scope; the specs to follow; rules specific to this change.
- **Success Conditions** — numbered, each one checkable: a command with its expected result, a test that must exist and pass, or an observable behaviour. Lasting behaviour goes in the change's `specs/` as requirements with scenarios.

OpenSpec adds one section, **Capabilities**: which specs the change adds or modifies. A change with no change in behaviour sets `skip_specs: true` in its `.openspec.yaml`. The standing checks (`bun install && bun test && bun run typecheck && bun run build`, all green) come from `openspec/config.yaml` and always apply.

## Roundtable mode (decisions)

Claude is one equal seat, not a chair with a veto.

1. Claude creates the change and writes a neutral brief in its `roundtable/` folder: the question, constraints, relevant docs/files. No preferred answer in it.
2. Round 1, blind: Claude writes its own position before reading the others. Codex and Gemini each get the brief in a separate read-only `delegate_task`.
3. Round 2: every seat, Claude included, sees all round-1 positions and replies once (agree / revise / object, with reasons). Each worker reply is a new `delegate_task`.
4. Close: consensus → record it. No consensus → show the user the options and each seat's view; the user decides. Claude does not break ties.
5. Record the decision, the alternatives and any dissent in the change's `design.md`, then write its specs and tasks and continue in orchestrator mode.

## Review

- Evidence first: re-run `bun install && bun test && bun run typecheck && bun run build` in the worker's worktree yourself; never trust the handoff alone. Then check intent against the change's specs and design, and its scope against the proposal (no edits to the other side's directories).
- Flag security issues (local server exposed to other origins, path traversal, command injection via agent commands, secrets leaking to the client).
- Work that needs a live check with real agents has it as a Success Condition. Claude runs it and records the result in the change's `acceptance/` folder.
- **UI acceptance before handing anything to the person.** For every change the person will see, Claude writes concrete scenarios (steps + expected result, including the clicks a real user would try: expand / collapse, switch settings mid-run, several items at once) in the change's `acceptance/` folder. Gemini runs them in a real browser (headless Chrome) against the demo stub and, where behaviour depends on the server or agents, a live server on a clone of `main` with a fresh data dir, started with `YGG_NO_FOLDER_PICKER=1` so no folder window opens on the person's screen and `YGG_WORKTREE_DIR` inside the run's folder so its checkouts go with it; it reports pass / fail per step with screenshots. Claude reads the report and screenshots; failures go back as rework before the person is asked to test.

## Cleaning up

What a change, an acceptance run or a dogfood run leaves behind is deleted as soon as it is no longer needed, without waiting for the person to ask. At the latest it is gone when the change is archived; check at the end of a session.

- **Worktrees:** once a worker's branch is merged and no rework is expected, `git worktree remove` it and `git branch -d` its branch.
- **Acceptance and dogfood runs:** first commit what is worth keeping (report, notes, the screenshots it cites) to the change's folder. Then delete the run's folder with its project, data dir, browser profile and app clone, stop its server and browser, and delete its T3 project.
- **Session logs:** delete the folders in `~/.claude/projects` that belong to removed worktrees and runs. Never delete the one of this repository: it holds the memory.

Before deleting, look: no uncommitted or unmerged work, no report that exists only there, nothing still running. If one of these holds, or something wasn't made by this project's work, keep it and tell the person. `~/projects/conduit` stays; it is the starting project for dogfood runs.
