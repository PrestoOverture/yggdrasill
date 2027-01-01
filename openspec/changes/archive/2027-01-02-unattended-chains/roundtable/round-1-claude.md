# Round 1: Claude

**In one sentence:** a dependent Task starts as soon as its prerequisites are Ready, builds on their candidates, and becomes "Ready on top of #2"; one click on it merges what is below it, in order, as separate commits.

## 1. Start
- Start when **every prerequisite is Ready** (checks passed, review done if there is one), not when its worker stops. Before that, the code below is still likely to change.
- One prerequisite: the worker's base is that Task's **candidate commit**. It contains the tested target plus exactly one reviewed change, and already exists.
- Several prerequisites that form a line: the top one's candidate contains the others. Several that don't: wait for all but one to land, as today. Synthetic bases that nobody reviewed are not worth it yet.
- A chain of four works by induction: #4 starts on #3's candidate, which sits on #2's.

## 2. Change below
The Task records the prerequisite candidate it was built on. Its own change is always "its base → its tip".
- **Rebuilt or new message, same content:** no worker turn. Rebuild the dependent's candidate with a three-way merge whose merge base is *named explicitly* (the recorded base), because the old and new candidates are unrelated commits. Check again.
- **Reworked:** the same rebuild after the prerequisite is Ready again. On a conflict the dependent's worker gets the ordinary conflict repair turn. While the lower Task is at work, the dependent is not Ready: "waits for #2 again". A running worker is not interrupted.
- **Discarded or cancelled:** the dependent parks with that reason and wakes the coordinator, as today. Its work is kept. The coordinator can drop the dependency, which rebuilds it on the target.
- **Never merged:** nothing happens. It stays Ready on top.

## 3. Proof
- Checks, review, hidden acceptance and revert evidence run on the dependent's candidate **against the prerequisite's candidate**. So the review sees only this Task's change, and the revert control asks whether *this* change makes the test pass.
- "Ready" then promises: correct together with #2 as it stands now. The card says "on top of #2", and it must not count as proven against the target alone.
- If #2 lands unchanged as the exact commit, #3's candidate is already the right commit on the right parent. It lands without a recheck. This is the main gain of building on the candidate.

## 4. Merge
- The dependent's button says **"Merge #2 and #3"** and lists both commits. One click is consent for both, recorded as two remembered Merges, and they land in order, each as its own commit. If #2 can't land, #3 doesn't either.
- Merging only #2 stays possible from its own card. Merging #3 without #2 isn't.
- Notes and confirmations of every Task below (failed checks, missing review, the note before Merge) show in that one click. No hidden risk below.
- History: a straight line, one commit per Task.

## 5. Limits
- The coordinator decides, with the field it has (`dependsOn`). No setting.
- At most **three** unmerged Tasks in a chain. Deeper ones wait as today, and say why. A rework at the bottom costs at most two rebuilds with checks, and sometimes a repair turn.
- Rebuild from the bottom up, and only when the lower Task is Ready again, so a run of edits doesn't trigger checks each time.
- Worker slots stay as they are.

## Strongest argument against
The person returns to three stacked results. Rejecting the lowest wastes the rest, and reviewing them one after the other takes more attention than one. A single larger Task with three commits would be simpler. I still prefer stacking, because rework and discarding stay per request, and because the alternative is an hour of nothing.

## Cost and risk
- Medium to large on the server: start rule, explicit merge base, staleness through a chain, landing several, recovery after a crash between two landings. Small on the web: a label, the combined button, the list of commits.
- Main risks: a candidate that looks Ready on a base that no longer exists, and a crash halfway through a combined Merge. Every readiness check must compare the recorded base with the prerequisite's current candidate.
- Build in two steps: first start, rebuild and proof with merging one by one; then the combined click.

## Later
Several unrelated prerequisites, moving a Task in a chain, starting before the prerequisite is Ready, merging without the person.
