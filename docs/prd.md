# Product Requirements — Yggdrasill (agent app)

## Problem

Agent orchestration (many agents, many windows, worktrees, PRs) is solved well enough by tools like T3 Code and Conductor. What is not solved is the developer's **attention cost**:

1. **Understanding what the agents did** takes long: agents answer in long prose, and every explanation (even a generated HTML page) is a new picture the human must learn again.
2. **Telling the agents what to do next** takes long: instructions are free text without a place to point at; delegation patterns (lead + workers, roundtable) must be described in prose every time.

## Solution

A local app, owned and changed freely by its author, that:

- runs **many agents in one window** (Claude, Codex, Gemini via Antigravity, and Chinese coding agents: Qwen Code, Kimi Code, MiMo Code, DeepSeek Harness, MiniMax Code, …) through one protocol layer (ACP);
- offers **orchestration modes as explicit presets** (solo, lead–workers, roundtable) instead of prose;
- has a **chat ⇄ picture toggle**: the picture is a persistent project board (feature cards in fixed positions, live samples bound to tests, fact / inference / hypothesis labelled) that zooms like a map — country (all features) → city (one feature) → street (one test).

Daily flow: open the app → look at the board (positions never move, so a glance shows what changed and what happened while away) → click into a card → down to a single test → jump back to chat anchored on that card.

## Users

The author, daily, on their own repos. Others later.

## MVP (M1–M3)

1. One window, many agent sessions, each with live status; approvals inbox; cancel; reconnect without losing events.
2. Agent × endpoint × model profiles (e.g. Claude Code + DeepSeek's Anthropic-compatible endpoint).
3. Presets: solo, lead–workers (workers in git worktrees, merge/discard), roundtable (read-only, K rounds, synthesizer).
4. Board: L0 map / L1 card / L2 test; "since you last looked"; agent drafts cards through validated tools, human confirms; test results bound to the commit they ran on.

Not in MVP: falsification / c2c evidence, pipeline and best-of-N presets, auto-merge, token dashboard, desktop shell, MCP Apps, cloud, mobile. See `board-vision.md` for the long-term board concept.

## Principles

- **Code draws, agents fill, code checks, humans confirm.** Agents never edit the picture; they call small schema-validated tools.
- **Facts only from scripts** (git, test runs). Agent-written items are inference until verified; the board shows the layer.
- **No solid green without falsification.** In the MVP a passing test shows as "passed, not falsified".
- **Local only.** Server binds 127.0.0.1, every client needs the per-launch token.

## Success Metrics (later)

Time to understand what agents did, and time to give the next instruction, compared with a chat-only workflow (`board-vision.md` → "怎么证明它有效").

## Relationship to c2c

c2c (`~/projects/c2c`) stays a separate project (contract + evidence MCP engine). Yggdrasill may later call it for evidence (falsification); nothing in the MVP depends on it.
