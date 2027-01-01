# Round 2: Gemini

### Points of difference

1. **Clicks & usability:** **Revise** my R1, **object** to Codex’s N-click rule, **agree** with Claude on 1-click prefix landing, and **object** to folding ancestor override confirmations into lower cards. The 2027-01-02 trial proves 1-click morning landing matters. Clicking `#1` lands `#1`. When `#1..#N` are clean `Ready`, `#N` enables immediately as **`Merge #1–#N`**, landing `C1..CN` separately in order; if ancestor `#k` needs confirmation/edit/host-check or isn't `Ready`, `#N` disables as **`Merge #k first`** until `#k` enters `landing`/`pendingMerge`/`landed`.
2. **Unconfigured checks:** **Revise** my R1 and **agree** with Codex and Claude—`unavailable` checks cannot chain unattended. They forfeit `Remembered Merge` and require override confirmation, multiplying unverified overnight waste.
3. **Depth & project cap:** **Object** to Claude’s depth 3 and **revise** my/Codex’s 4 to **5** unmerged Tasks per lineage so five overnight requests finish. **Agree** with Codex on **6** active/Ready speculative descendants per project, single-lineage fan-in, root-Task slot priority, and serialized speculative integration.
4. **Change below:** *Discarded/cancelled/failed:* **Agree** with Claude and Codex—park descendants, keep worktrees, clear `pendingMerge`, wake **once per chain** (Codex), and retarget via 3-way transplant of `recordedBase..tipSha`. *Reworked/follow-up:* **Agree** with Codex—queued messages freeze descendant Merge/dispatch (restoring if reassigned); delivery/rework moves descendants to `Waiting for #2`, aborts checks/reviews, lets active turns finish, then transplants onto `C2'` with **fresh review**. *Message-only (`C2'^{tree} === C2^{tree}`):* **Agree** with Claude and Codex—no worker turn, **carry approval**, rebuild on `C2'`, and re-run checks.
5. **Hidden acceptance base:** **Revise** my R1 (`M0`) and **agree** with Codex—`checkBase`-qualify on **prerequisite `C2`**, since `#3`’s tests using `#2`’s code error on `M0`. Support upfront overnight chains via pre-dispatch attachment on `waiting` `#3` during `#2`’s review, plus auto-`checkBase` on `C2'` when `#2`’s tree changes.
6. **Coordinator guidance:** **Agree** with Claude’s per-request commits and **revise** `alignment.ts:21` and `tasks.ts:227`. In 2027-01-02, `Waiting for #1 to merge` made the coordinator squash five requests into one Task. Report `Waiting for #1 to be ready` when checks exist; use **parallel** when independent, **one Task** for one atomic commit or checkless repo, and **chains** for testable sequential features.
7. **Card & Board:** **Agree** with Codex on no Board `Merged`/`Verified` credit before landing and optional cumulative Diff. **Object** to Claude repeating ancestor commits/checkboxes per card—cards already stack in `Ready to merge`. Show **`On top of #2`** with incremental `C2..C3` evidence, surface ancestor `mergeNote`s on `Merge #1–#N`, measure `baseBehind` from root, and list waiting dependents in `Upcoming` (not sidebar `Working`).

### Would not accept

- Auto-merging without a click, or synthetic multi-parent bases.
- Merging `tipSha` without explicit merge-base `recordedBaseSha` (resurrects discarded/reworked prerequisite edits).
- `Merge #1–#N` bypassing ancestor confirmations or hiding `mergeNote`s, or `tasks.ts:1481` rebasing `#N` onto `main`.
- Chaining on `unavailable` checks, or keeping `Ready`/approval after a prerequisite’s tree changed.

### Decisions for `design.md`

1. Start a `dependsOn` Task on predecessor `candidateSha` once unmerged prerequisites form one clean-`Ready` lineage (`passed` checks, `approved` review, passing acceptance, no follow-up/decision pending).
2. Allow **5** unmerged Tasks per lineage and **6** active/Ready speculative descendants per project; prioritize root Tasks and serialize speculative integrations.
3. Persist `(prerequisiteId, baseCandidateSha)`; bottom-up 3-way transplant `baseCandidateSha..tipSha` onto settled prerequisites, carrying approval only when the prerequisite tree is unchanged.
4. Qualify dependent hidden acceptance on `C2`, permitting attachment to `waiting` Tasks before dispatch and automatic `checkBase` requalification on changed prerequisite trees.
5. Offer **`Merge #1–#N`** on clean chains to fast-forward `C1..CN` separately via durable `pendingMerge` (halting on `LandRefusal`), surface ancestor `mergeNote`s, and show disabled **`Merge #k first`** if `#k` needs confirmation or isn't `Ready`.
6. Report `Waiting for #N to be ready` when checks exist and tell the coordinator to chain testable features instead of bundling a mega-Task.
