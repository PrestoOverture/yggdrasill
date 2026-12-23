# Roundtable brief — M11: solid green from hidden acceptance packages

Date: 2026-12-04. Seats: Claude, Codex, Gemini (equal). Read-only: do not edit any file. Do not read other files in `docs/m11-roundtable/` besides this brief.

## Why

The person corrected the meaning of falsification (2026-12-04). Today's solid green (M9.2) comes from the revert run: the production change is removed and the implementer's own tests must fail by assertion. The person says that is the wrong basis. c2c Experiment A showed that signal adds little alone, because tests and code can be wrong the same way. Falsification is defined as in c2c 0.5.0: the `new` tests of a hidden acceptance package fail on base and pass on the patch. Base = patch minus the change, so this means "remove the code → the feature fails, put it back → it works".

## Already decided by the person (inputs, not open)

- **Solid green rule (candidate, details are this roundtable's job).** A sample is `passed_verified` when its bound test is a `new` test of the acceptance package of a landed Task, the test failed on base (two runs at freeze, assertion failures only) and passed on the patch and on the merged tree at Land, and no later change has touched it. Later decay follows the existing stale rules. Per-hunk probes are an optional coverage report, never a threshold.
- **Author.** The contract author, i.e. the coordinator that writes the Task, writes the package before the worker starts and freezes it. The worker never sees it. This is the person's "cross review": two agents only, and the question-setter checks.
- **Storage, runner and gate behaviour follow c2c 0.5.0** (`~/projects/c2c/docs/acceptance-design.md`, `~/projects/c2c/docs/architecture.md` §8b, `~/projects/c2c/docs/roadmap.md` → Experiment C, Experiment D, Phase 7b):
  - Docker named volume; metadata only outside it.
  - One disposable container per run.
  - Two base runs at freeze.
  - Patch run and merged-tree run.
  - Revision re-gates without a worker turn.
  - Moved base reports `overlap`.
  - Leak scan of worker events.
  - No timeout; a liveness watchdog instead.
- **Failure.** A failing package is handled by the author: it reworks the code or revises the package. The person may still **force Land**. A forced Land must never earn solid green. The product must also tell the person, in some way, "this place may have a problem, come and look".
- **Optional per Task.** A Task without a package earns no solid green; it relies on the coordinator review (M10).
- **Transition.** Today's revert route stays as it is until the acceptance route works, so the product never loses solid green. Afterwards the revert route becomes reference only.
- **Earlier rules still apply.** Trust the agent, minimal UI. Checks are signals for agents; hard gates only for safety or integrity, always overridable. No fixed time limits or counts; use liveness / no-progress watchdogs.

## Read

- c2c: the files above.
- Yggdrasill:
  - `docs/prd.md`;
  - `docs/architecture.md`, especially "Solid green and test gates (M9)" (its "Hidden acceptance packages (later, M9.3)" bullet), the M9.x subsections, "Coordinator review instead of hidden gates (M10)", and "Integration check boundary";
  - `docs/m9-roundtable/`, `docs/m9-3-roundtable/`;
  - `docs/roadmap.md` M9/M10;
  - the last ~60 lines of `docs/progress.md`;
  - code under `apps/server/src/m8`, `apps/server/src/board`, `apps/server/src/mcp`, `packages/protocol` as needed.

## Questions

1. **Authoring flow.**
   - How does the coordinator write, freeze, revise and attach a package in Yggdrasill? Which MCP tools, on which side of `create_task`, and does the Task wait for `frozen`?
   - How are briefs and messages kept free of package ids and test names?
   - What happens when freeze is rejected?
2. **Runner and isolation.**
   - Docker as in c2c: who declares the image and setup commands (package, Task, project setting)?
   - How does it relate to the existing Seatbelt-confined checks and their setup?
   - Caches.
   - What must the isolation probe prove before activation? In c2c the candidate code runs in the same container as `run.sh`, with the package mounted read-only and `/out` writable. Can the candidate read the package or forge `results.jsonl`, and does that matter here?
3. **Task lifecycle.**
   - Where does the acceptance run sit relative to confined checks, the M10 review (`reviewing`), the revert run and Land?
   - Does the reviewer see acceptance results?
   - Merged-tree re-run at Land, moved target, rework and revision.
   - New states or fields in `packages/protocol`. Say whether each is additive.
4. **Board.**
   - How a package `new` test binds to a sample (private mapping?), and how `source: "acceptance"` is shown.
   - Decay, and what Verify does for an acceptance-bound sample.
   - What happens to existing `source: "revert"` solid greens after the switch.
5. **Forced Land signal.**
   - Concretely, how does the product tell the person "this may have a problem, come and look": where (Board feature, attention rail, conversation card, Ready card), how loud, and when it clears.
   - How do we keep it from becoming an approval queue?
6. **Cost and order.**
   - Suite runs, container runs and agent turns per Task.
   - Task split (protocol → server → web, by seat ownership) and order.
   - A Real Test on a clone of this repo that proves it without the person.

## Constraints

- Shared files additive only; justify any non-additive protocol change.
- No network or real agent CLIs in tests.
- Docker is reached only through an interface; a fake engine is used in tests; live Docker tests are opt-in.
- Codex owns `apps/server` and `packages/protocol`; Gemini owns `apps/web`.

## Answer format

Markdown, at most ~900 words. One section per question, then "Recommendation" (short ordered list) and "Open for the person". Cite files and sections for claims about current code.
