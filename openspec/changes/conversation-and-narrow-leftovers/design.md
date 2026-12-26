# Design

## Control codes

One function removes ANSI escape sequences (with the ESC character, or its one-byte form) and other control characters except tab and newline. All places that print agent or command output use it. It runs when text is shown, so old Tasks look right too, and the stored text stays complete. Only a real escape character starts a sequence; without one, `[32m` is ordinary text and stays. Check whether the output in question still has its ESC character when it reaches the page. If something on the way dropped it, remove `[…m` only in check output, and only where such codes come in pairs.

## Long commands

The approval card already has the two-line preview with "Show full command". The Task thread uses the same component for the command of a tool call and for a message or title that is a command.

## The Tree in a narrow window

The Tree has three columns: trunk, branches, features. Below 600 px of available map width there is no room for readable names, so it switches to one column: each branch is a heading with its status line, and its features follow below it, indented, one row each, with the full name on up to two lines and the same marks. The trunk column goes; its sentence is above the map already. Curves become a plain line at the side.

- The nodes, their order, selection, filters, dimming and the inspector stay the same.
- Samples show below their feature when it is selected or focused.
- Arrow up and down walk through the visible order; left and right go to the branch and into the samples.
- Moving works through the Move dialog and `M`. Drag and drop is off in this layout, because gaps have no place in a list.
- The list scrolls with the page or the map area, never sideways.
- The width of the map area decides, not of the window, because the rail takes space too: a window 900 px wide leaves the map about 500 px next to the rail, and gets one column too.

Rejected: a wide map that scrolls sideways, since a name and its branch are then never in sight together; smaller text, which isn't readable.

## Known server messages

The web app already translates errors with a code. The message about the missing base commit has no code, so its exact text is mapped, in the same place as the other known texts.

The Move dialog and "No samples yet." have English texts of their own. They move to the catalogue; the second one also stands next to its Chinese twin, so one of the two goes.
