# Acceptance scenarios

Headless Chrome, mouse and keyboard only, a live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, a small new project, the real `agy` with a Neon model.

1. Open Settings → Agents. Expected: Antigravity is listed as signed in, with its models, although `agy` isn't on PATH.
2. Choose it as the coordinator with Gemini Neon. Expected: it is also the first worker, without a note that it will ask before acting.
3. Ask for a small web page in Chinese, with one open point. Expected: a question card; after the answer a Task starts and no approval is asked.
4. While the worker runs, stop the server and start it again. Expected: the Task goes on or can be continued, with its work kept.
5. Ready. Expected: checks ran, a review by the coordinator, an English or repository-style commit message. Merge. Expected: one commit by the repository's author.
6. Give the coordinator Claude Code and the worker Antigravity, then the reverse, with one small Task each. Expected: both work.
7. Look at the processes and at `~/.gemini`. Expected: no process from the run is left, and the person's settings there are unchanged.
