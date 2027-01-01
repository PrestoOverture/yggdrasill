# Acceptance scenarios

Headless Chrome, mouse and keyboard only, Chinese interface. 1 to 7 in the demo, 8 to 12 on a live server on a clone of `main`, with a new project that has a test command, coordinator and worker on the account "Work".

1. Look at a line of four in the conversation, one of them waiting. Expected: each says in Chinese what it waits for or builds on; no English is left.
2. Two Tasks are Ready in a line. Look at the upper one. Expected: "On top of #n"; its Merge button is off and says which to merge first; the lower one can be merged.
3. Open the list behind "Merge #a to #b". Expected: every Task with its commit subject and its note, in order. Close it. Expected: nothing was merged.
4. Click it. Expected: all merge in order, each row says so.
5. A line in which one Task needs a confirmation. Expected: no button for the line, and the reason names that Task.
6. A line that stops after the first. Expected: a notice says what merged and why the next didn't; the rest is still Ready.
7. Open the upper Task's diff, switch to the whole line and back, in a narrow window too. Expected: clear which one is shown; nothing overlaps.
8. Leave five requests for the night that build on each other. Don't click for as long as it works. Expected: several Tasks in a line, each Ready in turn, no question, no approval.
9. In the morning: look only at the interface. Expected: clear within half a minute what is done and what one click does. Merge the line with one click. Expected: one commit per Task, in order, nothing else.
10. Start the app and use it. Expected: it works.
11. A second line of three. When all are Ready, send the lowest a change. Expected: the two above leave Ready at once, then come back by themselves, reviewed again, with the change in them.
12. Discard the lowest of a line. Expected: the coordinator says what happens to the others; nothing is lost or merged without a click.
