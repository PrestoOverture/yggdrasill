# Acceptance scenarios

Demo mode (`?demo=m8`) in headless Chrome, mouse and keyboard, 1440×900 unless noted.

| # | Steps | Expected |
|---|---|---|
| 1 | Open the Task with the failed check whose output has colour codes: its Thread and its Checks tab. | Clean text, no `[32m`. Line breaks are kept. |
| 2 | Open the Task thread with the very long command. Expand, collapse, expand. | Two lines and the number of hidden lines first; the toggle works and the page doesn't jump. |
| 3 | Look at the mode of a Task in Ask mode, in English and Chinese. | "Ask" / its Chinese name, without "(default)". |
| 4 | Board at 400×860: read every branch and feature. | Full names on up to two lines, no overlap, no sideways scrolling. |
| 5 | At 400 px: click a feature, go back, click a branch, choose filters, then "Show all". | The inspector shows the right thing; dimming works; nothing jumps. |
| 6 | At 400 px, keyboard only: Tab into the Tree, arrows up, down, left and right, Enter, `M`. | The focus ring follows the visible order; Enter opens; the Move dialog moves the feature and the list shows its new place. |
| 7 | Drag the window slowly from 1000 px to 380 px and back with a feature selected. | One clean switch of the layout, the selection stays, no flicker between the two. |
| 8 | Compare the Board at 760, 1024 and 1440 px with `main` before this change. | The same picture. |
| 9 | `?demo=m8&coordinator=quota-reset`, 1280 px and 400 px, English and Chinese: the waiting review of Task 24 in the sidebar, its row and the panel. | The reset time is visible everywhere without hovering; the panel's title isn't squeezed. |
| 10 | With `?lang=zh`: open the Move dialog; open a feature without samples. | All Chinese; the empty list is mentioned once. |
| 11 | Repeat 4 with the Task panel open, with `?lang=zh`, and in dark mode. | Readable everywhere, no text cut in the middle of a line. |
