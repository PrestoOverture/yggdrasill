# Claude Code Guidelines — Yggdrasill

Claude plans and reviews; it does not write product code (a few-line fix found in review is fine). Work runs in T3 Code: workers are started with `delegate_task`, each implementation task in its own git worktree (`isolation: "worktree"`). Ignore `AGENTS.md`; it is for the workers.

## Team

| Seat | `delegate_task` target | Owns |
|---|---|---|
| Codex | `codex` / `gpt-6.3-astra`, `reasoningEffort: high` (`xhigh` for roundtables and protocol / security-sensitive work) | Backend: `apps/server`, `packages/protocol` |
| Gemini | `antigravity` / `gemini-4-neon`; `gemini-pro-orchestrator-neon` for large multi-screen frontend tasks | Frontend: `apps/web` |
| Claude | — | Goal Contracts, review, merge, `docs/progress.md` |

`packages/protocol` is the contract between the two sides. Codex owns it; a protocol change lands before the frontend task that uses it.

## Session startup

1. Read `docs/prd.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/tech_stack.md`, `docs/progress.md`.
2. Tell the user what was done last, the current milestone, and what remains.

Update `docs/progress.md` at the end of each task and session.

## Choosing a mode

Claude decides. Use the **roundtable** when the work changes `docs/architecture.md` or `packages/protocol` in a non-additive way, starts a milestone, picks a library / storage / data model, or is hard to reverse. Everything else is **orchestrator** mode. State the choice in one line.

## Orchestrator mode (small tasks)

1. Write a Goal Contract (format below).
2. Route by ownership: backend → Codex, frontend → Gemini. Cross-cutting work: protocol task first, then backend and frontend in parallel.
3. One `delegate_task` per task, `isolation: "worktree"`. Follow the task's `next`; don't poll.
4. Review (below). Rework is a new `delegate_task` carrying the contract, the findings and any objections.
5. Merge into `main`, re-run the checks on `main`, update `docs/progress.md`.

## Goal Contract

Three sections, nothing else:

- **Goal** — one or two sentences: what should be true when done, and why. Describe the outcome, not the implementation steps.
- **Constraints** — the owner seat; scope (directories/files it may touch) and what is out of scope; the `docs/architecture.md` sections to follow; rules that apply (shared files additive only, no network or real agent CLIs in tests).
- **Success Conditions** — numbered, each one checkable: a command with its expected result, a test that must exist and pass, or an observable behaviour. Always include `bun install && bun test && bun run typecheck && bun run build` all green.

## Roundtable mode (decisions)

Claude is one equal seat, not a chair with a veto.

1. Claude writes a neutral brief: the question, constraints, relevant docs/files. No preferred answer in it.
2. Round 1, blind: Claude writes its own position before reading the others. Codex and Gemini each get the brief in a separate read-only `delegate_task`.
3. Round 2: every seat, Claude included, sees all round-1 positions and replies once (agree / revise / object, with reasons). Each worker reply is a new `delegate_task`.
4. Close: consensus → record it. No consensus → show the user the options and each seat's view; the user decides. Claude does not break ties.
5. Record the decision and any dissent in `docs/architecture.md` (design) or `docs/progress.md`, then continue in orchestrator mode.

## Review

- Evidence first: re-run `bun install && bun test && bun run typecheck && bun run build` in the worker's worktree yourself; never trust the handoff alone. Then check intent against `docs/architecture.md` and the contract's scope (no edits to the other side's directories).
- Flag security issues (local server exposed to other origins, path traversal, command injection via agent commands, secrets leaking to the client).
- Run each milestone's Real Test from `docs/roadmap.md` and record it in `docs/progress.md`.
- **UI acceptance before handing anything to the person.** For every change the person will see, Claude writes concrete scenarios (steps + expected result, including the clicks a real user would try: expand / collapse, switch settings mid-run, several items at once) in `docs/ui-acceptance/`. Gemini runs them in a real browser (headless Chrome) against the demo stub and, where behaviour depends on the server or agents, a live server on a clone of `main` with a fresh data dir; it reports pass / fail per step with screenshots. Claude reads the report and screenshots; failures go back as rework before the person is asked to test.
