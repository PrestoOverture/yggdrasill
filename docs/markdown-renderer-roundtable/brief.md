# Roundtable brief: rendering agent markdown in the web app (2026-12-07)

## Question

Agent replies (the project coordinator in `ConversationView`, Task workers in `TaskPanel`) are shown as plain text today, so `**bold**`, lists, tables and fenced code appear as raw markdown (live-check finding q2, 2026-12-07). How should the web app render agent markdown?

Decide:
1. **Renderer**: which library (or none / in-house), and why.
2. **Scope**: which surfaces render markdown (coordinator replies, worker replies, thoughts, question-card text, history events, person messages) and which stay literal.
3. **Feature set**: which markdown features are on (GFM tables, task lists, strikethrough, autolinks, fenced code, headings, images, raw HTML) and how links behave.
4. **Streaming**: replies arrive in chunks; how partial markdown (an open code fence, a half table) is shown.
5. **Testing**: what tests prove it is safe and correct.

## Constraints

- Raw HTML in agent text must never reach the DOM as HTML (user decision, roadmap Next). Agent text is untrusted: it can quote repository content, web pages and tool output.
- The web app is React 19 + Vite 7, built with Bun. Runtime dependencies today: only `react`, `react-dom`, `@ygg/protocol`. Bundle size and dependency count matter; every added package is a supply-chain surface.
- The app is local (served by the local server on loopback, authenticated); links in agent text may point anywhere, including `file:`, `javascript:` and local URLs.
- Tests run under `bun test` with no network and no browser (React rendered to string / test DOM, see `apps/web/src/state/*.test.tsx`).
- Copy/selection of reply text must keep working; long code and wide tables must not break the conversation layout.
- Ownership: `apps/web` is Gemini's (frontend). No protocol change is expected.

## Relevant files

- `apps/web/src/views/ConversationView.tsx` (~L437, L483: `message.text`)
- `apps/web/src/views/TaskPanel.tsx` (~L173–189, L592)
- `apps/web/src/views/HistoryView.tsx` (~L91)
- `apps/web/src/views/ConversationCardView.tsx` (question cards; 19.6 made their text `white-space: pre-line`, literal)
- `apps/web/package.json`, `docs/tech_stack.md`, `docs/architecture.md`

## Output

Round 1 (blind): your position on 1–5 with reasons, the main risks, and anything you think the question misses. Keep it under ~600 words. Do not edit any file.
