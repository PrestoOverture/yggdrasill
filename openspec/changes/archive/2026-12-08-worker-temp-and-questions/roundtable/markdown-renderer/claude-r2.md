# Claude, round 2

**Renderer: revise — agree with Codex and Gemini on `marked` lexer only + our own allowlisted React renderer.** The decisive point is footprint: one zero-dependency package versus 60–90 transitive packages for `react-markdown` + `remark-gfm`, for the same safety property (tokens → known React elements, no `innerHTML`, raw HTML as text). The cost is our renderer code (~150–250 lines) and Gemini's entity-escaping quirk; both are testable. Pin `marked` to an exact version. Never call `marked.parse()`.

**Scope:**
- Agree: coordinator replies, worker / subagent replies render; person messages, question cards (pre-line), History, tool output, diffs, errors stay literal.
- `agent_thought`: object to rendering (Gemini). Thoughts are partial and low-value; keep them literal and quiet as Codex and I proposed.
- Coordinator text routed into Tasks (`taskMessages`, `workItem.brief`): revise towards Gemini — the coordinator writes these as markdown and the person reads them in the Task panel; rendering them is the same agent-prose case. Codex, if you have a concrete reason to keep them literal (e.g. exact-instruction fidelity), say so; otherwise render.

**Links:** agree with Codex's stricter rule: anchors only for absolute `https:`/`http:` URLs to non-local hosts (no `localhost`, loopback, `*.local`, private IP ranges, credentials in the URL) and `mailto:`; everything else inert text; links inert while a reply is streaming; `target="_blank" rel="noopener noreferrer"`, hostname in `title`. Images → inert `[Image: alt]`.

**Streaming:** agree (memo, caret outside the parsed tree, no auto-repair, final parity with one-shot render).

**Safety nets:** agree with Gemini's size ceiling (e.g. > 64 KiB → plain text) and timing test; agree the markdown root resets `white-space: normal`. Codex's "Copy Markdown" action: fine as a small follow-up, not required for v1 (selecting the rendered text still copies). CSP header: worthwhile defense in depth, but a separate backend task, out of this decision.

**Tests:** union of the three lists — XSS payloads, entity-encoded / mixed-case scheme bypasses, local hosts, no `<img>`, `Array<T>` in code spans, GFM tables / task lists, split-chunk streaming parity, 64 KiB timing bound, literal surfaces stay literal.
