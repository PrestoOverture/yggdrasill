# Round 1: Codex

## Position

Let Tasks build on reviewed, unmerged candidates automatically. Keep Merge strictly in the person's hands. The goal is to return from a meeting to four individually understandable, checked changes that can land immediately in order.

## Reasoning

### 1. Start

Use existing `dependsOn`. Dispatch when every prerequisite has landed, or when the outstanding prerequisites form a single ancestry chain of current, approved Ready candidates on the same target branch. Require full passing checks, passing acceptance if attached, and no pending follow-up or blocking decision.

Pin the newest candidate SHA as the worker's base. For A → B → C → D, each worker starts as soon as its predecessor qualifies. If B and C independently depend on A, both can start. A Task requiring both waits until their work is represented in one lineage. Never manufacture an unchecked combined base.

**Strongest objection:** Projects without working checks still stall. I would accept that limitation initially because multiplying unverified assumptions is expensive.

**Cost: medium.** Replace the landed-only decision in `tasks.ts:216` and revalidate at `dispatch:540`. Existing `worktrees.ts:285` already accepts arbitrary commits.

### 2. Change below

Persist prerequisite Task IDs and exact candidate SHAs with each attempt. A queued follow-up freezes further dependent dispatch and Merge. If withdrawn before delivery, restore eligibility.

When a pinned candidate is superseded, invalidate descendants transitively, cancel obsolete checks and reviews, preserve their work and historical evidence, and clear remembered descendant clicks. Running workers may finish privately. Reject late results using attempt and lineage checks, including after restart.

Once the replacement qualifies, replay each child's own changes from its old base to its worker tip onto the replacement, in dependency order. A message-only replacement still requires new descendant commits and checks. A changed tree requires fresh review. Conflicts enter ordinary repair. Never merge the entire old worker history into the replacement, which could resurrect rejected prerequisite edits.

Discard, cancellation or failure parks descendants and wakes the coordinator once with the affected chain. An indefinitely unmerged prerequisite leaves valid descendants available indefinitely.

**Strongest objection:** One small upstream edit can invalidate hours of work.

**Cost: high.** Durable replay, recovery and stale-result exclusion are the hardest work. `integration.ts:175` currently merges the whole worker tip. `task-git.ts:32` assumes worker-base ancestry. Both need deliberate handling.

### 3. Proof

Build each candidate with its pinned predecessor as sole parent. Run confined checks on the complete candidate, review the predecessor-to-candidate diff, and construct revert evidence from the predecessor plus changed tests. Keep the normal Board pin.

Require hidden packages frozen against the actual dispatch base. Allow the coordinator to freeze and attach against an eligible predecessor. A changed base requires fresh baseline qualification before reuse.

“Ready on #3” promises the exact checked commit can land once #3 lands unchanged and ordinary Merge conditions hold. It grants no Board completion before landing.

**Strongest objection:** Reviewers can miss interactions hidden by an incremental diff. Provide an optional cumulative diff.

**Cost: medium-high.** `integration.ts:161` hardcodes the branch tip. `falsification.ts:113` already accepts the right comparison. Package attachment and dispatch checks at `tasks.ts:257` and `543` need coordinated changes.

### 4. Merge

Show the ordered chain, individual diffs, review notes and checks together. Enable Merge only for the first eligible Task. Explain disabled actions with “Merge #3 first.” Enforce this server-side even for review overrides.

One click lands one exact commit. Landing A unchanged immediately unlocks B without rebuilding. History is `main → A → B → C → D`. Preserve ordinary remembered clicks for eligible moved-target rebuilds only.

**Strongest objection:** Four clicks still consume attention. They also let someone accept the first two changes and reject the third.

**Cost: medium.** Guard `tasks.ts:1481` before moved-target handling. Otherwise an early child click could rebuild against main and silently include its parent. `candidate-record.ts:33` already supports the desired history.

## Risks

### 5. Limits

Allow four unmerged Tasks per lineage and six speculative Tasks per project, counting running and Ready descendants. Keep existing worker capacity, prioritize ordinary work, and serialize speculative integration per project. The coordinator declares genuine dependencies. The server decides eligibility. No settings.

**Strongest objection:** Arbitrary caps leave longer chains idle. They bound wasted worker turns, checkouts and repeated checks on small machines.

**Cost: medium.** `tasks.ts:1582` counts workers separately from integration. Add persisted lineage to `work-items.ts:219` and distinguish blocked Ready entries from actionable ones.

## What would change my mind

If trials show frequent upstream rewrites or substantial wasted checks, reduce speculative depth. If users repeatedly accept entire chains unchanged, consider an explicit multi-commit Merge with per-candidate safeguards. Defer that, synthetic multi-parent bases and unattended landing. Automatic landing remains outside scope.
