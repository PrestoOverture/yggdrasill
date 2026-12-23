# Codex — round 2

1. **Freeze files — agree with Claude and Gemini on inline MCP.** I revise my round-one proposal: submit a bounded set of files in one coordinator-only call and stream them from server memory into the Docker volume. Claude's direct write avoids Gemini's temporary host staging. Require a frozen version before dispatch.

2. **Candidate forgery — object to Claude's known-limit approach, revise Gemini's mitigation.** A digest check and offline execution help protect the package, but neither establishes who wrote the report. Start with black-box tests and a trusted harness that owns the report. Before activation, probe both boundaries: worker access to Docker and private data, and candidate access to hidden tests and results. In-process tests can inform review while they lack that separation.

3. **Land rerun — object to both seats' shortcut.** An unchanged target makes the candidate and merged Git trees identical. The brief still calls for a fresh merged-tree run at Land. Recheck target SHA, candidate SHA, attempt, and package version before advancing Git. If the target moves, rebuild for fresh approval and withhold proof for cases already passing on the new base. (`docs/m11-roundtable/brief.md`)

4. **Public binding — revise Claude's requirement and Gemini's private-only path.** A privately mapped `new` case can directly prove its sample. If that sample also has a public `board.json` binding, require a fresh pass there. Feature-level mapping alone would give sibling samples evidence their own behavior never earned.

5. **Network — agree with Gemini on offline tests.** Allow trusted setup to fetch dependencies, then disable external network access before executing candidate code. Keep loopback available for service tests. This follows the existing separation between dependency setup and test execution. (`docs/architecture.md:366`)

6. **Forced Land — revise both clearing proposals.** Mark seen clears unread emphasis. Keep the active concern on the feature until a later qualifying Land proves the affected behavior or a verified revert removes the suspect change. Preserve the override in history. The concern needs no sign-off and blocks nothing.

7. **Verify — revise Claude, agree with Gemini on the HEAD rerun.** Verify reports whether the frozen package passes on HEAD. Only a qualifying Land can restore expired acceptance proof. A passing HEAD run cannot recreate the original base-to-patch comparison.

8. **Transition revert run — agree with Claude, object to Gemini's early skip.** Keep the existing eligible control for packaged Tasks until the clone pilot proves the acceptance route. Force Land earns no solid green from either route. After cutover, retain revert results as reference.

9. **Task split — agree with Gemini on the isolation probe first, revise the sequencing.** Codex owns the probe, additive protocol, package runner, lifecycle, and Board evidence. Gemini can start Ready, Land, attention, and provenance UI once the wire shapes settle. Claude coordinates the clone pilot and cutover.

### My final position

1. Freeze bounded inline packages before dispatch and pilot offline black-box acceptance behind a probed boundary.
2. Run acceptance before review and again at Land. Grant proof per sample only when both runs and the freeze evidence qualify.
3. Keep forced-Land concerns visible until resolved, and switch revert to reference only after the pilot passes.

### Still open for the person

- Is black-box coverage enough for the first release, or should activation wait for an isolated way to test in-process behavior?
- Should the revert control remain available on demand after cutover?
