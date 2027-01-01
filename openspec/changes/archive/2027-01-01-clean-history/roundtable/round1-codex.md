# Round 1: Codex

## Position

1. **Shape.** One ordinary, single-parent commit per merged Task. Keep the worker’s commits locally for History and repair.
2. **Message and author.** The worker drafts a repository-native message. The server uses the person’s configured Git identity. Show the exact result before Merge and allow editing.
3. **Board.** Publish only through the existing **Commit to branch** action, including in repositories that already track the Board.
4. **Settings.** No new persistent settings. Give people control over the individual commit and the decision to publish their Board.

The trial’s three Tasks should leave three commits. One might read `fix: preserve comments with null foreign keys during cascade deletion`.

## Reasoning

### 1. Shape

Keep `buildCandidate`’s detached three-way merge, conflict handling, lock regeneration and worker repair. Write the resulting tree with `commit-tree -p targetSha` before checks. Land that exact SHA. Never squash at click time.

Keep the existing Task and candidate refs. Add a local, immutable integration record keyed by candidate SHA that binds the Task, attempt, target, worker tip, tree and Board pin. A Git ref pointing to a private commit with candidate and worker tip as parents can retain both histories. Create it atomically before checks. If an identical rebuild produces an already reserved SHA, retry after the Git timestamp advances. Removing the attempt trailer otherwise breaks the assumption that rebuilding invalidates old cards.

`removeLandedWorktree` currently requires worker ancestry. For new candidates verify the integration record, actual candidate tree and parent, retained worker tip and landed Task instead. Keep every existing checkout, cleanliness and expected-tip safeguard. Missing proof means keep the checkout.

`advanceCandidate`, checkout reversal and Task-specific reflog recovery already work with a descendant of the target. Preserve them. `behindBy` counts actual commits, now ordinarily one per Task. Revert controls still compare target and candidate. Follow-ups before landing continue on the worker branch, and dependents dispatch from the advanced target. Preserve moved-target rebuilds, retesting and remembered-click eligibility.

Version the candidate format. Existing Ready and Reviewing candidates remain mergeable exactly as checked, with their actual history and Board effects visible. Retesting builds the new format. Recover interrupted landings under their recorded format and retain legacy cleanup. Never rewrite existing history.

### 2. Message and author

Ask the worker at each completed turn for a separate subject and optional explanatory body based on the cumulative changes, amended instructions and rationale. Follow repository contribution guidance, then recent non-merge subjects for language and conventions. Default to concise imperative English if neither helps. Keep Task titles in the person’s language.

Capture structured output during the existing turn. Validate and redact it. Fall back to a short description derived from changed paths when absent. Never paste the worker report wholesale. Keep Task numbers, internal trailers and regeneration diagnostics in local evidence.

Resolve Git’s configured author and committer in the registered checkout, respecting repository overrides. If unavailable, use the existing Yggdrasill identity with a visible warning. Never invent an address.

Show the subject, expandable body, identity, commit count and Board effect wherever Merge is offered. Editing the message creates a fresh candidate and reruns checks before Merge. Preserve edits across target-only rebuilds. A changed worker tip requires a fresh preview. End a remembered click if the public message, identity or publication choice changes.

### 3. Board

Continue writing branch-local Board refs. Leave the target’s tracked Board bytes or absence unchanged in Task candidates. Keep divergence resolution and the existing guarded, recoverable Board-only publication.

Pin `boardRefSha` independently. Confined, host and control checks use pinned settings against the actual candidate files. Commands reading the repository’s Board file directly see the published version. Update `startReady` and `prepareBoardEvidence`, which currently read the candidate Board, to use the pin for bindings, promotion and acceptance evidence. Preserve frozen bindings and later pending edits.

Keep reading legacy snapshot trailers. New explicit publications verify the exact local ref in the branch transaction, so they can omit public identifiers. Verify pending counts across publication and subsequent edits.

Show **Local to this clone · Commit to branch** with the pending count. Explain that another machine receives only pushed snapshots and losing the clone loses unpublished edits. Update both READMEs.

### 4. Settings

A tracked file is weak evidence of consent because earlier versions published it automatically. Explicit publication works equally for a personal project and a contributor’s checkout. Git configuration already supplies identity. A per-Task editor handles exceptions without an onboarding questionnaire.

## Risks

- **Shape — high cost.** Squashing loses public intermediate history and makes cleanup proof safety-critical. Exercise crash recovery, identical rebuilds, moved branches and mixed-version Tasks.
- **Message — medium cost.** Generated subjects can misdescribe changes, and personal attribution can obscure agent involvement. Preview matters. Editing costs another check run.
- **Board — medium to high cost.** Explicit publication weakens automatic portability and changes an existing promise. Direct file-reading runners and proof freshness need regression coverage.
- **Settings — low cost.** Teams with established publication or attribution conventions may face repetitive work.

## What would change my mind

If teams routinely publish after every Merge, add a project-level automatic publication option, default off. If contributors repeatedly correct language or attribution, add narrowly scoped overrides. Defer selectable merge strategies, signing integration, automatic Board backup and historical cleanup until demonstrated demand justifies their additional failure modes.
