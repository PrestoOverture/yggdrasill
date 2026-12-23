# M9 roundtable brief — what to take from c2c, and how Yggdrasill earns solid green

Date: 2026-12-03. Seats: Claude, Codex, Gemini (equal). Read-only: do not edit any file in either repository.

## Context

- Yggdrasill (`~/projects/yggdrasill`) is meant to replace c2c for **every ACP agent**, not only Claude Code + Codex. c2c (`~/projects/c2c`, npm `claude2codex` 0.5.0) stays a separate repository and a lab for automated-testing experiments; Yggdrasill takes over what is proven there. Code may be copied and adapted (same author, both Bun + TypeScript), but nothing in Yggdrasill may depend on c2c at runtime, and Yggdrasill does not call c2c's MCP tools.
- The person asked to bring over c2c's essentials: (1) the dependency queue (A and C start together, B after A), (2) stall detection, (3) its low-level safety mechanisms, (4) the automated testing built in c2c Phases 6–7b.
- Roadmap Next 5 in Yggdrasill: "Falsification integration (solid green)". The Board today has no solid green: a passing bound test shows `passed_unfalsified` (dashed green), per the PRD principle "No solid green without falsification".

## Read

Yggdrasill: `docs/prd.md`, `docs/architecture.md` (Board → sample status; Project conversation and Tasks (M8); M8 server implementation; integration and Land; Integration check boundary; 12.2; 12.4; host check 13.1; Agent modes, commands and network), `docs/roadmap.md`, `docs/progress.md` (last ~150 lines), code under `apps/server/src` and `packages/protocol/src` as needed.

c2c: `README.md` ("Hidden Acceptance Tests"), `docs/architecture.md` (§3 Job Manager incl. queue/depends_on/stall, §6 Evidence incl. change flags and falsification, §7 Outcome Log, §8 Isolation/merge, §8b Acceptance Package), `docs/acceptance-design.md`, `docs/progress.md` (top entries: probe granularity round, Q3 folded into Q2, Experiments C and D results), code under `mcp/src`.

## Questions

1. **Inventory.** For each of the person's four items, and anything else in c2c: does Yggdrasill M8 already have an equivalent (name the section/code), is c2c's version better in a way that matters, or is it missing? Which pieces are worth porting, which not, and why?
2. **What does "falsified" mean for a Board sample**, i.e. what evidence turns dashed green into solid green (`passed_verified`)? Candidates include, not exclusively: (a) c2c-style whole-change falsification (production changes reverted, test changes kept, the test must then fail); (b) a hidden acceptance package written before dispatch by the author (the coordinator), whose `new` tests fail on base and pass on the candidate; (c) per-hunk probe `proven`; (d) a Yggdrasill-native revert check on the integration candidate. Is a sample-level verdict even the right unit?
3. **Where the evidence comes from and where it is stored**: produced inside Yggdrasill's integration check / Land flow, a separate step, or on demand; persisted where (SQLite, `state.json`, `board.json`)?
4. **Mapping test identity**: how evidence keyed by test names (JUnit, or an acceptance package's `results.jsonl`) maps to Board samples (`file` + full `name`, `bodyHash`), including tests that are not bound to any sample and hidden tests that must not be visible to workers.
5. **Decay**: when does solid green drop back (new commits touching the feature paths or test file, bodyHash change, a later run failing, a moved base)? Relation to the existing `stale` rules.
6. **Changes without a gated Task** (hand-written commits, work from agents outside Yggdrasill, Tasks from adapters that cannot be gated): what do their samples show, and can solid green be earned afterwards?
7. **Hidden acceptance packages in Yggdrasill**, if adopted: who writes them (c2c's Experiment D decided "the contract author"), how they are kept from the worker (c2c uses a Docker volume; Yggdrasill already has a Seatbelt read-deny boundary on worker processes and confined integration checks), how the coordinator authors and revises them, and whether Docker is required.
8. **Order and scope**: a milestone (M9) plan split into tasks by owner (Codex: `apps/server`, `packages/protocol`; Gemini: `apps/web`), with what is first and what is deferred. Name what must be decided by the person.

## Constraints

- Shared files additive only; no network or real agent CLIs in tests.
- Integration checks run unreviewed candidate code: keep the confined boundary and the test-phase network deny.
- Hidden tests and their names must never reach a worker's prompt, worktree or readable paths.
- Cost matters: every extra run of the suite costs minutes; say how many runs each proposal adds per Task.

## Answer format

Markdown, at most ~900 words. One section per question (short where you have little to add), then "Recommendation" (a short ordered list) and "Open for the person". Cite files and sections for claims about current code.
