# Tech Stack

| Area | Choice | Notes |
|---|---|---|
| Runtime | Bun 1.4 (TypeScript, ESM) | `bun install`, `bun test`, workspaces |
| Server | Bun HTTP + WebSocket (`Bun.serve`) | binds 127.0.0.1 only |
| Storage | `bun:sqlite` | event store, sessions, profiles metadata, cursors |
| Agent protocol | ACP via `@agentclientprotocol/sdk` | stdio JSON-RPC to each agent CLI |
| Built-in tools for agents | `@modelcontextprotocol/sdk` (M2) | streamable HTTP on localhost + stdio bridge |
| Web | React 19 + Vite | `apps/web`, built assets served by the server |
| Validation | `zod` | shared schemas in `packages/protocol` |
| Tests | `bun test` everywhere; web logic tested as pure reducers / view-model functions (happy-dom only if needed) |
| Typecheck | `bunx tsc -b` (project references) or per-package `tsc --noEmit` |

Commands (root): `bun install`, `bun test`, `bun run typecheck`, `bun run build`, `bun run dev`.
