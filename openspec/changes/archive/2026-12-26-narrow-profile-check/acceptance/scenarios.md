# Acceptance scenarios

A live server on a clone of `main` with a fresh data dir and `YGG_NO_FOLDER_PICKER=1`, and a small git project. Use the real Claude Code profile only if it can be done without starting the agent: a stand-in named `npx` on the server's `PATH` that runs the repository's fake ACP agent keeps the built-in command and never contacts a provider. Every restart keeps the data dir and changes only the variables named. Driven in headless Chrome.

| # | Steps | Expected |
|---|---|---|
| 1 | Start with `CLAUDE_CODE_MESSAGING_TOKEN=one`, `GITHUB_TOKEN=one`, `ANTHROPIC_BASE_URL=http://127.0.0.1:9/a`. Choose Claude Code as coordinator and send a message. | It answers. |
| 2 | Stop the server. Restart with `CLAUDE_CODE_MESSAGING_TOKEN=two`, `GITHUB_TOKEN=two`. Open the project and send a message. | No confirmation; it answers. |
| 3 | Stop the server while a message waits (the fake agent can hold a turn). Restart with new values for both tokens. | The conversation shows no "profile changed", and starting the coordinator delivers the message. |
| 4 | Restart with `ANTHROPIC_BASE_URL=http://127.0.0.1:9/b`. Send a message. | It is refused with "the profile changed" and "Confirm and send". Confirming sends it once. |
| 5 | Restart with `CLAUDE_CODE_USE_BEDROCK=1` added. Send a message. | As in step 4. |
| 6 | Restart without that variable, then with an unchanged environment. | The first asks once more. After confirming, the second doesn't. |
