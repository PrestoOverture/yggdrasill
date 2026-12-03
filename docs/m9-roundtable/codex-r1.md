# Codex — round 1 (gpt-6.2-sol, high)

## 1. Inventory

M8 already starts A and C together and dispatches B after A lands, with a durable queue and multiple prerequisites. c2c can start B on A's unlanded branch and propagates terminal dependency failures. Keep M8's landed-base rule and adopt explicit blocker causes and recovery. M8 already flags silent workers, overdue waits and overdue Ready Tasks. Borrow c2c's output and CPU watchdog for long checks. [M8 Tasks and watchdog](apps/server/src/m8/tasks.ts:768) · [c2c §3](~/projects/c2c/docs/architecture.md:54)

Keep M8's confined worktrees, Git protections, pinned checks and SHA-locked Land. Borrow c2c's path-level flags for edits to existing tests, out-of-scope changes and unclassified additions, plus resource timings and `caught_by` in SQLite. M8 has regression checks but lacks assertion-level falsification and hidden acceptance. Port those semantics and the package format independently of c2c's runtime. Experiment C caught 31/31 defective variants with zero wrong blocks on 16 correct patches.

## 2. What earns solid green

Use the sample as the verdict unit. Require a fresh pass for its bound test on the candidate and an attributable assertion failure for the same case with the production change absent. A crash, missing case, skip or generic nonzero exit cannot establish that. Build the public control from the exact tested target plus explicitly declared test-only changes. Keep runner configuration pinned and decline ambiguous overlays. This adapts c2c's command-level check and adds **one suite run** per attempt. A privately mapped, frozen `new` acceptance test can supply the counterfactual for the same behavior when the public binding also passes. A `keep` test supports regression coverage. Per-hunk `proven` remains advisory and costs **one package run per hunk**.

## 3. Production and storage

Capture case results during the existing confined candidate check and run the control before Ready. Show provisional evidence in Task detail, then publish it to the Board after exact-SHA Land, with **zero Land reruns** on an unchanged target. Store attempt, candidate and target SHAs, runner identity, package digest/version, and per-case outcomes in SQLite. Keep `state.json` for manual runs and seen state, and `board.json` for bindings. Retain M8's test-phase network restrictions. Host passes alone cannot promote a sample.

## 4. Test identity

Reuse JUnit normalization and template matching. Verify by repo-relative file, full suite/name and candidate `bodyHash`. Require an unambiguous case set and a pass for every expanded case. Freeze explicit private mappings from package case IDs to feature/sample IDs and binding fingerprints. Unbound cases still count toward suite or package outcomes. Expose only sanitized verdicts and counts to workers.

## 5. Decay

Keep historical evidence. Mark it stale on relevant feature or test-file changes, dirty relevant paths or binding drift. Carry it across unrelated descendant commits. A later applicable failure turns the sample red. A fresh pass after relevant changes returns dashed until reverified. A moved target invalidates pre-Land proof and requires comparison against the rebuilt candidate's actual target. If a hidden `new` test already passes there, record overlap and withhold attribution.

## 6. Changes outside gated Tasks

Handwritten changes, external agents and ungateable adapters get ordinary Board statuses. Offer **Verify commit** for an explicit clean base/candidate pair. The same confined public comparison can earn solid green afterwards, costing **two runs**, or **one** if an eligible candidate pass already exists. Record retrospective provenance.

## 7. Hidden packages

Have the coordinator review the contract and author the package before dispatch through private, scoped tooling. Freeze immutable versions. Revisions repeat the base checks and rerun the candidate without a worker turn. Budget **two base runs per version plus one candidate run per attempt**, with **one extra base run when the target moves**. Docker is optional if a dedicated harness can keep staging, tests, reports and authoring transcripts out of worker-readable paths, and keep candidate code away from package files and result writing. Extend Seatbelt for those paths and keep worker messages free of private diagnostics. Defer activation until isolation is demonstrated.

## 8. Order and scope

Codex first owns additive protocol, SQLite, confined public comparison and decay. Gemini owns Board glyphs, sample evidence and Task status in parallel once schemas settle. Then Codex adds retrospective verification and a private-package pilot, with Gemini owning the authoring and review UI. Use offline fixtures. Defer hunk probes and broad adapter qualification.

## Recommendation

1. Ship sample-level public falsification on one supported runner.
2. Pilot frozen hidden packages as an opt-in Land gate once isolation passes.

## Open for the person

Approve public evidence as a route to solid green, choose the first pilot repository and run budget, and decide whether a failed hidden gate may ever be overridden.
