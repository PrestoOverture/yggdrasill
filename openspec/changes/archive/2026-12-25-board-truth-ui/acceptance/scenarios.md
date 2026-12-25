# UI acceptance scenarios: Board truth

Written before the implementation was read. Run by a worker that did not write the code, in headless Chrome, as an impatient user: mouse and keyboard only, no API calls to get past a step. Report pass or fail for each step with a screenshot, and note anything confusing even if the step passes.

**Demo (D):** the built web app with `?demo=m8&view=board`, once in English and once with `&lang=zh`, at 1280×800. The handoff lists how to reach each state.
**Live (L):** a server on a clone of `main` with a fresh data folder and its own port. Prepare the test project with Git and files as needed, then act only through the UI.

## Publication

1. D+L. With no unpublished edits, the header shows no badge.
2. L. Move a feature by dragging it. A quiet badge appears with "Commit to main", and `git log` shows no new commit.
3. L. Double-click "Commit to main". Exactly one commit is added, it changes only the Board file, and the badge disappears.
4. L. Move a feature, edit `.yggdrasill/board.json` by hand without committing, then click the badge. The refusal names the file, the badge stays, and the hand edit is intact. Undo the edit and click again: it publishes.
5. L. Move a feature, then commit a different Board by hand. The badge turns amber. Open it: two versions with their revisions and three choices. Close it with Escape: nothing changed.
6. L. Choose to keep the Board edits. The badge goes back to quiet, and publishing works. Repeat step 5 and choose the branch version: the Board shows the hand-committed content.
7. L. With the choices open, commit once more by hand, then pick a choice. The refusal is readable and the choices refresh.

## Counts

8. D. Click each of the five pills in turn, in Tree and in Graph. The number of highlighted features equals the count each time, and no node moves. Click again to clear.
9. D. Planned includes a feature that no Task names, and Problems counts a feature whose only problem is its Task. Both are highlighted.
10. D. "N Tasks merged" is its own line. Open the list, choose a Task, go back. The Merged pill keeps its own number.
11. D. With Verified at zero, the reason shows on hover and on keyboard focus.

## Nothing waiting

12. D. With no approval, question or Ready Task, the rail says "No decisions pending" and lists facts. Click each fact: the matching features are highlighted, or the Problems filter opens. Nowhere does it say that nothing needs you.
13. D. While a question waits, the line is gone. Answer it: the line comes back.

## Checks and tests

14. D. See each state: checks not set up, report problem, runner error. Each has one button. Healthy checks show nothing.
15. L. In a project without a test command, click "Ask coordinator to configure" twice quickly. One message arrives in the conversation, the Board stays where it was, and the button shows that it was sent.
16. L. In a project without a coordinator, the same button leads to agent settings.
17. D. A feature with unbound tests lists them in its rail. Expand, collapse, and ask for a binding.

## Older binding and wording

18. D. "Checked with frozen binding (rev N)" shows on the Ready entry in the Board rail, the Ready card in the conversation, the Task panel and the sample detail, all with the same number. Merge needs no extra step.
19. D. A passing sample without proof says "Passed · unverified" with one line of explanation. Search every visited page for "unfalsified": no hits.

## Coordinator approvals (35.1–35.3, first live run)

20. L. Get a real coordinator to ask for a command approval. It appears on the Board as the coordinator's, with its purpose. Allow it once from the Board: the card settles in the Board and in the conversation.
21. L. While an approval blocks a review, the Task says that its review waits for the approval, and "Show approval" goes to the card from the Board and from the Task panel.

## Everywhere

22. D. Repeat steps 5, 8, 12, 14 and 18 in Chinese and at 720×800. No English left in the new texts, nothing cut off, nothing overlapping.
23. D. Reach and use every new control with the keyboard alone, with a visible focus.
24. D+L. The browser console shows no errors.
