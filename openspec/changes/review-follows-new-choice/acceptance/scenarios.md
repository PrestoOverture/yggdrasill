# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. The setup of `archive/2026-12-27-updates-through-quota/acceptance/report.md`: a clean environment, stand-ins that run the fake agent, no real agent, npm or provider.

| # | Steps | Expected |
|---|---|---|
| 1 | Let the coordinator dispatch a Task. Make its review turn fail with a usage limit that resets in an hour. Then let the fake agent work again, open the settings from the banner's advice, choose another model for the coordinator and save. Send no message. | The banner goes away. The new coordinator starts by itself, once. The Task is reviewed and becomes Ready; "not reviewed" never shows, not even for a moment. |
| 2 | The same, but choose another agent (another provider). | The confirmation appears first. Cancel: the Task still waits with its time and nothing starts. Confirm: as in step 1. |
| 3 | Let the limit hit while a Task is still working and nothing waits. Choose another model, then let the worker finish. | No session starts at the choice. When the Task is ready for review, the new coordinator starts and reviews it. |
| 4 | Repeat step 1, but let the new model meet a limit too, with another reset time. | The Task goes on waiting and shows the new time. One start, no loop. |
| 5 | Let only a message wait (its turn met the limit, no Task work). Choose another model. | Nothing starts by itself. The conversation offers the start, and one click answers the message once. |
| 6 | Without a quota error, choose another model in a project with an idle coordinator. | Nothing starts until the next message. |
