# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. The setup of `archive/2026-12-27-coordinator-notices/acceptance/report.md`: a clean environment, stand-ins that run the fake agent, no real agent, npm or provider.

| # | Steps | Expected |
|---|---|---|
| 1 | Let the coordinator dispatch a Task. Make its next turns fail with a usage limit that resets in about 90 seconds, then let the worker finish. | The Task stays in review and says that the review waits for the usage limit, with the time: in the sidebar, its row in the conversation, the Task panel and on the Board (in the rail of its feature, or on the overview if it has none). The banner gives the same time. |
| 2 | Open the Task's Merge tab while it waits, click Merge, read the confirmation, cancel. | Merging without a review is offered with the usual confirmation. Cancel changes nothing. |
| 3 | Restart the server before the time. | The Task still waits with the same time. |
| 4 | Let the fake agent work again and wait for the time, without touching the page. | The coordinator starts by itself, once. The Task is reviewed and becomes Ready; it isn't marked "not reviewed". |
| 5 | Repeat step 1, but let the limit still hold at the reset time, with a new time. | The Task goes on waiting and shows the new time. One start for each time, no loop. |
| 6 | Repeat step 1 with a usage limit without a reset time. | The Task goes to Ready as not reviewed. |
| 7 | While step 1 waits, send a message to the coordinator with the agent working again. | It answers, and the review is done as well. Nothing is delivered twice. |
| 8 | Let a coordinator turn fail with code -32003 and the text "Your project has reached its monthly spend limit". | The quota banner is shown, with the advice to choose another model. |
| 9 | Look at step 1 with `?lang=zh`, wide and at 400 px. | All of it in Chinese except names. The layout holds. |
