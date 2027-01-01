# Acceptance scenarios

Headless Chrome, mouse and keyboard only, a live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, real agents. The project is a fresh clone of an English open-source repository with `fix: …` subjects (`json-server`), with its own `user.name` and `user.email`. The person writes Chinese.

## A. One Task
1. Ask for a small option in Chinese. While it runs, add a requirement with `#1`. Expected: a second worker turn.
2. Open the Merge tab. Expected: an English subject in the repository's style that covers both turns, the repository's author, "1 commit".
3. Merge. Expected in `git log --graph`: one new commit, no merge commit, no `Ygg-` text, no `.yggdrasill/board.json`.
4. Look at the Board. Expected: the results of the merged Task are there; no "Commit to main" badge.

## B. Edit
1. Change the subject of a Ready Task and try Merge before saving. Expected: disabled, with the reason.
2. Save. Expected: checks run again, no new review, Ready with the new subject. Merge. Expected: that subject in `git log`.

## C. Two Tasks
1. Have two Tasks Ready and click Merge on both. Expected: two commits in a straight line, each checked on the one before it.
2. Leave an uncommitted edit in `README.md` during this. Expected: unchanged afterwards.
3. Look for leftovers. Expected: no `ygg/` branch and no worktree of the merged Tasks.

## D. Board
1. Share the Board from the menu. Expected: one commit with only the Board file. Merge another Task. Expected: its commit doesn't touch the file, and the badge counts the pending edits.
2. Delete the file in a commit by hand. Expected: no amber badge; the Board is still there; the next Merge works and doesn't bring the file back.
