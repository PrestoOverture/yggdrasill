# Acceptance scenarios

Headless Chrome, mouse and keyboard only, Chinese interface. 1 to 7 in the demo, 8 to 13 on a live server on a clone of `main`, with a new project, coordinator and worker on the account "Work".

1. Look at a Task that works, in the conversation and on the Board, then open its panel. Expected: the number of changed files in both; after a while of thinking also the last finished step and how long ago. The panel opens at the newest step, with the brief folded.
2. Open the Diff tab of a Task that still works. Expected: the changes so far, marked as unfinished. When it is Ready, the final diff replaces them without a reload.
3. A Task was interrupted and the coordinator handles it. Expected: the row, the sidebar and the Board say so; it isn't counted under "Needs you". When the coordinator leaves it, it is.
4. Sidebar with Tasks that work, are Ready, wait and have ended. Expected: what needs the person comes first; merged ones are under Done, cancelled and discarded ones under Closed, both folded; each count agrees with the other places that show it.
5. One message reaches three Tasks. Expected: a chip for each; each opens its Task.
6. Board with a feature built by two Tasks, one with only some samples independently proven, and a deferred one. Expected: both Tasks are named; the text counts passes, not missing proof; deferred ones aren't counted as open work.
7. Add a project whose folder doesn't exist. Expected: it offers to create it, and creates nothing before the click. Cancel, and try again with a name of spaces and Chinese characters.
8. Give a request of medium size. Look only at the conversation until it is Ready. Expected: no minute in which nothing on the screen changed; no English left.
9. During the work open the Diff tab, switch between tabs and Tasks, fold and unfold the brief. Expected: the files changed so far, as in the project's folder; nothing jumps.
10. While the coordinator plans, look at the header. Expected: its last step and the time change.
11. Ask for a change in a Task's title and scope while it works. Expected: title, brief and work agree afterwards.
12. A project with two packages that each have tests, set up by the coordinator. Expected: the Board names the cases of both, and the coordinator writes no report of its own.
13. Read the coordinator's answers of the whole run. Expected: each says what happens next or what the person has to do, without internal words.
