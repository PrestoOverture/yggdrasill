# Roundtable brief: Tasks that build on unmerged Tasks

Read the specs `tasks/lifecycle`, `tasks/merge`, `board/work-status` and, in the open change `clean-history`, `design.md` and `specs/`. In the code: `apps/server/src/m8/tasks.ts` (`dependencyWait`, scheduling, remembered merges), `integration.ts`, `candidate-record.ts`, `task-git.ts`, `falsification.ts`, `apps/server/src/orchestration/worktrees.ts`, `packages/protocol/src/work-items.ts`.

## What happened

On 2027-01-01 a trial user who is away most of the time asked for three things in a row: fetch the title automatically, add tags, export to Markdown. The coordinator made them a chain: #3 waits for #2 to merge, #4 waits for #3. After an hour away, one Task was Ready and the others hadn't started. The user called this a reason to go back to a single chat (`openspec/changes/archive/2027-01-01-stay-on-the-board/trial/report-c.md`, P0-2).

`stay-on-the-board` already tells the coordinator to make fewer Tasks and not to chain them without need. This question is about the chains that remain.

## Facts that bound the answer

- A Task that depends on another starts only when every prerequisite has landed on the target branch. A failed, cancelled or discarded prerequisite wakes the coordinator.
- A Ready Task has one candidate: a single commit whose only parent is the target branch's commit at build time. Its tree is the one that was checked, and that exact commit lands. A private record keeps the worker's own commits.
- When the target has moved, the candidate is rebuilt and checked again, so its SHA changes. An edited commit message also rebuilds it. A click on Merge is remembered through a rebuild.
- Checks, hidden acceptance tests and the review look at a candidate against its target. The comparison with and without the change ("revert evidence") does too.
- A Ready Task can go back to work: the person sends a message, or the review asks for changes.
- Two workers run at the same time by default. The person's machine can be small.
- Only the person's click brings work to their branch. There are no approval queues; the person wants to understand agent output with the least attention.
- Merging without the person was considered out of scope by the proposal. Say so if you think that is wrong.

## Questions

1. **Start.** When may a Task start that depends on unmerged work, and on which commit does its worker work? Consider one prerequisite, several, and a chain of four.
2. **Change below.** What happens to the Tasks above when a prerequisite is reworked, rebuilt on a moved target, gets a new message, is discarded, or is never merged?
3. **Proof.** Against what are such a Task's checks, hidden acceptance, review and revert evidence run, and what does "Ready" promise for it?
4. **Merge.** What does the person see and click, in which order can they merge, and what does one click land? What does the history look like?
5. **Limits.** How deep or wide may this go, what does wrong work cost, who decides that a Task builds on another, and what does the person have to set?

Give a recommendation for each with reasons, the strongest argument against it, the cost and risk of building it, and what you would leave for later. If you think the whole idea is wrong, say what solves the user's problem instead. Be concrete enough that specs can be written from it. At most 900 words.
