# Progress — Yggdrasill

## 2026-11-22 — project started

- Direction set with the user in the c2c session (three-way discussion Claude / Codex / Gemini): own app from scratch, separate from c2c; MVP = many agents in one window + orchestration presets + chat ⇄ board toggle. The user delegated all M1–M3 decisions to Claude and left.
- Repo initialised; Yggdrasill concept PRD moved to `docs/board-vision.md`; new `prd.md`, `architecture.md`, `roadmap.md`, `tech_stack.md`, `AGENTS.md`, `CLAUDE.md` written.
- Environment: bun 1.4.0, node 24.6; installed agent CLIs: claude 2.1.330, codex 0.171.0, opencode 1.15.5, gemini 0.42.0 (individual accounts not served). Antigravity CLI not on PATH (`~/.antigravity/antigravity/bin/agy` is a broken symlink). Qwen / Kimi / MiMo / DeepSeek / MiniMax CLIs not installed → covered by the registry and fake-agent tests only.

## Task log

| Task | Worker / job | Result |
|---|---|---|
| 1.1 Scaffold | Codex `e6189b53` (92k tok) | evidence passed (6 tests); falsification n/a (empty base); merged `5002765` |
| 1.3 Web chat mode | Gemini (worktree `gemini/t13`) | Claude re-ran install/test/typecheck/build (19 tests); 2 mutations caught; merged `b16e37f` |
| 1.4 Board backend | Codex `e41b8f0a` (103k) + rework `a1af2399` (23k) | evidence passed, falsified; review found older-clean-run → untested (should carry over); fixed in rework; merged `c50c94c` |
| 1.2 Agents/sessions | Codex `2088d905` | running |
| 1.5 Web board mode | Gemini (worktree `gemini/t15`) | running |
