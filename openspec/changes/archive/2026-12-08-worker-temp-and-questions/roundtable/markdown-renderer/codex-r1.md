# Codex, round 1

## Position

Use **Marked's lexer with a small, allowlisted React renderer**. Share one reply component between coordinator replies in Conversation and worker replies in Task Thread, including replies from nested subagents. Keep person messages, thoughts, question cards, History events, and coordinator instructions routed into Tasks literal. Question cards retain their existing line breaks.

## Reasoning

1. **Renderer.** Marked handles Markdown grammar and GFM tokenization. The React layer maps supported tokens to known elements and emits raw HTML and unsupported tokens as text. This keeps the rendering policy small enough to audit. Marked is absent from the current lockfile, so measure the production gzip delta and confirm the resolved runtime dependency tree before adoption.

2. **Features and links.** Enable emphasis, lists, blockquotes, headings, inline and fenced code, GFM tables, strikethrough, task lists with disabled checkboxes, and autolink recognition. Show image alt text without fetching the image. Keep raw HTML visible as escaped text. On completed replies, make absolute HTTPS links to external DNS hostnames clickable. Leave file links, relative URLs, unsafe schemes, credential-bearing URLs, and obvious local destinations as text. Show the parsed hostname on hover and keyboard focus. Open links in a new tab with `noopener noreferrer`, and avoid prefetching.

3. **Streaming.** Parse the latest accumulated message on each visible update and memoize unchanged replies. An open fence renders as code through the current end of the message. A partial table starts as text and becomes a table once its delimiter row parses. Keep the streaming caret outside the Markdown content and make links inert until completion. After disconnect or interruption, preserve the formatting of the text already received. Final output should match rendering the same text in one shot.

4. **Testing.** Use `bun test` with pure URL-policy tests and `renderToStaticMarkup` for the shared renderer and both view integrations. Cover expected element structure, literal surfaces, raw HTML, entity-encoded and mixed-case unsafe URLs, local and relative targets, and absence of image-loading elements or attributes. Stream fixtures should split fences, table delimiters, links, and HTML across chunks and verify final output parity. A manual narrow-pane check should cover selection, keyboard focus, horizontal scrolling, and scroll position during live updates.

## Risks

Reparsing long replies can raise CPU use or disrupt selection as Markdown structure changes. Start with memoization and measure a long streamed reply. Wrap prose and give code and tables their own horizontal scroll containers. Preserve the original source for a **Copy Markdown** action so exact-source copying remains available. Hostname filters catch obvious local targets, while DNS and redirects can still change where a click lands.

## What would change my mind

I'd choose a direct-to-React library if a local build showed a comparable footprint, equivalent control over HTML and navigation, and materially less custom rendering code. I'd coalesce stream updates if profiling showed typing or scrolling lag.
