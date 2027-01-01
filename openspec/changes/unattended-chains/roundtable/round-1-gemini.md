# Round 1: Unattended Task Chains

## Position & the Person After an Hour Away

Keep **manual Merge only** (auto-merge stays out of scope: `report-c.md` trusted autonomous sandboxes because `main` never moved without the person's click), and let a `dependsOn` Task start once its prerequisite reaches **clean `Ready`**, building directly on its `candidateSha`.

**What they see, understand, and click:** After an hour away on `#2 → #3 → #4 → #5`, `main` is still `M0` and all four cards sit ordered in `Ready to merge`. `#3..#5` show a **`Builds on #N`** badge and **only their own diff**, checks, review verdict, commit subject, and risk chips. Clicking **`Merge`** down `#2..#5` fast-forwards `M0 → C2 → C3 → C4 → C5` with **zero rebuilds**.

**Checked:** `tasks.ts:251`, `integration.ts:153`, `candidate-record.ts:32`, `task-git.ts:32`, `worker-merge.ts:68`, `land.ts:238`, `falsification.ts:87`, `worktrees.ts:216`, `packages.ts:352`, `board-evidence.ts:135`, `work-items.ts:155`, `BoardM8Cards.tsx:314`, `PendingMerge.tsx:48`, `TaskPanel.tsx:588`, and the named specs. **Assumed:** `clean-history` is live, 2 worker slots on a small machine, Board-first user.

## 1. Start

- **Position & reasoning:** Start when every prerequisite is `landed` or **clean `Ready`** (`state === "ready"`, no queued follow-up, host check, or pending acceptance choice, `!acceptanceFailed`, `reviewVerdict !== "concern"`, and `checks.outcome === "passed"`—or `"unavailable"` with `"approved"` review when unconfigured). At `Ready`, `#2`'s worker slot is free (`tasks.ts:1563`).
  - *One prerequisite:* `#3` dispatches from `baseSha = C2` and builds single-parent `C3` with `targetSha = C2` and `stackedOn: (#2, C2)`.
  - *Chain of four:* `#2..#5` progress sequentially through clean `Ready` (`M0 ← C2 ← C3 ← C4 ← C5`), using one slot and leaving one for parallel work.
  - *Several prerequisites:* Drop `landed` ones. If remaining unmerged clean-`Ready` Tasks form **one ancestor chain**, start on its tip; if **parallel siblings**, wait until one lineage remains.
- **Strongest objection:** Waiting for clean `Ready` adds check/review latency per hop and pauses parallel diamonds for one merge, but earlier dispatch burns scarce slots on unreviewed code and synthetic 2-parent bases cannot fast-forward `main`.

## 2. Change Below

- **Position & reasoning:** Never merge `tipSha` (`W3`) onto a new `C2'` with plain `git merge`: `C2`'s parent is `M0`, so merge-base `M0` resurrects `#2`'s deleted files and conflicts on `#2`'s edits. Always **3-way transplant `baseSha..tipSha` onto `C2'` using explicit merge-base `baseSha` (`C2`)**, keeping `ygg/<id3>` untouched unless a repair turn rebases it onto `C2'`. Cascade one wave down as each prerequisite settles:
  - *Edited commit message (`C2'^{tree} === C2^{tree}`):* Transplant `#3` onto `C2'`, recheck, keep approval.
  - *Moved target:* Once `#2` settles at `C2'`, transplant `#3`; keep approval on a clean pass, else run 1 repair turn.
  - *Rework or new chat message:* Move `#3..#5` immediately from `Ready` to `Waiting for #2's update` (ending `pendingMerge` with `"prerequisite_changed"`). Let an active `#3` turn finish on `C2`; once `#2` is clean `Ready` at `C2'`, transplant `C2..W3`, recheck, and run **fresh review** (`#2`'s tree changed).
  - *Discarded, cancelled, or failed:* Enter coordinator-owned wait and wake the coordinator to **transplant `C2..W3` onto `main`** or **discard `#3`**—never auto-retarget untested.
  - *Never merged:* `main` stays untouched; only root `#2` fires 30-minute `ready_overdue`.
- **Strongest objection:** Letting an active `#3` turn finish during `#2` rework risks wasted tokens, whereas aborting mid-turn leaves partial edits that break delta transplant.

## 3. Proof

- **Position & reasoning:** Confined and host checks test `C3`'s full tree (`M0 + #2 + #3`). Diffs, risk flags, review, and revert evidence compare `C2..C3` (control = `C2` + `#3`'s changed test files), proving `#3`'s tests fail on `C2` alone. For hidden acceptance, allow `acceptance.baseSha` (`M0`) when ancestral to `C2` (relaxing `tasks.ts:593`); `movedBase` (`tasks.ts:1044`) already verifies `#3`'s `new` cases fail on `C2` and pass on `C3`. **"Ready" promises:** *Once exact `C2` lands, `C3` is proven and advances `targetBranch` without rebuilding.*
- **Strongest objection:** `C3` isn't proven standalone on `M0`; dropping `#2` requires rebasing and retesting `#3`.

## 4. Merge

- **Position & reasoning:** Before `#3` starts, `Upcoming` says `Waiting for #2 to be ready`. Ready cards stack in order (`Builds on #2`, per-Task diff). Merge is **dependency-ordered; one click lands one Task (one commit)**. `#3`'s button reads `Merge #2 first` until `#2` enters `landing`, `pendingMerge`, or `landed`, then enables immediately. On unmoved `main`, clicking `#2..#5` fast-forwards `C2..C5` instantly (`C2 === C3.targetSha`, `land.ts:238`); on moved `main`, clicks chain `Remembered Merge` rebuilds (`Merges after #2 · Take back`). History stays linear single-parent commits (person's Git author, repo-style subjects).
- **Strongest objection:** Four fast clicks beat one batch button on safety (every card's risk chips and overrides are seen) at a 2-second click cost.

## 5. Limits, Risks & What Would Change My Mind

- **Limits:** Max unmerged depth **4** (`#6` waits for `#2` to merge); fan-out within 2 worker slots up to **6** stacked open Tasks; fan-in **1** unmerged lineage. Scrapping `#2` costs at most 3 downstream turns/checks/reviews, bounded by clean-`Ready` gating, delta transplant, and warm `setupCache`. The **coordinator** sets `dependsOn`; **0 person settings**.
- **Risks & cost (Medium):** Explicit-base 3-way transplant in `integration.ts`, worktree rebase on conflict repair, `stackedOn` protocol/UI fields, and cascade-safe `pendingMerge`. Main risk: accidentally using `M0` merge-base and leaking a reworked/discarded prerequisite.
- **What would change my mind:** Frequent 2-branch fan-in stalls (add synthetic diamond bases); trial friction from 3–4 instant clicks (add a risk-free `Merge #2–#N` button); or >25% token waste from rework cascades (cap depth at 2).
- **Leave for later:** Synthetic diamond fan-in bases, batch chain merge, and cherry-picking `#3` while leaving `#2` open.
