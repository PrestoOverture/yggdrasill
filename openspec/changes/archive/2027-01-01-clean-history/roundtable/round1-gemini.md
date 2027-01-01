# Round 1: Gemini

## 1. Shape

**Position.** A merged Task leaves **one single-parent commit** (`commit-tree <tree> -p <targetSha>`) on `targetBranch`. While open, `refs/heads/ygg/<taskId>` keeps turn checkpoints and conflict-repair merges (`task-git.ts:48`, `worker-merge.ts:88`). `integration.ts:173-197` still computes the tree via `git merge --no-commit --no-ff <tipSha>` (preserving 3-way merge and lockfile regeneration) but omits `-p <tipSha>` from `commit-tree`. After Merge, `refs/heads/ygg/<taskId>` and the worktree are removed; `refs/yggdrasill/tasks/<taskId>` (`task-git.ts:52`) and `refs/yggdrasill/candidates/<taskId>/<candidateSha>` (`integration.ts:209`) retain worker and candidate commits locally (never pushed).

**Reasoning & server dependencies.** Workers cannot curate commits (`tasks.ts:554`); their branch holds automatic turn checkpoints, including broken intermediate turns before repair. Exposing `-p <tipSha>` clutters `git log`, breaks `git bisect`, and forces `git revert -m 1`. Server impact:
- **Must update — cleanup:** `removeLandedWorktree` (`worktrees.ts:365`) checks `merge-base --is-ancestor <tip> <candidate>`, which fails without `-p <tipSha>`. Instead verify `current === item.tipSha`, `refs/yggdrasill/tasks/<id> === tip`, and `candidateLanded` (`land.ts:254`), keeping `--is-ancestor` as a legacy fallback.
- **Improved — counts:** `behindBy` (`tasks.ts:653`) and `sinceLastSeen` (`view.ts:90`) lack `--first-parent`, counting worker turns today; 1-parent commits count 1 per Task, and adding `--first-parent` fixes older merges.
- **Unchanged:** checkout advance, reflog `ygg land: <id>`, and crash recovery (`land.ts:219-258`, `checkout-recovery.ts:14`) require only `targetSha` as `candidateSha`'s ancestor; Board/revert/acceptance evidence (`verification.ts:161-195`, `board-evidence.ts:212-227`, `verify.ts:20`, `scene-cache.ts:159`) already use first-parent history and `targetSha..candidateSha`; prerequisites pin `baseSha` after landing (`tasks.ts:593`). Pre-existing Ready Tasks land their checked 2-parent `candidateSha` as-is, or rebuild as 1-parent on target move or `Rebase & retest`.

**Counterargument / What would change my mind.** If workers later author intentional multi-commit series, squashing loses that structure; supporting worker-curated commit stacks would justify an optional `--no-ff` merge.

## 2. Message and author

