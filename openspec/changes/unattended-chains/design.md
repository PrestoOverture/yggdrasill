# Design: Tasks that build on unmerged work

Decided in a roundtable of Claude, Codex and Gemini on 2027-01-02 (`roundtable/`). The person had agreed beforehand that the seats build what all three accept and leave the rest to them.

## Decisions

1. **Start.** A Task with `dependsOn` starts when every prerequisite has merged or is *cleanly Ready*, and the unmerged ones form one line. Its worker starts on the newest candidate of that line. Cleanly Ready: confined checks passed, the review approved, attached acceptance passed, no message waits, no host check runs, no decision is open. Two unmerged prerequisites side by side wait until one line is left. No base is ever made that nobody checked.
2. **What is kept.** With each attempt the server stores the prerequisite and the exact candidate it builds on. A Task's own change is always "recorded base → its tip".
3. **Proof.** The candidate's only parent is the prerequisite's candidate. Checks run on the whole tree. The diff, the review, the flags and the revert control compare with the prerequisite's candidate, so they show this Task alone. A hidden package needs that candidate as its checked base. "Ready on top of #2" promises: once #2 merges unchanged, exactly this commit can merge without a rebuild. Nothing counts as merged or verified on the Board before.
4. **Change below.** As soon as a lower Task gets a message, is reworked or rebuilt, all above it leave Ready and can't be merged. Workers that run there finish their turn. When the lower Task is cleanly Ready again, each one above is rebuilt from the bottom up: its own change is merged onto the new candidate with the recorded base *named as the merge base*. A plain merge would take the old version of the lower work back in. No worker turn is needed unless it conflicts. The Task's checkout moves to a commit on the new candidate, which becomes its recorded base; the earlier tip stays under a ref. Until the checkout has moved, every build names the old base. A worker turn that a restart cut short is finished on the old checkout first. Same content below (only the message changed, say): new commit and checks, the approval stays under the present rule. Changed content: a fresh review.
5. **Lower Task discarded, cancelled or failed.** Those above keep their work and wait; the coordinator is woken once for the whole line and either moves the work to the branch, which means rebuild, checks and review, or discards it. The coordinator's way to give work up is to cancel the Task, which keeps it until the person discards it. A Task that only failed its checks is still alive: those above wait, and nothing moves. The server never decides that.
6. **Merge.** One commit per Task. Each Task can be merged alone once the one below has merged; until then its button says "Merge #2 first". When the whole line up to a Task is cleanly Ready and nothing in it needs a confirmation, a second button merges the line, "Merge #2 to #5". It lists every Task with its commit and its note before Merge, and is consent for exactly these commits. They land one by one. At the first refusal or changed candidate it stops, says what has merged, and the rest needs a new click.
7. **Limits.** At most five unmerged Tasks in a line, the lowest included, and six per project that build on unmerged work. Work that builds on nothing goes first when slots are short. One such candidate is built at a time per project. Worker slots stay as they are. No setting.
8. **The coordinator** cuts Tasks by what the person may want to accept, refuse or take back on its own. It uses a line when such a part needs another, and doesn't join them only to save clicks: in the trial of 2027-01-02 it cancelled a line of five and made one Task, because every step would have waited for a Merge.

## Left for the person

Both are built in the narrower way, which every seat accepts, and can be widened later without redoing anything.

- **Projects without configured checks.** Built: no line on unchecked work. Codex and Claude would allow it with an approved review, because a new project is where somebody leaves work for the night. Gemini objects: unchecked work on unchecked work multiplies the waste.
- **When the next single Merge button works.** Built: once the lower Task has merged. Gemini and, in round 2, Claude would enable it as soon as the lower one was clicked. Codex objects: a remembered click can be taken back or fail.

## Alternatives

- Start when the prerequisite's worker stops: rejected, the code below is most likely to change then.
- A base made from several unmerged candidates: later, if it is missed. Nobody would have checked it.
- One larger Task instead of a line: stays right for one decision. It can't be refused in parts.
- Merge without the person: out of scope.

## Risks

- A candidate that looks Ready on a base that no longer exists. Every place that decides on Ready or Merge compares the recorded base with the lower Task's present candidate, also after a restart, and late results of an older build are dropped.
- Work that was refused below comes back through a merge with the wrong base. A test holds this case.
- The early click on an upper Task rebuilds it on the branch and takes the lower work along. The server refuses it, not only the button.
