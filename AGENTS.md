# Instructions for implementing agents (Codex, Gemini, others)

You implement one task at a time from a Goal Contract written by Claude (architect/reviewer). Before coding read `docs/architecture.md` (the shared contract between parallel workers) and the files your task names.

## Rules

- Stay inside your task's scope. Other agents work in parallel on other directories; shared files (`packages/protocol/src/*`, the server route table, `apps/web/src/App.tsx`) may be edited **additively** only.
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

## Handoff

End with four sections: **Changed Files**, **Validation** (commands run + results), **Success Conditions** (each ticked or not, with evidence), **Risks & Deviations**.
