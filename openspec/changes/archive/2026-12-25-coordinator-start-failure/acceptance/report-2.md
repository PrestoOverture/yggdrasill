# UI acceptance report 2: after the rework (a coordinator that can't start)

Run 2026-12-25 at e8ec111, headless Google Chrome through Playwright, mouse and keyboard only (drop-downs set with `selectOption`). **D** = demo, **L** = live: server from this checkout, `YGG_NO_FOLDER_PICKER=1`, fresh data folder, throwaway Git projects, Claude Code with Sonnet 5.6, a local fake endpoint answering 400. I wrote the toy projects' `board.json` to set up the Board. Server data was only read.

**Steps run: 12. 12 pass, 0 fail, 0 not reached.**

| # | Where | Result | What was seen | Screenshot |
|---|---|---|---|---|
| 1 | L | pass | About 6 s after sending: "Coordinator isn't running", "Could not apply and verify the requested model…", "1 message is waiting", "Try again" and "Open agent settings". The message has no reply. | [2-01](2-01-notice.png) |
| 2 | L | pass | Double click on "Try again": one `start` request, the notice went ("Starting…") and came back once, one waiting message, one copy. (The second click of the double click lands where the notice was and leaves the focus on the page body; a single click or Enter gives it to the composer.) |  |
| 3 | L | pass | "2 messages are waiting". |  |
| 4 | L | pass | Chose Sonnet 5.6 from the notice, saved, closed: "2 messages are waiting" and "Start now". One click: both answered ("Hello. Bye."), notice gone. History: one briefing carried both, one turn answered them. | [2-03](2-03-start-now.png) |
| 5 | L | pass | Second round (project beta): 2 messages waiting, then a page reload and a server restart: count 2, reason and "Try again" still there, also 8 s later. Messages were not sent by themselves. |  |
| 7 | D | pass | `quota`: banner with "1 message is waiting" and "Try again". `quota-empty`: banner and "Manage profiles" only; after sending a message it counts 1 and offers "Try again", which clears the banner. |  |
| 9 | D+L | pass | **D:** `waiting-slow`: "Start now" shows "Starting…" with Stop; Stop gives "Stopped.", the waiting count goes and does not return after the start would have finished. (After Stop the focus is on the page body; Stop is not a notice button.) **L:** Waiting message, "Start now" (Enter), Stop during the start: "Stopped.", no waiting count 8 s later or after a reload. The message got no reply. | [2-09](2-09-stopped.png) |
| 11 | L | pass | Frame-by-frame from the click: "Sending…" then "Waiting for the coordinator" (37 ms), never "Sent". The notice came at the top of the rail after about 5 s; until then the rail says "Starting…". The Board stayed. | [2-06](2-06-board-waiting.png) |
| 12 | L | pass | Model fixed (Sonnet 5.6), "Start now" on the Board: "Starting…" with "Waiting for the coordinator"; "Sent to coordinator" appeared only once the server reported no waiting message (same millisecond), then the block went when the coordinator set up the checks. |  |
| 15 | D+L | pass | **D:** "Try again", "Start now", "Confirm and start": Enter, Space and mouse, conversation and Board, in `error`, `quota`, `waiting`, `waiting-slow`, `changed-wake`. Focus went to the composer (Board: the rail title), never the body; rings visible. "Open agent settings" and "Manage profiles" keep the focus, also after Esc. **L:** Live: "Try again" (mouse, Enter; on the Board also Space), "Start now" (mouse, Enter) and "Confirm and start" (mouse, Enter), each in the conversation and on the Board: focus went to the composer, on the Board to the rail title, never the page body. See the settings-dialog note below. |  |
| 17 | L | pass | Fake endpoint (400): both messages counted, reason shown, "Try again". After a server restart count 2 still there, no request reached the endpoint. Profile corrected: the notice changed by itself to "changed" with "Confirm and start"; one Enter answered both once ("Red. Blue."). The reason is raw (`… {"errorKind":"unknown"}`) and the API error also shows as a coordinator reply; the header tooltip kept the old 400 text while the notice already spoke of the change. | [2-10](2-10-failed-turn.png), [2-11](2-11-failed-turn-answered.png) |
| 18 | D+L | pass | "Try again" on the Board (mouse, Enter, Space): the rail shows "Starting…", the button stays "Waiting for the coordinator" through start and failure, never "Sent". Demo (`checks=missing` with `waiting-slow` and `error`): the same; "Sent" only after the waiting message was delivered. | [2-07](2-07-board-starting.png) |

## Failures

None in the numbered steps. One serious problem found on the way, a double click approving two commands in the conversation: Failure A in `../../confirm-changed-coordinator/acceptance/report-2.md`.

## Confusing or ugly, but passed

- **Focus after the settings dialog.** Open the settings (from the notice or the header), change the coordinator model, save, press Esc: the focus is on the page body (demo `error`, chat and Board; live Board). Closing without saving returns it. From the notice the opening button is also gone by then. The three start buttons are fine.
- After Stop, the focus is on the page body, and the stopped message looks like any other.
- A double click on a notice button in the conversation leaves the focus on the page body: the second click lands where the notice was. The conversation has no repeat-click guard.
- The reason of a failed turn is raw: `Agent prompt failed: Internal error: API Error: 400 …: {"errorKind":"unknown"}`, and the API error also appears as a coordinator reply.
- The header tooltip kept the old 400 error while the notice already said the profile had changed.
- While a start with a wrong model runs, the header dot is green with no "Error" label.
- The agent's briefing still lists each waiting message twice.
