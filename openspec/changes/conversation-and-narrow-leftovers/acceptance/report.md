# Acceptance report

2026-12-27, demo mode (`?demo=m8`), headless Chrome with its own profile, real mouse, touch and key events. Built from `fcdfb5b`; "before" is `ea7a76f`. No page errors in the console.

**7 pass, 4 fail (6, 7, 9, 11).** In 6, 7 and 11 the behaviour asked for works; they fail on overlapping or cut text.

| # | Result | Seen |
|---|---|---|
| 1 | **Pass** | Task #9: Thread output and Checks tab are clean text with line breaks, no `[32m`, light and dark. [thread](shots/01-thread-output-light.jpg), [checks](shots/01-checks-dark.jpg) |
| 2 | **Pass** | The 40-line command starts at two visual lines with "Show full command, +38 lines"; open, close, open works and its top doesn't move. See problem 3 on the count. [collapsed](shots/02-preview-closeup.jpg), [open](shots/02-expanded-dark.jpg) |
| 3 | **Pass** | Tasks #17 and #9 say "Ask" and "询问", also in the note "Effective mode: Ask", without "(default)". [en](shots/03-task-17-en-light.jpg), [zh](shots/03-task-17-zh-dark.jpg) |
| 4 | **Pass** | At 400×860 both branches and all six features have their full names, no overlap, no sideways scrolling, en / zh, light / dark. A touch swipe scrolls the list. [en](shots/04-en-light-a.jpg), [zh dark](shots/04-zh-dark-b.jpg) |
| 5 | **Pass** | By touch: feature, back link, branch, filters and More → "Show all"; the inspector, dimming and sample dots are right. The only movement is a 4 px shift when the breadcrumb appears, and the sample dots under the selected row. [feature](shots/05-feature-selected.jpg), [filter](shots/05-en-filter2.jpg) |
| 6 | **Fail** (dialog text) | Keyboard works: Tab reaches the Tree, arrows follow the visible order with a visible ring, Enter opens, `M` moves the feature, the list shows the new place and focus stays on it. But at 400 px the dialog's English hint breaks inside a word, "Arr / ow keys". [ring](shots/06-en-ring.jpg), [dialog](shots/06-en-dialog.jpg), [moved](shots/06-en-moved.jpg) |
| 7 | **Fail** (880–980 px) | 1000 → 380 → 1000 in 20 px steps: one switch each way (list at 700, columns at 720), selection kept, no flicker. But between 880 and 980 px the three columns overlap and names shrink to "Recor…", "R…". The same happens before this change. See problem 1. [900](shots/07-900.jpg), [640](shots/07-640.jpg) |
| 8 | **Pass** | 760, 900, 960, 1024 and 1440 px, en / zh, against `ea7a76f`: the only pixel differences are in the rotating "working" mark. [new](shots/08-1440-new.jpg), [before](shots/08-1440-old.jpg) |
| 9 | **Fail** (400 px en) | At 1280 px, en / zh, row, sidebar and panel show the reset time. At 400 px in English the conversation row is cut to "Review waits until…", without the time (status 112 of 137 px). Chinese and the expanded sidebar show it. At 400 px the panel's English title takes three lines beside the status, as before this change. [row en](shots/09-en-400-row.jpg), [row zh](shots/09-zh-400-row.jpg), [panel 400](shots/09-en-400.jpg), [1280](shots/09-en-1280.jpg) |
| 10 | **Pass** | Move dialog fully Chinese apart from the demo's own names. A feature without samples (`decisions=none`) says "此功能尚未关联样例。" once. [dialog](shots/06-zh-dialog.jpg), [empty](shots/10-empty-400.jpg) |
| 11 | **Fail** (trunk sentence) | With the Task panel open (it sits below the list), in zh and dark, also at 375 and 320 px, every name is readable. But the trunk sentence above the list is cut with "…" at 400 px; the rest is only in a hover title, which touch doesn't have. The list has no trunk column to show it instead. [panel](shots/11-zh-dark-400-panel.jpg), [sentence](shots/11-trunk-tap.jpg) |

## Problems outside the steps, ranked

1. **The Tree is unreadable in windows of about 880–980 px.** The detail rail is beside the map there, which leaves it 477–577 px, under the 640 px in the design, but `isTreeList` (`apps/web/src/state/board-tree-list.ts`) also asks for the rail to be below the map. Its comment says the rail moves below before the columns get too narrow; it doesn't. The new requirement says a map too narrow for three readable columns becomes one column. [shot](shots/07-900.jpg)
2. **Tab leaves the Move dialog.** After "Cancel" the focus goes to the sidebar behind the modal. The dialog doesn't trap focus, and didn't before.
3. **The collapsed preview can hide one line more than it says.** The first line wraps into two, so the second command line is clipped, yet the count is "+38 lines" with 39 lines unseen. It is the component approval cards use. [shot](shots/02-preview-closeup.jpg)
4. **On a phone the list gets about 305 of 860 px.** Six of eight rows show, and the list and the rail scroll separately. [shot](shots/04-en-light-a.jpg)
5. **The Move dialog's "Cancel" touches the dialog's right edge** at 400 px. [shot](shots/06-en-dialog.jpg)
6. **Older:** the sidebar's second line is cut mid-letter without "…" ("Permission to run the migration che"). [shot](shots/08-1440-new.jpg)

## Verdict (Claude, after review)

**Accepted after fixes.** I looked at each fix in headless Chrome on the built demo.

- Steps 6 and problem 5: the Move dialog's hint breaks between words and "Cancel" has its margin. [shot](shots/fixed-move-400.jpg)
- Step 7 and problem 1: the width of the map alone decides now, with the limit at 600 px. Windows of 880–980 px get one column; at 1024 px the map has 621 px and keeps three. [shot](shots/fixed-board-900.jpg)
- Step 9: the row says "Review at 02:17". [shot](shots/fixed-row-400.jpg)
- Step 11: the trunk sentence wraps in one column. [shot](shots/fixed-board-400.jpg)
- Also seen: the dark "More" menu fixed with `board-and-merge-leftovers`. [shot](shots/fixed-menu-dark.jpg)

Problems 2, 3, 4 and 6 are in `openspec/ideas.md`.
