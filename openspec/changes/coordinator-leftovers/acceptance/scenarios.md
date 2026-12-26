# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. The setup of `archive/2026-12-27-coordinator-notices/acceptance/report.md`: a clean environment, stand-ins that run the fake agent, no real agent, npm or provider. "Focus" means `document.activeElement`.

| # | Steps | Expected |
|---|---|---|
| 1 | Send a message, click Stop while the coordinator works. | The message is marked as stopped and not answered. The focus is in the composer: typing goes there at once. |
| 2 | Queue a second message while the first is worked on, then Stop. Restart the server and reload. | Only the first message is marked, before and after the restart. The second one is waiting or answered. |
| 3 | Let a turn fail with `Internal error: API Error: 400 …: {"errorKind":"unknown"}` that also arrives as a reply. | The notice gives a readable reason without prefix and JSON. The error text in the transcript is a muted line, not an answer. |
| 4 | Let a turn write half an answer and then fail. | The half answer still looks like an answer. |
| 5 | After step 3, change the coordinator's profile, reload, hover over the header pill. | The tooltip and the notice give the same reason: the changed profile. |
| 6 | Create a profile with a model, save, empty the model field, save, reopen. | Saved without an error; the field is empty. An invalid name is still refused. |
| 7 | Choose a model whose name the check knows, wait for the name in the header, reload several times. | The header shows the name each time, never the raw ID. |
| 8 | Choose "Agent default" for an agent whose check reports its model. | The model box names the model in brackets. |
| 9 | Open the settings from the notice and from the header, change the model, save, press Escape. | The focus is on the opener, or on the header pill if the opener is gone. |
| 10 | Double click "Start now", "Try again" and "Confirm and start" at the same spot. | One start. Nothing below the notice is clicked. The focus is in the composer. |
| 11 | Repeat steps 1, 3 and 8 with `?lang=zh`, wide and at 400 px. | All of it in Chinese except names and the agent's own text. The layout holds. |
