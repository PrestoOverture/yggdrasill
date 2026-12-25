# UI acceptance report 2: after the rework (confirming a changed coordinator)

Run 2026-12-25 at e8ec111, headless Google Chrome through Playwright, mouse and keyboard only (drop-downs set with `selectOption`). **D** = demo, **L** = live: server from this checkout, `YGG_NO_FOLDER_PICKER=1`, fresh data folder, throwaway Git projects, Claude Code with Sonnet 5.6, a local fake endpoint answering 400. I wrote the toy projects' `board.json` to set up the Board. Server data was only read.

**Steps run: 8 (2, 7, 8, 9, 12, 14, 15, and 13 on the way). 8 pass, 0 fail, 0 not reached. One serious problem outside the steps (Failure A).**

| # | Where | Result | What was seen | Screenshot |
|---|---|---|---|---|
| 2 | L | pass | Profile edited, "Say cat" refused with the draft kept; double click on "Confirm and send": one confirm request, one message, one answer. The next message went through without a question. (The second click landed on the transcript, so the focus ended on the page body.) | [2-04](2-04-refused.png) |
| 7 | L | pass | Message waiting, model fixed, then "Toy Claude" edited from a second tab: the open page changed without reload from "Start now" to the changed-profile text with "Confirm and start". Undoing the edit brought "Start now" back; editing again brought the text back. One click delivered the message once ("Green.") and the notice went. | [2-03](2-03-notice-changed-live.png) |
| 8 | L+D | pass | Refusal and "Confirm and send" next to the request button; one confirm and one message each time, the Board stayed. Double click at 80, 150, 300, 500 ms: live 4/4 nothing moved (second click on plain text in the rail); demo, three window sizes, 12/12 nothing moved, 8 of them with an attention row (a button) under the second click. A separate later click on that row works. Confirming also closes the open coordinator question ("Replaced by your message"). | [2-09](2-09-board-refused.png) |
| 9 | L | pass | Question card on the Board, profile edited, answer "teal": it stayed in the card with the reason and "Confirm and send". One click: one confirm, one answer request, the question closed, the Board stayed, the focus ended on the rail title (on the page body for a moment on the way). | [2-08](2-08-answer-refused.png) |
| 12 | D+L | pass | Refused draft and request: "Confirm and send" and "Confirm and start" reached and used by keyboard with a visible ring; the focus went back to the composer (live: single click and Enter; demo: `changed`, `changed-wake`, `changed-busy`). On the Board it stayed on the request button or went to the rail title. |  |
| 13 | D+L | pass | No variable value, token or endpoint in the conversation, Board, notices, stored conversation entries or server log; they show only in their profile's own edit form (I did not mark the fake token "Secret"). Console: only refused requests (409, 404, 501, connection refused during restarts), none from the demo pages. | |
| 14 | D+L | pass (Board) | Two cards are never pending at once live (requests arrive one at a time), but with two parallel commands the next card takes the first one's place within 80–500 ms. Live Board: 5 valid tries (80, 300 ×2, 500 ×2 ms; the second click was on the new card's "Allow once"), each approved only the first; a sixth try did not count. Eight further sequential tries did not count either (next card not there yet). Demo, two cards in the rail: approvals 4/4 valid (80–500 ms) and refused-answer "Confirm and send" 4/4 valid, only the first answered. Plain "Answer" double click: nothing else answered, but the second click hit no control, so it proves little. **The conversation tray has no such guard — see Failure A.** | [2-01](2-01-tray-before.png), [2-02](2-02-tray-after-double-click.png) |
| 15 | D | pass | `changed`, `changed-wake`, `changed-busy`, conversation and Board: after a refused draft or request only "Confirm and send" is offered; the notice shows the count alone. |  |

## Failures

### A. One double click in the conversation approves two commands (outside the numbered steps)

The Board rail is guarded; the pending-decisions tray in the conversation is not. The next card takes the first one's place, and the second click approves a command the person never saw. Task 5.1 and step 14 name only the Board. I did not check whether this is older than these changes.

Live, 3 of 3 tries:
1. Open a project's Conversation with a working Claude Code coordinator.
2. Send: "Make two parallel Bash tool calls in one response: `touch c1` and `touch c2`. Nothing else."
3. When the tray shows `touch c1`, double click "Allow once" (second click as soon as `touch c2` is under the pointer: 74, 102 and 497 ms in the three tries).
4. Both commands are approved. The stored cards show both with `allow-once`, resolved 69, 423 and 88 ms apart.

With commands the agent asks for one after another, the next card usually took longer than 500 ms and nothing extra was approved.

Demo, every time:
1. Open `/?demo=m8&view=chat` ("6 pending").
2. Double click "Allow once" (80, 300 or 500 ms between the clicks).
3. "4 pending": "Add a migration" and the coordinator's export-fixtures command are both gone. [2-01](2-01-tray-before.png), [2-02](2-02-tray-after-double-click.png)

## Confusing or ugly, but passed

- A double click on "Confirm and send" in the conversation leaves the focus on the page body (the second click hits the transcript); one click or Enter returns it to the composer.
- After confirming an answer on the Board, the focus passes through the page body before it reaches the rail title.
- Confirming a request silently closes the open coordinator question ("Replaced by your message"); its card vanishes from under the pointer.
- Demo `changed-wake`, after a refused draft: the red banner says "Coordinator isn't running" and the count, with no reason (the reason is at the composer).

## After the run (lead)

Failure A is fixed in 28c6d55: the same guard now covers the conversation and a Task's panel. Checked with real mouse events in headless Chrome on the demo conversation, with the next card's "Allow once" under the second click. Before the fix, the second click approved it at 80, 300 and 500 ms; after it, never. A click after 1.2 s still works. Not repeated live, and not tried in a Task's panel.
