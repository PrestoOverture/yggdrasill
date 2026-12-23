# Gemini, round 2

- **Renderer — Agree** (unanimous with Claude R2 & Codex R1): exact-pinned `marked` (lexer-only, never `marked.parse()`) + a pure token normalizer under `apps/web/src/state` and an allowlisted React renderer. Measure the production gzip delta on adoption, and decode `marked`'s 5 HTML-escaped entities in token fields so code spans like `Array<T>` do not double-escape.
- **Scope — Revise (partial)**:
  - **Agree**: render coordinator and worker/subagent replies; keep person messages, question cards (`pre-line`), History, tool output, diffs, and errors literal.
  - **`agent_thought` — Revise** toward Claude & Codex: keep literal. Thoughts sit collapsed in `.thought-block`, are often fragmented, and staying literal keeps them quiet while avoiding hidden-stream re-parsing.
  - **`workItem.brief` & `taskMessages` — Agree with Claude R2 / Object to Codex R1**: render `workItem.brief` and coordinator-authored `taskMessages` (`msg.source !== "user"`, keeping user task messages literal). Both are coordinator prose read by the human in TaskPanel.tsx:544-592; leaving them raw reproduces the same legibility problem.
- **Link rule — Revise**:
  - **Agree** with Codex R1 & Claude R2 on rejecting local/private/link-local hosts (`localhost`, loopback, `*.local`, private IP ranges), credentialed URLs, relative/`//`, `file:`, `javascript:`, and `data:`; keeping links inert while streaming (prevents clicking truncated URLs); `target="_blank" rel="noopener noreferrer"`; parsed hostname in `title`; and images as inert `[Image: alt]`.
  - **Object** to Codex R1's HTTPS-only rule; **Agree** with Claude R2 on allowing external `https:`, `http:`, and `mailto:`.
- **Streaming — Agree**: live-parse with `React.memo`, no heuristic auto-repair, `.stream-caret` outside the parsed tree, preserve formatting on disconnect/interrupt, one-shot parity on completion, and reset `white-space: normal` on the markdown root.
- **Size ceiling — Agree** (with Claude R2): fall back to literal plain text above 64 KiB to bound worst-case parse time on uncapped replies.
- **Copy Markdown — Revise** toward Claude R2: defer the button to a follow-up rather than v1; native selection copies cleanly now and raw text remains in state.
- **Tests — Agree** on the union: pure URL-policy/normalizer unit tests and `renderToStaticMarkup` view tests covering raw HTML/XSS, entity-encoded and mixed-case scheme bypasses, local/private/credentialed URLs, inert streaming links, no `<img>`, `Array<T>` code spans, GFM tables/task lists, split-chunk streaming parity, 64 KiB fallback + timing bound, literal-surface invariants, plus a manual narrow-pane scroll/selection check.

**Final position:** Ship exact-pinned `marked` lexer + allowlisted React renderer for coordinator replies, worker/subagent replies, `workItem.brief`, and coordinator `taskMessages`; keep `agent_thought` and all other surfaces literal; enforce the non-local `http(s)`/`mailto` + inert-while-streaming link policy, 64 KiB plain-text ceiling, and union test suite; defer Copy Markdown and CSP to follow-ups.
