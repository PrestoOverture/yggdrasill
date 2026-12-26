# Acceptance report: board-and-merge-leftovers

2026-12-27, at `33cdacc`. **Steps 1–9 pass.** One older defect makes the More menu unreadable in the dark theme, which is where step 7 starts (problem 1).

## Setup

- Server from this worktree after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and a fresh data dir in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, port 47523, `YGG_WORKER_ADAPTER_DIR` in the temp `HOME`.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`; `agents.json` only sets the fake agent's variables. Before the first message `/api/agents` gave `claude` and `codex` `resolvedCommand: <temp>/bin/npx`. The Worker (Codex) ran a stand-in adapter (`--m8-role=worker`) in the adapter dir.
- Throwaway repo with a `.yggdrasill/board.json` of four features in two branches; its test command sleeps for the seconds in a file (0 while Tasks were built, 40–50 for steps 5 and 6).
- Headless Chrome with its own profile and a dark color scheme, driven over CDP with mouse and key events. "Terminal" steps were `git` commands.
- Coordinator: Claude Code. Tasks were dispatched with the fake agent's `M8 [...]` message.

## Steps

Times are from the return of `git commit` or `git checkout` to the text on the untouched page.

| # | Result | Seen |
|---|---|---|
| 1 | **Pass** | "Write a note" became "Write one note" and HEAD `c0dd02e` after 2.3 s. [before](shots/1-before.png), [after](shots/1-board.png) |
| 2 | **Pass** | The drag gave the quiet badge "Commit to main". After the commit, amber "Board versions differ" in 1.5 s; its panel shows "Your Board edits · Revision 2 · commit 7f09fe4" and "On main · Revision 1 · commit b2f6811" with the three choices. [quiet](shots/2-drag.png), [amber](shots/2-badge.png), [panel](shots/2-panel.png) |
| 3 | **Pass** | Source commit: "HEAD 0511847" after 1.9 s. To another branch: "HEAD b2f6811" after 1.7 s. Back: "HEAD 0511847" after 1.7 s. [commit](shots/3-commit.png), [other](shots/3-side.png), [back](shots/3-back.png) |
| 4 | **Pass** | Six commits about 0.4 s apart: two `board` notices and two `board/scene` requests, 2 s apart. No request and no notice in the following 65 s; the header showed the last commit. [shot](shots/4-after.png) |
| 5 | **Pass** | #1 merged, #2 showed "Merges when checks pass · Take back". After Take back, the tray, the Task row and the Board's "Ready to merge" group say "Checks run again, then you can merge"; no Merge button for #2 anywhere. [before](shots/5-ready.png), [waiting](shots/5-waiting.png), [row and tray](shots/5-row.png), [board](shots/5-board.png). Demo `merge=taken-back`: #19 reads the same in the group, without Merge. [demo](shots/demo-taken-back.png) |
| 6 | **Pass** | About 40 s after the click Merge was back by itself in the row, the tray and the group ("Checks passed", "Review approved"). One click on the group's Merge: `main` got "Merge Task #2: Add note two". [conversation](shots/6-conversation.png), [board](shots/6-board.png), [merged](shots/6-merged.png) |
| 7 | **Pass** | "1 file belongs to no feature / src/cli.ts" in the rail; no feature was dimmed (only "Audit log" is faint, as it was before the click). Choosing the entry again closes the list, and so does "Show all". [menu](shots/7-menu.png), [list](shots/7-unmapped.png) |
| 8 | **Pass** | "3 features · 1 failed · 1 stale · 4 unverified" and "3 features · 1 untested · 3 unverified", with nothing verified. [shot](shots/8-none.png) |
| 9 | **Pass** | Chinese at 1440 and 720 px, no horizontal overflow; only names and repository content are English (and Git's diff summary, problem 3). Step 2: "提交到 main", then "看板有两个版本" after 1.6 s. Step 5 (#3 and #4, live): "正在重新检查，通过后可以合并" in the row, tray and group; "合并" came back and one click merged #4. Step 7: "1 个文件不属于任何功能", "显示全部" closes it. Step 8: "… 4 项未验证", "… 3 项未验证". |

Step 9 shots:

- Step 2: [quiet](shots/9-2-quiet.png), [1440](shots/9-2-wide.png), [720](shots/9-2-720.png)
- Step 5: tray [1440](shots/9-5-conversation-wide.png) [720](shots/9-5-conversation-720.png), row [1440](shots/9-5-row-wide.png) [720](shots/9-5-row-720.png), board [1440](shots/9-5-board-wide.png) [720](shots/9-5-board-720.png), Merge back [conversation](shots/9-6-conversation.png) [board](shots/9-6-board.png)
- Step 7: menu [1440](shots/9-7-menu-1440.png) [720](shots/9-7-menu-720.png), list [1440](shots/9-7-unmapped-1440.png) [720](shots/9-7-unmapped-720.png)
- Step 8: [1440](shots/9-8-none-1440.png), [720](shots/9-8-none-720.png)

## Problems outside the steps, ranked

1. **The Board's "More" menu cannot be read in the dark theme** (older, from `fb94453`): near-white text `rgb(230, 235, 242)` on white. `.board-more-menu` in `apps/web/src/styles.css` uses `var(--bg-elev, #ffffff)`, and `--bg-elev` isn't defined. "Unmapped files" is in this menu, in both languages. [shot](shots/7-menu.png), [中文](shots/9-7-menu-1440.png)
2. **A Task whose checks only run again still counts as working:** sidebar group "Working" / "进行中", "1 working" under the composer, "Working 1" and "List notes · Working now · #2" on the Board, next to "Checks run again, then you can merge". [shot](shots/5-board.png)
3. **The Ready card shows Git's English diff summary in the Chinese page:** "1 file changed, 1 insertion(+)" (older). [shot](shots/9-6-board.png)

## Verdict (Claude, after review)

**Accepted.** All nine steps pass.

- Problem 1 is fixed: four rules used a colour that was never defined (`--bg-elev`); they now use `--surface`. Not looked at in a browser again.
- Problems 2 and 3 are in `openspec/ideas.md`.
