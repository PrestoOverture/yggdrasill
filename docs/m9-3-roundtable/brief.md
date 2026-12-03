# Roundtable brief — deterministic gates vs agent organisation (M9.3 and what comes next)

Date: 2026-12-03. Seats: Claude, Codex, Gemini (equal). Read-only: do not edit any file.

## The person's question (their words, translated)

"Hidden test fails — can we force Land? I don't mind, force Land should be allowed, otherwise the Task is stuck. But are we drifting in the design? Maybe we should not build so many deterministic tests and instead hand more to the agents: get the organisation right, so that even when an agent drifts we can correct it, rather than giving it a deterministic if/else as we do now."

## Already decided by the person (inputs, not open)

- If hidden acceptance packages go ahead: run the isolation probe first; a failed hidden gate **may be overridden** at Land.
- There is no other repository to pilot on. A clone of this repo is fine. The person prefers to finish this project's features first, then use Yggdrasill on their machine to build other projects.
- Product rule (2026-11-27): trust the agent, minimal UI; no approval queues for agent output; the product's job is to let the person understand what agents did in the least time; interrupt the person only for what agents cannot resolve.

## Read

`docs/prd.md` (Principles), `docs/architecture.md` (Project conversation and Tasks (M8); Integration check boundary; Agent modes; Solid green and test gates (M9) and its subsections), `docs/roadmap.md` (M9, Next, Later), `docs/progress.md` (last ~80 lines), `docs/m9-roundtable/` (the earlier M9 decision), code under `apps/server/src` as needed.

## Questions

1. **Direction.** What should be enforced by code (deterministic checks and gates) and what should be left to agents (coordinator, workers, reviewers) and the person's steering? Is the current design drifting? For each existing mechanism (integration check in the confined boundary, conflict-marker check, existing-tests-modified flag, revert falsification / solid green, Verify, dependency blocker, watchdog, Land refusals), say: keep as a gate, keep as a signal only, or remove — with reasons.
2. **M9.3 hidden acceptance packages.** Continue as designed (probe first, overridable), reshape, defer or drop? If reshaped, into what, and what does it cost (runs per Task, complexity)?
3. **Organisational correction.** If agents are to catch and correct drift, which concrete mechanisms (e.g. a review step by another agent before Land, coordinator checks of the diff against the brief, rework loops, cross-provider review, roundtables for decisions) should Yggdrasill build? What does the person see, and what does it cost in tokens and time per Task?
4. **Before dogfooding on other projects.** Which features must this project have first? An ordered short list (consider roadmap "Next", the open small items in `progress.md`, approval-card noise, the Web Verify gaps now in tasks 15.10/15.11).
5. **Pilot.** How to test whatever you propose on a clone of this repo without the person's involvement: what to run, what counts as success.

## Constraints

- Shared files additive only; no network or real agent CLIs in tests.
- Integration checks run unreviewed candidate code: the confined boundary stays unless you argue otherwise with reasons.
- Cost matters: name the extra suite runs and agent turns each proposal adds per Task.

## Answer format

Markdown, at most ~800 words. One section per question, then "Recommendation" (short ordered list) and "Open for the person". Cite files and sections for claims about current code.
