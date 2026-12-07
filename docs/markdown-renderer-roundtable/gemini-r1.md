# Gemini, round 1

## Position

1. **Renderer — `marked` (lexer-only) + small React token renderer**: Add `marked` (1 package, zero dependencies, ~13 kB gzipped, built-in types and GFM) and call only `marked.lexer()`. Map its token tree to React elements via a pure normalizer in `apps/web/src/state/markdown.ts` and a thin component in `apps/web/src/views/MarkdownText.tsx`. Never call `marked.parse()`, never use `dangerouslySetInnerHTML`, and avoid HTML sanitizers.
2. **Scope — Agent prose renders markdown; user input, cards, and audit logs stay literal**:
   - **Render markdown**: coordinator replies (ConversationView.tsx:483), worker/subagent `agent_message` (TaskPanel.tsx:180), coordinator-sourced `taskMessages` (TaskPanel.tsx:592), and `agent_thought` (TaskPanel.tsx:189).
   - **Stay literal**: user messages (ConversationView.tsx:437, TaskPanel.tsx:173), `HistoryView` (HistoryView.tsx:91), question cards (ConversationCardView.tsx:662, keeping 19.6's `pre-line` literal text and matching BoardM8Cards.tsx), tool output, diffs, and errors.
3. **Feature set & links**:
   - **On**: paragraphs, scaled-down `h1`–`h6`, bold/italic/strikethrough, nested lists, disabled read-only GFM task-list checkboxes, blockquotes, horizontal rules, inline code, fenced code blocks (`overflow-x: auto`, language label, no syntax highlighter in v1), GFM tables inside an `overflow-x: auto` wrapper, and GFM autolinks.
   - **Off**: **Raw HTML** renders as literal escaped text (visible when discussing HTML/JSX, never DOM HTML). **Images** (`![alt](src)`) do not render `<img>` (prevents untrusted auto-GET exfiltration/SSRF on a local app); render as inert `[Image: alt]` text.
   - **Links**: Strict allowlist (`http:`, `https:`, `mailto:` only). Reject `javascript:`, `data:`, `vbscript:`, `file:`, relative paths (`/api/...`), and `//` protocol-relative URLs, rendering them as inert text. Allowed `http(s)` links use `target="_blank" rel="noopener noreferrer"` and `title={href}`.
4. **Streaming**: Render markdown live with no heuristic auto-closing. `marked.lexer()` already treats an unclosed code fence as a code block to EOF and renders half-tables as plain text until the delimiter row arrives. Wrap `MarkdownText` in `React.memo` so finalized entries never re-parse, and render `.stream-caret` as a trailing sibling outside the parsed text.
5. **Testing**: Pure unit tests in `apps/web/src/state/markdown.test.ts` covering raw HTML/XSS payloads, scheme-bypass vectors, disabled images, GFM tables/lists/task lists, unclosed streaming fragments, HTML-like code spans (`Array<T>`), and a 64 KiB pathological-input timing bound—plus `renderToStaticMarkup` tests verifying markdown vs. literal surfaces.

## Reasoning

- `react-markdown` + `remark-gfm` pulls ~60–90 transitive packages into a 3-dependency app. An in-house parser avoids deps but chronically breaks on nested lists, fenced-code-in-lists, and escaped table pipes that agents routinely emit. Lexer-only `marked` delivers CommonMark+GFM at a 1-package, zero-dep footprint and renders purely through React, so `bun test` + `renderToStaticMarkup` exercises the real rendering path with no DOM sanitizer.
- Literal user messages preserve pasted logs and globs (`*foo*`, `a_b_c`); literal `HistoryView` rows preserve its inline flex audit layout and raw event fidelity.

## Risks

- **`marked` lexer entity-escaping quirk**: `marked`'s lexer HTML-escapes `< > & " '` in fields like `codespan.text`, which would double-escape in React (`Array&lt;T&gt;`) unless the normalizer decodes those 5 entities (or reads raw spans) and tests `Array<T>` directly.
- **Large / pathological replies**: Agent replies are not capped like user prompts (`MAX_MESSAGE_TEXT_LENGTH`); mitigate with a size ceiling that falls back to plain text and a timing test.
- **Scroll jitter during streaming**: Half-tables snapping into `<table>` shift height; preserve `stickToBottomRef` behavior in `ConversationView`.

## What the question misses

- **CSS `white-space: pre-wrap` inheritance**: styles.css:743 sets `white-space: pre-wrap` on `.msg`; the markdown root must reset `white-space: normal` (keeping `pre` inside `<pre><code>`).
- **Additional agent surfaces**: `workItem.brief` (TaskPanel.tsx:544) and coordinator `taskMessages` (TaskPanel.tsx:592) also carry coordinator prose.
- **No server CSP**: `apps/server` sends no `Content-Security-Policy`; adding one later provides defense in depth alongside React-native rendering.

## What would change my mind

- If `marked`'s lexer escaping quirks prove brittle across nested tokens, I would switch to `markdown-it` (`parse()` tokens → React; ~5 small deps, clean unescaped token content).
- If live checks show agents regularly using formatting in question cards, I would enable inline-only (or compact) markdown in both `ConversationCardView` and `BoardM8Cards`.
