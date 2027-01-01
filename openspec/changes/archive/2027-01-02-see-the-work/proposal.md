# See the work

## Goal

The person can tell at a glance what is being done, what was done last and whether it needs them. Two trial users on 2027-01-02 (`trial/report-i.md`, `trial/report-j.md`) got working software without a rescue by hand or an approval, but both said "fix first, then use", for the same reason: minutes that only read "Thinking…", an empty Diff tab while a worker writes, "Needs you" for something the coordinator was already handling, and counts on the Board that contradict what happened.

## Constraints

- Sonnet 5.6 for Codex: group 1 (`apps/server`, `packages/protocol`, additive). Gemini: group 2 (`apps/web`), after group 1 and after the web group of `unattended-chains`.
- Cause of the silent minutes: an agent writes the input of its next tools for 30 to 70 seconds without any event, and then the tools end at once. So the present step alone says nothing; the last finished one does. It must work for every agent, not only Antigravity.
- Facts come from events and Git, never from what an agent claims. No commands, paths or text of an agent in the activity itself.
- The rule that solid green needs independent proof stays. Only the words of the overview change. The person approved this on 2027-01-02.
- Out of scope: time estimates; relations drawn without being asked; the language of a first visit (it follows the browser; the testers' headless browser reports English); the native folder picker, which the trial runs switch off.

## Capabilities

### Modified Capabilities

- `tasks/lifecycle`, `coordinator`: activity with the last step; who handles an interrupted Task; words
- `tasks/checks`: several test reports
- `board/work-status`, `board/scene`: Tasks that built a feature; wording of passes; deferred features
- `projects`: a folder that doesn't exist yet
- `web/conversation`, `web/shell`, `web/task-panel`, `web/board`: how all this looks

## Success Conditions

1. A test with a fake agent that is silent for a while after two edits: the Task reports "thinking" together with the kind and time of its last finished step and the number of files changed in its checkout, and the count matches `git status`. The same for the coordinator without a file count.
2. A test reads a running Task's diff: it holds edited, new and deleted files of the checkout, uncommitted ones too, leaves the checkout's index untouched, and is marked as unfinished. After the worker ends, the candidate's diff replaces it.
3. A test lets a Task's checks fail for a reason the worker can't repair: while the coordinator has the wake or works on it, the Task isn't counted as needing the person; if the coordinator ends its turn without acting, or there is none, it is.
4. A test runs a command that writes two reports for two packages into the folder for reports: all cases count, each bound to the right file, also when both packages have a test file with the same relative path.
5. A test lands two Tasks one after the other on one feature: both are listed as merged for it.
6. Web tests in both languages for the texts below and for the sidebar groups.
7. In the demo and live with the account "Work": nobody looking at the conversation, the Board or the panel sees a minute of work without something that changed.
