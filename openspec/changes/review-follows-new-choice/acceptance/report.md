# Acceptance report: review-follows-new-choice

2026-12-27, at `e1376c1`. **Steps 1–6 pass.** No step failed.

## Setup

- Server on a clone of `main` (`e1376c1`) after `bun install` and the web build, started with `env -i`: `HOME`, `TMPDIR` and the data dir in one temp folder, `PATH=<temp>/bin:/usr/bin:/bin`, `YGG_NO_FOLDER_PICKER=1`, port 47431.
- `<temp>/bin/npx` is the stand-in of `coordinator-harness.ts`; `agents.json` only sets the fake agent's gate variables. Before the first message `/api/agents` gave `claude` and `codex` `resolvedCommand: <temp>/bin/npx`. The Codex Worker ran a stand-in adapter (`--m8-role=worker`) in `YGG_WORKER_ADAPTER_DIR`.
- Coordinator: Claude Code, model `small`. Worker: Codex. One project for each step. Limits came from the fake agent's failure files, with a reset an hour ahead.
- Headless Chrome with its own profile, driven over CDP with mouse and key events. A page observer recorded every "not reviewed" text in steps 1–4.
- **"Started once"** is the number of coordinator sessions of the project in the database, read before and after, together with the first line of each prompt each session got.

## Steps

| # | Result | Seen |
|---|---|---|
| 1 | **Pass** | Waiting: banner "Limit resets: 12:32", row "Review at 12:32" ([shot](shots/1-waiting.jpg)). Banner button, "Agents", model `large`, Save, no message. Banner gone, "Reviewing" then "Ready" within a second ([shot](shots/1-reviewed.jpg)). Sessions 1 → 2; the new one got the review of #1 once, then one Task update. Verdict `approved`. The observer saw no "not reviewed". |
| 2 | **Pass** | Choosing Codex and Save shows "Switch coordinator provider?" first, sessions still 1 ([shot](shots/2-confirm.jpg)). Cancel: the select goes back to Claude Code, same banner and time, the review still queued, sessions 1. Confirm: sessions 1 → 2 (Codex), the review delivered once, `approved`, "Ready". No "not reviewed". |
| 3 | **Pass** | Two Tasks: #1's review met the limit, #2 was still held. Cancelled #1 in its panel, so nothing waited. Chose `large`: banner gone, header "Not running", sessions still 1 after 25 s ([shot](shots/3-after-choice.jpg)). Released the Worker: sessions 2, the new one reviewed #2 once, `approved`, "Ready", no "not reviewed". |
| 4 | **Pass** | Waiting until 12:37. Chose `large` with the limit still on, reset two hours ahead. One new session (2 in total) got the review once and met the limit. Banner and row show 13:42 ([shot](shots/4-new-time.jpg)). Still 2 sessions and one queued review after 100 s. No "not reviewed". |
| 5 | **Pass** | The message "Plan the export" met the limit. Chose `large`: sessions still 1 after 45 s, "1 message is waiting for the coordinator." with "Start now" ([shot](shots/5-offer.jpg)). One click: sessions 1 → 2, the message once in the new briefing, one answer (the fake agent's "Acknowledged"), nothing left queued. |
| 6 | **Pass** | Idle coordinator, no quota error. Chose `large`: "Your next message starts the coordinator.", sessions still 1 after 60 s. Sent a message: sessions 2, answered. |

## Problems noticed outside the steps

1. **The banner's button doesn't lead to where the model is chosen.** It says "Choose another model in the profile", and "Manage profiles" opens the Profiles tab, where the profile in use ("Claude Code · default") is read-only. The person has to find the "Agents" tab. Older than this change, but it is the step this change's Goal is about. [shot](shots/read-only-profile.jpg)
2. **After a choice that takes work over, the composer says only "Your next message starts the coordinator."** In step 3 a Task was still working, and its end started the coordinator without a message. [shot](shots/3-after-choice.jpg)

## Not checked

- Waiting out a reset time, a server restart, `?lang=zh` and narrow windows: not in these scenarios.
- Real agents and providers.
- The server tests, typecheck and build as standing checks (only the web build was run).

## Verdict (Claude, after review)

Accepted. Full checks on `main` after the server merge: server 780 pass, web and packages 748 pass, 0 fail; typecheck and build pass.

Problem 1 is fixed in this change: the banner says "Choose another agent or model in the agent settings" and its button opens the project's Agents settings. Checked with web tests and in headless Chrome on the demo: the click in English, the text in Chinese and at 400 px. Problem 2 is in `openspec/ideas.md`.
