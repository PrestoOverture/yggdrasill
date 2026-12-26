# Design

## Outside commits

The Board compares its own version with the branch only when a scene is requested, and nothing asks for one after a commit in a terminal. So the badge is old until the Board is loaded again.

While at least one browser is connected, the server looks at each project's Git folder every two seconds: the size and modification time of `HEAD`, the file of the current branch, `packed-refs` and, if there is one, the list of the reftable. That is a few `stat` calls and no process. When something differs from the last look, it reads the branch tip once. If the tip or the branch changed, it sends the existing `board` notice, and the page reloads the scene as it does today.

- The first look after a start or after the first browser connects only remembers the state; a page that connects loads the scene anyway.
- The app's own commits also change these files. The notice after them finds the scene unchanged, since the scene cache is keyed by the branch tip, so nothing is compiled twice.
- For a linked worktree the files are found through Git's own answer for the Git folder and the common folder, asked once for each project.
- A folder that is gone or unreadable is skipped without an error.

File watchers were the alternative. They differ between systems, miss events on some, and need care when Git replaces a file; the check is cheap enough.

## A Merge that was taken back

After a click is taken back, the rebuild runs on and the Task is "Working" until it is Ready again. The tray and the Board's group list Ready Tasks and Tasks with a remembered click, so it drops out of both for a minute or two. Now a Task whose finished work is only being rebuilt and checked again stays in both places with one line, "Checks run again, then you can merge" ("正在重新检查，通过后可以合并"), and no Merge button.

The web app already recognises a rebuild (`mergeRebuild`). If that isn't enough to tell "only being checked again" from "the worker is changing something", the condition is: the worker has finished, no message is queued for it, and the Task was Ready before. A Task the worker works on again isn't listed.

## Unmapped files

The number in `More ▸ Unmapped` counts files that belong to no feature. As a filter it can't highlight a feature, so it dimmed all of them. It is now called "Unmapped files" ("未归属的文件"). Choosing it changes nothing on the map and opens a list in the rail. The server knows the paths; the scene gets the first 50 as an optional field next to the count. Without that field, the list says only the count.

## Unverified samples of a branch

The branch's line left out passes without proof unless at least one sample was verified. It now always names them when there are any.
