# Design

## Remembering the click

Today a moved target throws the click away: "main moved… click Merge again when it's ready". The person decided to merge this Task, not this commit on this base, so the decision is kept on the Task record. Only a merge that needed no confirmation is remembered. After the rebuild the server merges by itself when the candidate is what the person saw plus the newer target: same worker commit, a full pass, review and acceptance approved. Everything else falls back to today's Ready and a new click, with a reason.

Two remembered clicks on one branch must not chase each other: when a Task merges, the others rebuild once, one after the other in the order of the clicks.

**Keeping the review.** The rebuilt candidate went back to the coordinator each time, although nothing in the Task had changed. When the worker commit is the same, the merge had no conflict, no hidden package is attached and the checks fully pass, the earlier approval carries over. The summary says so.

## Conflicts

The worker's branch never records the target it was repaired against, so Git compares with the old base and finds the same conflict again, even when the worker's file is the perfect answer. In the run the repair could not succeed, and the worker said so.

Now the server starts the merge in the worker's own folder: files that merge cleanly are in place, conflicting ones hold both versions between markers. The worker only edits files, as its sandbox allows. When its turn ends, the server commits with the target as second parent, so the next integration compares with the right base. The Board file always comes from the server's side. Leftover markers fail as they do today, with the one automatic repair that exists.

This changes "keeps the worker branch unchanged" only for a repair. It has to survive a kill between any two steps: before the merge starts, with the merge open, and after the commit.

## Messages before the start

Task #2 waited for #1 when the person changed their mind. The message was "delivered" to the Task, but the worker first got the old brief alone and built the old behaviour. The first prompt now carries the brief and every waiting message, which count as later than the brief. The same holds later: one turn takes all waiting messages.

## Cleanup

Ignored files kept every worker folder, because every project with dependencies has some: 1.2 GB after ten small Tasks. The folder belongs to the worker, and its result is merged. Ignored files no longer keep it. The startup sweep applies the same rule to Tasks merged earlier.
