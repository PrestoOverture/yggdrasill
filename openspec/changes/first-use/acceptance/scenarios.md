# Acceptance scenarios

Headless Chrome, mouse and keyboard only, 1440×900, a live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`. Run A to D once with a Chinese and once with an English browser.

## A. Language
1. Open the pairing link with a Chinese browser. Expected: everything, the pairing screen included, is in Chinese.
2. Write half a message, then choose English in Settings. Expected: English at once; the half message is still there.
3. Reload. Expected: still English.
4. Open with `?lang=zh`. Expected: Chinese on that page; without it, English again.

## B. Empty folder
1. Add an empty folder. Expected: a plain sentence and an offer to create the repository.
2. Decline. Expected: no project; no `.git` in the folder.
3. Add it again and accept; click twice quickly. Expected: one project, its conversation opens.
4. Add a folder that holds files. Expected: after accepting, the files are untracked and unchanged.
5. Run `git init` in a third folder and add it. Expected: the offer names the missing first commit.
6. Add a subfolder of a repository, the home folder and a path that doesn't exist. Expected: each is refused with its reason and without an offer.

## C. Board
1. Open the Board of the new project. Expected: "no Board yet", no error.
2. Without a coordinator, click "Draft the board". Expected: Settings → Agents opens.
3. Choose a coordinator with a named model, then draft. Expected: no dialog; the status names agent and model.
4. Choose a model that doesn't exist, then draft. Expected: the Board shows the reason, "Draft again" and a button to the agent settings.
5. Follow the link to History. Expected: the error is visible without scrolling; the briefing is collapsed.

## D. Leftovers
1. Look through the sidebar, wide and as a drawer. Expected: no Files section and no gap where it was.
