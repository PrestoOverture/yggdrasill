# Acceptance scenarios

Headless Chrome, mouse and keyboard only, 1440×900 and once 900×700, a live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, real agents, a new empty project. Stay in Board mode from the start. Every forced switch to the conversation is a failure.

## A. First request
1. Send "做一个稍后读，能存链接、标记已读、搜索" from the empty Board. Expected: the Board stays; it says that the coordinator is working.
2. Look away for two minutes. Expected: a question card on the Board, a number on the project and in the tab title. Answer "可以" there. Expected: a Task starts.
3. Write half a message, switch to the conversation and back. Expected: the half message in both; no loading screen; the unread mark went away.

## B. Several requests
1. From a feature card use "Ask an agent": "标题自动抓取，别让我手填". Then send "加标签" and "导出成 markdown" right away. Expected: still on the Board; no chain of three Tasks that each wait for a Merge.
2. Compare the sidebar with the Board's Working count. Expected: the same Tasks count as working.
3. If a worker asks something, look at the map. Expected: it waits for the person, once, and doesn't read "Working now".

## C. Merge
1. Ask for a change that alters how stored data looks. Expected: the Ready card says what to do before merging.
2. Open the Diff. Expected: the list of files with counts first, lock files folded at the end, long lines readable; each file can be reached with one click.
3. Merge from the Board. Wait five minutes. Expected: no Task that nobody asked for.

## D. Leftovers
1. After all Tasks have ended, list the processes of the run. Expected: none from a Task's checkout.
2. Open Settings → Agents. Expected: agents that couldn't be checked are one collapsed line.
