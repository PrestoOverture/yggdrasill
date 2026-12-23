# Roadmap — what comes next

One page, no history. Work in progress: `openspec list`. Finished work: `openspec/changes/archive/`. Before 2026-12-22: `docs/archive/`.

## Next

1. **36.3 Board UI for the Board truth roundtable** (Gemini). The first OpenSpec change. The decision is in `docs/board-truth-roundtable/decision.md`; the server fields are on `main` (36.1, 36.2).
   - Board sync badge: pending with "Commit to <branch>", diverged with the choices.
   - Pills that count features and highlight them; "N Tasks merged" as its own line.
   - "No decisions pending" with the clickable factual line.
   - The three check-health states with one-click fixes; unbound tests.
   - Its UI acceptance run also covers the 35.x UI, which has had no live run yet.
2. **Recovery journal for `commit_board`:** a kill between preparing the checkout and advancing the branch has no recovery record today.
3. **Dogfood Board mode** on real work. Decide from use whether pre-dispatch coordinator proposals are worth adding, and whether moot coordinator questions need a Dismiss control.
4. **A second project for daily use**, chosen with the person after the RealWorld warm-up. Candidates are in `docs/archive/roadmap.md` → Next, 3b.
5. **Other agents live** (last): once the person has signed in to them, live-prompt Qwen, Kimi, MiniMax, OpenCode, MiMo and DeepSeek through Yggdrasill.

## Later

- Falsification via c2c, pipeline and best-of-N presets, MCP App packaging, desktop shell, token dashboard, maintenance-cost and Wizard-of-Oz experiments (`docs/board-vision.md`).
- Acceptance Docker on the person's VPS over SSH, if local disk gets tight.
