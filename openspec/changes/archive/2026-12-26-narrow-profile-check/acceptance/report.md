# Acceptance report: narrow-profile-check

2026-12-26, at `76626fd` (contains "Merge: only provider settings ask to confirm the coordinator"). All six steps pass.

## Setup

- Server from this worktree after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and the data dir in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, one fixed free port, and the two `FAKE_COORDINATOR_*_GATE` switches. No `agents.json`.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`. Before the first message `/api/agents` gave `claude`: `command: npx`, `args: -y @agentclientprotocol/claude-agent-acp@0.114.0`, `resolvedCommand: <temp>/bin/npx`.
- One thing the scenarios don't mention: the settings page offers a coordinator only after a profile check, and that check does not use `npx`. It runs the adapter from `$HOME/Library/Caches/yggdrasill/worker-adapters`, installing it with `npm` if missing. `npm` was not on `PATH`, so the first check failed and nothing was downloaded. I then put a stand-in package (running the same fake agent) in the temp `HOME`'s cache. The person's cache was not touched.
- Headless Chrome with its own profile, driven over CDP with mouse and keyboard events.
- "Sent" counts come from the `user_message` events in the server's database. The fake agent answers every first prompt of a new session with "Acknowledged".

## Steps

Variables: `M` = `CLAUDE_CODE_MESSAGING_TOKEN`, `G` = `GITHUB_TOKEN`, `U` = `ANTHROPIC_BASE_URL=http://127.0.0.1:9/…`.

| # | Environment (changed from the start before) | Result | Seen |
|---|---|---|---|
| 1 | `M=one`, `G=one`, `U=…/a` | **Pass** | Chose "Claude Code" in settings, sent "Scenario 1: first message"; reply "Acknowledged". [shot](shots/1-answer.png) |
| 2 | `M=two`, `G=two` | **Pass** | After opening the project: "Your next message starts the coordinator." Sent; reply "Acknowledged", no notice. [shot](shots/2-no-confirm.png) |
| 3 | `M=three`, `G=three` | **Pass** | See below. |
| 4 | `U=…/b` | **Pass** | Sending gave "The profile “Claude Code” changed since this project last used it, and confirming sends this project's conversation to it as it is now." with "Confirm and send" and "Open agent settings". The draft stayed; 0 sent. [shot](shots/4a-refused.png) After "Confirm and send": reply "Acknowledged", draft empty, sent exactly once. [shot](shots/4b-confirmed.png) |
| 5 | `CLAUDE_CODE_USE_BEDROCK=1` added | **Pass** | Same notice, 0 sent; after confirming, sent once. [refused](shots/5a-refused.png), [confirmed](shots/5b-confirmed.png) |
| 6a | `CLAUDE_CODE_USE_BEDROCK` removed | **Pass** | Asked once more with the same notice, 0 sent; after confirming, sent once. [asks](shots/6a-asks-again.png), [confirmed](shots/6b-confirmed.png) |
| 6b | unchanged | **Pass** | Sent "Scenario 6c: unchanged environment"; reply "Acknowledged", no notice. [shot](shots/6c-no-confirm.png) |

### Step 3

The expected text says "starting the coordinator delivers the message". I never had to start it: in both runs the server delivered the waiting message by itself when it came back. No "profile changed" appeared and each message was sent once. I read this as meeting the step.

- **3a, stopped while the agent was starting.** One extra restart with an unchanged environment first, so that a new session had to start; startup held; sent the message; the conversation showed "Starting…" and "Stop". [shot](shots/3a-waiting.png) Stopped the server, restarted with `three`: the reply was there. [shot](shots/3b-restarted.png)
- **3b, added run: message left waiting by a failed start.** Startup made to fail: "Coordinator isn't running / Fixture coordinator startup failed / 1 message is waiting for the coordinator.", with "Try again". [shot](shots/3c-failed-start.png) Stopped, restarted with `M=four`, `G=four`: delivered without pressing anything, no confirmation. [shot](shots/3d-after-restart.png)

Across all runs the stand-in `npx` was called 10 times, only for the Claude adapter: once for each of the 8 delivered messages, plus the held start of 3a and the failed start of 3b. Refused sends started nothing.

## Problems outside the steps

None of these look caused by this change.

1. **A failed first profile check hides the agent without a reason.** With no coordinator chosen yet and the check failing, the settings page showed only "No eligible MCP-capable coordinators are ready." and "Unavailable (10)". Claude Code was in neither the list nor the unavailable group, so there was no error to read and no per-agent "Recheck". The check's own result was "Could not complete the isolated profile check".
2. **Two messages that read against each other.** While a send is refused, "Your next message starts the coordinator." stays under the notice that says it must be confirmed first ([shot](shots/4a-refused.png)). After a restart with a changed address, nothing warns before the first send.
3. **The notice doesn't say what changed.** A person can't tell a new base URL from a new Bedrock switch before confirming.

## Verdict (Claude, after review)

**Accepted.** Step 3 goes further than the scenario asked: the waiting message is delivered without a start. The three problems were there before; they went to `openspec/ideas.md`.
