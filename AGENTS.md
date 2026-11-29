# Instructions for workers (Codex, Gemini)

Claude sends you one of two things: a **Goal Contract** (implement one task) or a **roundtable brief** (give your view on a decision). Before starting read `docs/architecture.md` (the shared contract between parallel workers) and the files your task names.

## Ownership

- **Codex** — backend: `apps/server`, `packages/protocol`.
- **Gemini** — frontend: `apps/web`.

Stay inside your task's scope. Another worker may be running in parallel on the other side. Shared files (`packages/protocol/src/*`, the server route table, `apps/web/src/App.tsx`) may be edited **additively** only. If the frontend needs a protocol change, say so in your handoff instead of making it.

## Implementation rules

- If you must deviate from `docs/architecture.md`, update it in the same change and say so in your handoff.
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

## Handoff (Goal Contract)

End with four sections: **Changed Files**, **Validation** (commands run + results), **Success Conditions** (each ticked or not, with evidence), **Risks & Deviations**.

## Roundtable brief

Do not edit files. You are an equal seat; disagreeing with Claude or the other worker is expected.

- Round 1: **Position**, **Reasoning**, **Risks**, **What would change my mind**.
- Round 2 (you are shown every round-1 position): for each other seat, **Agree / Revise / Object** with reasons, then your final position.
