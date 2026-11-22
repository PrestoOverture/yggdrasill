# Roadmap — Yggdrasill MVP

Claude is architect and reviewer; Codex (via c2c contracts, isolated worktrees, evidence-gated merge) and Gemini (via Antigravity, in a worktree Claude creates; Claude re-runs the checks and merges) implement. Parallel tasks touch disjoint directories; shared files (`packages/protocol`, server route table, web `App`) are edited additively.

## M1 — One window, many agents, one real card (Complete — Real Test PASS 2026-11-22)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 1.1 Scaffold: workspaces, protocol types, server skeleton (auth, store, WS replay), web skeleton | Codex | — | everything (first) |
| 1.2 ACP adapter, agent registry + detection, profiles, SessionManager, fake ACP agent | Codex | 1.1 | `apps/server/src/{agents,profiles,sessions}`, protocol additions |
| 1.3 Web chat mode: grid, session pane, new-session dialog, approvals inbox | Gemini | 1.1 | `apps/web` |
| 1.4 Board backend: board.json, local state, JUnit ingestion, bodyHash, statuses, since-last-seen, REST; this repo's own board | Codex | 1.1 | `apps/server/src/board`, `.yggdrasill/` |
| 1.5 Web board mode: toggle, L0/L1/L2, mark as read | Gemini | 1.3, 1.4 | `apps/web` |
| 1.6 Integration + e2e through WS with the fake agent | Codex | 1.2–1.5 | tests, glue |

Parallel window: 1.2 ∥ 1.3 ∥ 1.4, then 1.5, then 1.6.

**Real Test M1**: start the server, open the printed URL; create a Claude session and a Codex session on this repo side by side, prompt both, see streaming and an approval, cancel one; reload the page and see the history replayed; toggle to Board, run tests, click card → sample → test detail.

## M2 — Orchestration presets (Complete — Real Test PASS 2026-11-22, after fix 2.5)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 2.1 Built-in MCP server + stdio bridge + injection; board write tools | Codex | M1 | `apps/server/src/mcp` |
| 2.2 Protocol + API stubs for presets, runs, worktrees | Codex | M1 | protocol, routes |
| 2.3 Orchestration engine: worktrees, lead–workers, roundtable | Codex | 2.1, 2.2 | `apps/server/src/orchestration` |
| 2.4 Web: profile editor, preset picker / run launcher, lead–workers view (merge/discard), roundtable view | Gemini | 2.2 | `apps/web` |

Parallel window: 2.1 ∥ 2.2, then 2.3 ∥ 2.4.

**Real Test M2**: roundtable with Claude + Codex on a design question (2 rounds + synthesis); lead–workers with Claude as lead delegating one small change to Codex in a worktree, then merge from the UI.

## M3 — Board fills itself (Complete — Real Test PASS 2026-11-22)

| Task | Who | Depends on | Scope |
|---|---|---|---|
| 3.1 Board bootstrap & upkeep: "draft board" session using MCP tools, confirm/reject API, slot assignment, active (construction) signal, unlinked list | Codex | M2 | `apps/server/src/board` |
| 3.2 Web: draft review / confirm, construction pulse, unlinked list, zoom transitions, anchored "ask agent" | Gemini | 3.1 API (stubbed first) | `apps/web` |
| 3.3 e2e, README, polish | Codex | 3.1, 3.2 | — |

**Real Test M3**: on this repo, "draft board" produces unconfirmed cards; confirm them; make a commit touching one feature; reopen → only that card is marked changed; mark as read clears it.

## Later

Falsification via c2c, pipeline and best-of-N presets, MCP App packaging, desktop shell, token/usage dashboard, maintenance-cost and Wizard-of-Oz experiments (`board-vision.md`).
