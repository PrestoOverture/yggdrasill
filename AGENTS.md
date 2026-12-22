# Instructions for workers (Codex, Gemini)

Claude sends you one of two things: a **task group from an OpenSpec change** (implement it) or a **roundtable brief** (give your view on a decision).

For a task group, read everything in `openspec/changes/<name>/` first: `proposal.md` is the Goal Contract (Goal, Constraints, Success Conditions), `specs/` the behaviour to build, `design.md` the approach if there is one, `tasks.md` the checklist. Then read the current specs it modifies in `openspec/specs/`, and the `docs/architecture.md` sections it names. Where a spec and `docs/architecture.md` disagree, the spec wins. `docs/archive/` is history.

- Implement only your group. Tick its boxes in `tasks.md` as you finish them; leave the other groups alone.
- Don't create or archive changes, and don't edit `openspec/specs/` directly: archiving updates it.

## Ownership

- **Codex** — backend: `apps/server`, `packages/protocol`.
- **Gemini** — frontend: `apps/web`.

Stay inside your task's scope. Another worker may be running in parallel on the other side. Shared files (`packages/protocol/src/*`, the server route table, `apps/web/src/App.tsx`) may be edited **additively** only. If the frontend needs a protocol change, say so in your handoff instead of making it.

## Implementation rules

- If you must deviate from the change's specs or design, update them in the same change folder and say so in your handoff. For an area with no spec yet, update `docs/architecture.md` the same way.
- Bun 1.4 + TypeScript (strict, ESM). Use `bun test`. Keep web logic in pure functions under `apps/web/src/state` with unit tests.
- Never call real agent CLIs or the network in tests; use `apps/server/test/fixtures/fake-acp-agent.ts`.
- Security: server binds 127.0.0.1; token + Origin checks on every request; never return secret values; validate and `realpath` client-supplied paths.
- Commit your work with a clear message when done (one or a few commits). Do not push.

## Commands (repo root)

```
bun install
bun test
bun run typecheck
bun run build
bun run dev        # server + vite dev
```

## Handoff (task group)

End with four sections: **Changed Files**, **Validation** (commands run + results), **Success Conditions** (each ticked or not, with evidence), **Risks & Deviations**.

## Roundtable brief

Do not edit files. You are an equal seat; disagreeing with Claude or the other worker is expected.

- Round 1: **Position**, **Reasoning**, **Risks**, **What would change my mind**.
- Round 2 (you are shown every round-1 position): for each other seat, **Agree / Revise / Object** with reasons, then your final position.
