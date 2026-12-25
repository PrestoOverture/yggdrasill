# UI acceptance report: a coordinator that can't start

Run 2026-12-25 on `main` (cf7f888), headless Google Chrome through Playwright. **D** = demo (built `apps/web/dist`), **L** = live (server from the checkout on a spare port, `YGG_NO_FOLDER_PICKER=1`, fresh data folder, throwaway Git projects, Claude Code with Sonnet 5.6).

**14 pass, 1 fail, 1 not reached.** One further problem outside the numbered steps is listed below.

How it was run: clicks and keys, except that drop-down choices and one checkbox were set with Playwright's `selectOption` / `check`. Server data was only read. I wrote the throwaway projects' Board files and test scripts to set up states. The rows were written after the runs, not one by one during them.

| # | Where | Result | What was seen | Screenshot |
|---|---|---|---|---|
| 1 | L | pass | About 5 s after sending: "Coordinator isn't running", the reason, "1 message is waiting". The message shows as sent, with no reply. | [01](01-notice.png) |
| 2 | L | pass | Double click on "Try again": one `start` request, the notice came back once, one waiting message, one copy. | |
| 3 | L | pass | "2 messages are waiting". | [02](02-two-waiting.png) |
| 4 | L | pass | After choosing Sonnet 5.6: "2 messages are waiting" and "Start now". One click, both answered ("Hello. Bye."), notice gone. History: one briefing carried both, one turn answered them. | [03](03-start-now.png), [04](04-answered.png) |
| 5 | L | pass | Second round: count 2 and "Try again" still there after a reload and after a server restart. The tab left open showed "Starting…" after the restart (the server retried by itself), then a fresh load showed the notice. | [05](05-after-restart.png) |
| 6 | L | pass | With a running coordinator and on a cold start after a restart, a frame-by-frame trace showed no error or waiting notice. | |
| 7 | D | **not reached** | Quota banner with a waiting message: "Try again" offered and it worked. The other half, no "Try again" with nothing waiting, has no demo state; after the retry the banner just goes, and a message sent in the quota state waits again. | |
| 8 | D | pass | `error-empty`: reason and "Open agent settings", no "Try again". | |
| 9 | L (D not reached) | pass | Demo: tried `waiting` and `error`; neither shows a Stop button while starting. Live: Stop during the start gave "Stopped.", the count went and stayed gone after a reload. | [06](06-stopped.png) |
| 10 | D+L | pass | Pill says "Error" / "出错", tooltip holds the reason, a click opens agent settings. | [01](01-notice.png) |
| 11 | L | pass | Notice at the top of the rail, button "Waiting for the coordinator", Board did not move. The first time it took about 12 s to appear (see below). | [07](07-board-notice.png) |
| 12 | L | pass | Model fixed, "Start now" on the Board: notice gone, button "Sent to coordinator". | [08](08-board-sent.png) |
| 13 | D | pass | Notice and "No decisions pending" sit together without contradiction. | |
| 14 | D (long reason: L) | pass | All seven demo states, Board and conversation, Chinese, light and dark, 1280 and 720 wide: only the server's reason and demo content in English, nothing cut off. A 500-character reason (from a local fake endpoint, English UI) was shortened with "…", took about 155 px at 720 wide and left the transcript usable. | [09](09-long-reason-720.png), [10](10-chinese.png) |
| 15 | D+L | **fail** | Visible focus on every button. After "Confirm and start" in the red banner, focus falls to the page body. | [11](11-focus-on-body.png) |
| 16 | D+L | pass | Only Chrome's own entries for refused requests (4xx, 501 folder picker, connection refused during restarts). No page errors. | |

## Failures

### Step 15: focus falls to the page body after "Confirm and start"

Demo:
1. Open `/?demo=m8&coordinator=changed-wake&view=chat`.
2. Tab to "Confirm and start" and press Enter.
3. The notice goes; `document.activeElement` is `body`, and typing goes nowhere. Same with a mouse click.

Live: coordinator on "Agent default" with a profile whose Model field holds a wrong name, one message waiting. Correct the profile's model, click "Try again" (refused: profile changed), then press Enter on "Confirm and start". Focus is `body` from the moment the start begins and stays there when the notice returns. (That start failed again, because the replacement ID I typed was also refused.)

Likely cause, from reading `views/CoordinatorNotice.tsx` and not verified further: the banner moves focus to the note's button, which then disappears too.

## Outside the numbered steps: a failed turn drops the person's messages

The goal says the person sees that their message is still waiting. That holds when the start fails, not when the turn fails.

1. Create a Claude Code profile whose `ANTHROPIC_BASE_URL` rejects every request with a 400 (I used a local fake). Switch the coordinator to it and confirm the switch.
2. With one message waiting (the notice says so), send another.
3. The notice shows the error with **no waiting count and no "Try again"**. The API error also appears as a coordinator reply.
4. The server's turns for these messages, including the one that was counted as waiting, are `complete`. They are never delivered again.

The `coordinator` spec delta says "When startup or a turn fails … the waiting messages stay queued". Whether a message already handed to the agent still counts as waiting is for the lead to decide. I did not check how this behaved before the change. [12](12-failed-turn.png)

## Confusing or ugly, but passed

- While a start runs (6 to 12 s) the notice disappears, and the header loses its "Error" label. The conversation shows a "Starting…" bar; the Board shows nothing, and its button reads "Sent to coordinator" before changing to "Waiting for the coordinator".
- After Stop, the dropped message looks like any other. Nothing says it will not be answered.
- The agent's briefing lists each waiting message twice ("Recent conversation turns" and "Unanswered person messages"). It was answered once.
- The header pill sometimes shows the raw model ID (`sonnet`) where it showed "Sonnet 5.6" before.
- Choosing another model while the coordinator was still starting did not take effect. The console had a 409; I closed the dialog without reading whether it said why.
- Not part of these changes: a model once set on a profile can't be cleared again; "Save changes" answers "Invalid model ID".
