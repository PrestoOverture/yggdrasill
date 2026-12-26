# Acceptance report: updates-through-quota

2026-12-27, at `29ac51b`. **Steps 2–8 pass. Steps 1 and 9 fail on truncated text:** where the line is narrow, the time of the reset is cut off.

## Setup

- Server from this worktree after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and the data dir in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, port 47413, `YGG_WORKER_ADAPTER_DIR` in the temp `HOME`.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`; `agents.json` only sets the fake agent's gate variables. Before the first message `/api/agents` gave `claude` and `codex` `resolvedCommand: <temp>/bin/npx`. The Codex Worker ran a stand-in adapter (`--m8-role=worker`) in the adapter dir.
- Coordinator: Claude Code. Worker: Codex. Tasks were dispatched by typing the fake agent's `M8 [...]` message; Workers were held with `gate:<file>.txt`; limits came from the fake agent's failure files.
- Headless Chrome with its own profile, driven over CDP with mouse and key events. Sessions and deliveries were read from the database.
- I added a one-feature `.yggdrasill/board.json` to the temp project by hand, so the Board had something to show.
- Step 1 used a reset 240 s ahead instead of about 90 s, to fit steps 2, 3 and 9 into the same wait.

## Steps

| # | Result | Seen |
|---|---|---|
| 1 | **Fail** (sidebar) | Row, Task panel and Board rail show "Review waits for the usage limit, until 01:31"; the banner shows "Coordinator quota exhausted … Limit resets: 01:31". In the sidebar the line is cut to "Review waits for the usage limit, ur", so the time is only in the hover tooltip. [conversation](shots/1-conversation.png), [sidebar](shots/1-sidebar-truncated.png), [panel](shots/1-task-panel.png), [rail](shots/1-board-rail.png). A later Task with no feature showed the line under "Not tied to a feature" on the overview. [overview](shots/1-board-overview.png) |
| 2 | **Pass** | Merge tab: "Coordinator review is still in progress. You can still merge this candidate after confirming." Merge asks "Confirm Merge without checks", then "Not reviewed yet — Merge anyway?". After Cancel the Task still waited, `main` was unchanged and no session was added. [tab](shots/2-merge-tab.png), [first](shots/2-confirm.png), [second](shots/2-confirm-unreviewed.png), [cancelled](shots/2-cancelled.png) |
| 3 | **Pass** | Restarted at 01:27:50. After a reload: the same line and "Limit resets: 01:31"; still 1 coordinator session, the review still queued. [shot](shots/3-after-restart.png) |
| 4 | **Pass** | Page untouched. 01:30:55 "Reviewing" and the banner gone, 01:30:56 "Ready". One new session (2 in total), which got the review of #1 once, then one Task update. Verdict `approved`, not "not reviewed". [shot](shots/4-reviewed.png) |
| 5 | **Pass** | "until 01:33"; at 01:32:51 it became "until 01:35", banner too. Exactly one new session at that time (the 3rd), its briefing failed, none after it until step 7. [first](shots/5-first-wait.png), [second](shots/5-second-wait.png). The second time wasn't waited out: step 7 used this wait. |
| 6 | **Pass** | "Limit reached: 01:34" and no reset time. #3 went to Ready; the panel says "Not reviewed — the coordinator errored or could not start a turn". Database: `not_reviewed`. [list](shots/6-not-reviewed.png), [panel](shots/6-panel.png) |
| 7 | **Pass** | Sent "Are you there?" while #2 waited for 01:35. One new session (the 4th). The message was in its briefing only, answered "Acknowledged" (the fake agent's briefing reply); the review of #2 was delivered once (`approved`) and then one Task update. #2 is Ready. [shot](shots/7-answered.png) |
| 8 | **Pass** | "Coordinator quota exhausted / Model: Agent default / Choose another model in the profile / Limit reached: 01:34 / 1 message is waiting for the coordinator." with "Try again". [shot](shots/8-spend-limit.png) "Try again" with the agent working delivered the message and the waiting update of #3 once each. |
| 9 | **Fail** (400 px row) | The new texts are Chinese: "审查等额度恢复，01:31 后继续", banner "限额恢复时间： 01:31". No horizontal overflow. At 400 px the conversation row is cut to "审查等额度恢复，…", without the time. Also English in the Board rail: "No samples yet." above "暂无样例。" (older than this change). |

Step 9 shots, 1280 px: [conversation](shots/9-zh-initial-1280.png), [panel](shots/9-zh-panel-1280.png), [merge tab](shots/9-zh-merge-1280.png), [confirm](shots/9-zh-confirm-1280.png), [board](shots/9-zh-board-1280.png), [rail](shots/9-zh-rail-1280.png). 400 px: [conversation](shots/9-zh-initial-400.png), [row](shots/9-zh-row-400.png), [sidebar](shots/9-zh-sidebar-400.png), [panel](shots/9-zh-panel-400.png), [merge tab](shots/9-zh-merge-400.png), [board](shots/9-zh-board-400.png), [rail](shots/9-zh-rail-400.png).

"Once" for the whole run: 6 coordinator sessions, each started by the first message, a reset time, a person's message or "Try again".

## Problems outside the steps, ranked

1. **The Merge tab and its confirmation contradict the wait:** "Coordinator review is still in progress…" while nothing runs until the reset. No time is given there. [shot](shots/2-confirm-unreviewed.png)
2. **The long status squeezes the Task panel's title:** at 1280 px in English "Write note A" breaks into three lines. [shot](shots/1-task-panel.png)
3. **A waiting Task still counts as working:** sidebar group "Working", "1 working" under the composer, "Working 1" and "Notes · Working now · #1" on the Board, "Working now" in the rail. [shot](shots/1-board-rail.png)
4. **The "Reviewing" timer includes the wait:** right after the reset the row said "Reviewing 4m 12s" for a review that took about a second.
5. **Older, seen on the way:** at 400 px the Board's "Move" button covers the feature name, so a tap on "Notes" opens the move dialog, which is in English also in Chinese ("Move “Notes”"); branch and feature names are squeezed to "p.", "C…". [shot](shots/9-zh-board-400.png)
6. **Older:** the sidebar and Ready list show "Checks unavailable" for #3 and don't say that it wasn't reviewed.

## Verdict (Claude, after review)

**Accepted after one fix.** Steps 1 and 9 and problem 2: lists, the Task row and the panel's label now say "Review waits until 01:31" ("01:31 后审查"), about two thirds of the cut length; tests cover both languages. The new text is looked at in the browser with the acceptance of `conversation-and-narrow-leftovers`.

- Problem 1: the Merge tab and the confirmation now say that the review isn't finished, which is true in both cases.
- Problems 3, 4 and 6 are in `openspec/ideas.md`.
- Problem 5 and the English "No samples yet." went into `conversation-and-narrow-leftovers`.