**Position & reasoning.**
- **Writer, language, style:** Keep `Task.title` in the person's language, but write commit messages in the **repository's language and style**, sampled from `git log --first-parent -n 20 --format=%s <targetBranch>` (ignoring Yggdrasill boilerplate; falling back to imperative project language on empty repos) plus `settings.instructions`. Because `buildCandidate` precedes coordinator review (`tasks.ts:731-754`) and `#n` messages bypass the coordinator (`tasks.ts:369`), the coordinator seeds `commitMessage` on `create_task` and the worker refines it via MCP `set_commit_message({ subject, body? })` (`task-tools.ts:70`) from recent subjects, brief, `#n` amendments, rework, and diff. Non-MCP fallback: plain `titleLine(item)` (no `Merge Task #N:`), plus the lockfile-regeneration note only when triggered.
- **Author & committer:** Use the person's Git config (`user.name` / `user.email` in `project.path`), removing the hardcoded `Yggdrasill <ygg@localhost>` override in `integration.ts:22` and `commit.ts:41` (falling back with a Merge-tab warning only if unset).
- **Internal identifiers:** Zero `Ygg-*` trailers in branch commits. Store `Ygg-Task`, `Ygg-Integration`, and `Ygg-Board-Snapshot` in local Git notes (`refs/yggdrasill/notes`, never pushed) and SQLite. `boardPosition` (`ref.ts:48-66`) reads `refs/yggdrasill/notes` first and falls back to legacy trailers. Bump `GIT_COMMITTER_DATE` to `max(nowSec, prevCandidateSec + 1)` so sub-second rebuilds produce distinct SHAs without `Ygg-Integration` (`commit-messages.ts:10`).
- **Before Merge:** Ready cards show a one-line preview (subject, author, `1 commit`, optional `board.json` badge). The Merge tab (`TaskPanel.tsx:996`) shows `1 commit onto <targetBranch>`, `Author`, and editable subject/body. Untouched, **Merge** lands `candidateSha` immediately. Edited, **Update message & recheck** saves a message override on `TaskRecord` and runs `rebuild()`—preserving exact-`candidateSha` proof/check keying (`board-evidence.ts:89`, `tasks.ts:1335`) while carrying approval over without re-review (`tasks.ts:879`).

**Counterargument / What would change my mind.** Rechecking after a typo edit takes seconds; multi-minute suites despite warm `setupCache` would justify re-keying `checkResults`/`falsifications`/`acceptanceResult` onto a re-signed commit when `tree` and `targetSha` match.

## 3. Board file

**Position & reasoning.** Follow branch tracking: `buildCandidate` (`integration.ts:189`) stages `.yggdrasill/board.json` **only when already tracked at `targetSha`** (`position?.branchBlob !== ""`) and merge publication is enabled.
- **New project & repository of others:** Untracked at `HEAD`, so Board edits stay on `refs/yggdrasill/board/<branch>` and Merges stay pure code. Fix `startReady` (`tasks.ts:1129`), `prepareBoardEvidence` (`tasks.ts:1330`), and `boardsSince` (`verification.ts:189`) to fall back to `item.boardRefSha` / the local Board ref so runs and verification still promote locally. The HUD shows `Board is local · Commit to <branch>`; clicking it makes one Board commit, opting the branch into tracking.
- **Already-committed project:** `branchBlob !== ""`, so Merge publishes the pinned snapshot as today.
- **Second clone & lost clone:** Once tracked and pushed, other clones get the last published snapshot and remote Git backs up human `fact`/`verdict` entries; while local-only, other clones stay clean and losing `.git` loses unpublished verdicts (features re-draft from code).

**Counterargument / What would change my mind.** Solo users who never click `Commit to <branch>` lose human verdicts on disk loss; if trials show accidental loss, prompt once on new self-initialized projects.

## 4. Settings, Risks, Deferred Scope

**Position (Settings).** Add **one** toggle in `ProjectSettingsDialog.tsx:644`: **Include tracked Board updates in Task merges** (default **On**). Turning it **Off** suppresses `.yggdrasill/board.json` in Task merges even on branches that track it (for OSS contributors or explicit-only Board commits). Shape, Git author, internal notes, and repo-inferred commit style need **no settings** (`settings.instructions` covers custom house rules).

**Counterargument / What would change my mind.** One toggle adds UI surface, but without it contributors to Board-tracking repos cannot merge PR Tasks without dirtying `board.json`; if unused, drop the toggle.

**Risks & cost (Medium).** Updating `removeLandedWorktree`, `boardPosition`, `prepareBoardEvidence`, `verification.ts`, `task-tools.ts`, and `TaskPanel.tsx` risks regressions in untracked-Board evidence promotion and legacy 2-parent cleanup; heuristic `git log` style detection can misread noisy histories unless overridden by `settings.instructions`.

**Leave for later.** GPG/SSH commit signing (`commit.gpgsign`), optional AI `Co-authored-by` trailers, multi-commit worker stacks, and syncing `refs/yggdrasill/*` across clones without branch commits.
