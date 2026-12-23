# Roundtable brief: can the person tell what is happening? (2026-12-13)

## Question

The person ran the RealWorld warm-up (roadmap Next 3a) for the first time and reported that the two main views are hard to read. How should the project **conversation** and the **Board** change so the person can see at a glance what is happening, what needs them, and what is done, while details stay one click away?

The person's own words (translated, Chinese original in the chat):

**Conversation** (screenshot `conversation.png`)
- "The conversation main panel is creative, but too busy. Even worse than plain Claude Code or Codex, whose information is simpler to read."
- "So many cards and then a pile of text; it makes my head spin. Complex information must not sit in the main panel. Put it somewhere you open if you want to read it."
- "I don't understand #1, #2. Why not give every Task a name, so they are easy to tell apart?"
- "I can't follow the work while it happens. It doesn't look live: nothing shows that something is working, that something is stuck and needs a person, or that it simply stopped."
- "Maybe replace the cards with something like inline HTML (compact visual summaries) instead of paragraphs, and show details only when clicked."

**Board** (screenshot `board.png`, Graph view)
- "The ideas are good, but I can't tell: (1) what is being worked on now; (2) what is planned next; (3) what is done; (4) what is done but has problems; (5) what is done and proven correct."
- "The person must know this in real time. I know some things were being worked on, but the Board did not show it. Maybe make those parts pulse / blink, and highlight them."

The person added: if there is a simple solution, do it; if not, discuss with GPT and Gemini.

**The person's design principle (added during the brief, applies to every answer):** "We must not stray far from the mainstream way of working. If a new concept creates a way of working with AI that is very different from what people know, the learning cost goes up and in the end few people use it. Our approach is new, but keep it minimal. What the person sees passively must be the simplest possible; whoever wants to dig deeper clicks a card or something similar to see the complex part." Reference points the person named: plain Claude Code and Codex, whose output is simpler to read.

## What exists today (read these)

- `docs/architecture.md`
  - "Project conversation and Tasks (M8)": conversation, server-posted fact cards (`task_created`, `task_routed`, `task_worker_finished`, `task_rebuilding`, `task_ready`, `task_failed`, `task_stalled`, `task_base_behind`, `task_landed`, approval, question), Task states, watchdog, shell layout.
  - "Board (`apps/server/src/board`)", "Solid green and test gates (M9)", "Board mode (M12)": Board filters (Failed, Stale, Untested, Verified, Unfalsified, Changed, Active, Unmapped), attention lens, `active`, "Upcoming" quiet marker, needs-you glyph, L0 / L1 rails, M8 section of `BoardScene`.
- `docs/prd.md` (the product promise), `docs/progress.md` (history of these decisions).
- `packages/protocol/src/project-conversation.ts` (card shapes), `packages/protocol/src/work-items.ts` (Task: has `number` and `title`), Board scene schemas in `packages/protocol/src`.
- Web: `apps/web/src/views/ConversationView.tsx`, `ConversationCardView.tsx`, `M8DecisionControls.tsx`, `TaskPanel.tsx`, `BoardView.tsx`, `BoardGraph.tsx`, `BoardNodeContent.tsx`, `BoardM8Cards.tsx`, `BoardRelationRail.tsx`, `Sidebar.tsx`.
- In the screenshot, the failed card's message ("Merge conflicts with main at … Read each listed file's target version with git show … Conflicting files: bun.lock") is the text written for the *worker*, shown verbatim to the person. The coordinator approval card shows a raw multi-command shell line.

## Constraints

- `packages/protocol` changes must be additive unless the roundtable explicitly decides otherwise (then protocol lands first, Codex owns it). Frontend is Gemini's (`apps/web`), backend Codex's.
- Map nodes stay signal-only (M12): no buttons or inputs inside node rects; rects never move.
- Server-owned facts (Task state, evidence) stay server-owned; the web does not derive truth on its own.
- Accessibility: motion must respect `prefers-reduced-motion`; state cannot rely on colour alone.
- EN + ZH UI strings.
- Keep it buildable in a few tasks; say what is v1 and what is later.

## Please answer

1. **Conversation:** what does the main panel show for a Task over its life (created → working → needs you → ready → merged / failed)? One live row per Task that updates in place, a transcript of events, or something else? What goes behind a click (Task panel, expandable row, other)? How are approval and question decisions shown so they are unmistakable but compact?
2. **Task names:** where does a short human name come from (the existing `title`, coordinator-supplied, generated), how long, and does `#n` stay anywhere?
3. **Live state:** which states must be visible at a glance (working, needs you, stuck / stalled, stopped, failed, ready, merged), how are they shown (motion, colour, icon, text), and what server facts are missing for them, if any?
4. **Person-facing text:** how do worker-facing messages (like the merge-conflict instruction) and raw commands become person-facing summaries? Server-written short summary fields, web-side templates, or both?
5. **Board:** a status model that answers the person's five questions (working now, planned next, done, done with problems, done and proven correct). How does it map onto today's filters and evidence states (Failed, Stale, Untested, Verified, Unfalsified, Changed, Active, Unmapped, Upcoming)? What shows on a node (pulse for working, etc.), what the legend / filter row looks like, and whether today's filter names stay.
6. **"Inline HTML" idea:** the person suggested compact visual summaries instead of paragraphs. Is that a rendering technique (server/agent-produced HTML) or a design direction (compact visual components)? Any security implications if agent-produced HTML were rendered?
7. **Order and owners:** protocol / server / web tasks, v1 vs later, and how to verify (Real Test with the RealWorld project).
