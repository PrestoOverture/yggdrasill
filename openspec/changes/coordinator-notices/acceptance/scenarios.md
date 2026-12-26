# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, driven with mouse and keyboard in headless Chrome. The setup of `archive/2026-12-26-narrow-profile-check/acceptance/report.md`: a clean environment, stand-ins for `npx` and for the cached adapter that run the fake agent, no real agent, npm or provider.

| # | Steps | Expected |
|---|---|---|
| 1 | Start with `ANTHROPIC_BASE_URL=http://127.0.0.1:9/a`. Choose Claude Code as coordinator, send a message. Restart with `…/b` and `HTTPS_PROXY=http://127.0.0.1:9` added. Open the project. | Nothing says that the next message starts the coordinator without a condition that isn't true. |
| 2 | Send a message. | Refused. The notice names a changed service address (`ANTHROPIC_BASE_URL`) and a new proxy (`HTTPS_PROXY`). No value is shown anywhere, also not in the network responses. |
| 3 | Restart without the proxy. Send again. | Only the service address is named. "Confirm and send" sends once. |
| 4 | Edit the profile in Settings → Profiles: add a variable `PLAIN`. Send a message. | The notice names `PLAIN`. The same from a request button on the Board. |
| 5 | Let the fake agent fail with a usage limit that resets in about 90 seconds. | The banner gives the reset time. The header agrees. |
| 6 | Restart the server before that time, then wait. | The banner is still there after the restart, and goes away by itself at the time, without a reload. The waiting message is offered with one click. |
| 7 | Let it fail with a usage limit without a reset time. Restart. | The banner says since when. After the restart it is gone. |
| 8 | Fresh data dir, and make the check of Claude Code fail. Open Settings → Agents. | Claude Code can be chosen as coordinator, "Unverified" with a reason. |
| 9 | Make the check of another installed agent fail (a stand-in for `gemini` on the `PATH` that exits at once). | It is listed under "Couldn't be checked (1)" with a reason. Recheck starts a new check; once the stand-in works, the agent moves to its normal place. |
| 10 | Repeat steps 2, 5 and 9 with `?lang=zh`. | All of it in Chinese except names of variables, agents and models. The layout holds, also at 400 px. |
