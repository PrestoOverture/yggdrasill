# UI acceptance report: confirming a changed coordinator

Run 2026-12-25 on `main` (cf7f888), headless Google Chrome through Playwright. **D** = demo, **L** = live, set up as in `coordinator-start-failure/acceptance/report.md`. The default profile is read-only, so the live coordinator used a custom Claude Code profile, "Toy Claude"; "edit the profile" means changing its `YGG_ACCEPTANCE_NOTE` variable in the settings.

**10 pass, 3 fail, 0 not reached.** The rows were written after the runs, not one by one during them.

| # | Where | Result | What was seen | Screenshot |
|---|---|---|---|---|
| 1 | L | pass | Refused; draft and the "Readme rev 2" reference stayed; "The profile “Toy Claude” changed since this project last used it…". | [01](01-refused.png) |
| 2 | L | pass | Double click: one confirm, one message, one answer; the next message went through without a question. | [02](02-confirmed.png) |
| 3 | L | pass | Added a worker only and saved: still refused. | |
| 4 | L | pass | "Save" on the Agents tab is disabled when nothing changed. "Save settings" on the Project tab saved: still refused, the button stayed and sent later. | |
| 5 | L | pass | Edited "fox" to "owl" before confirming: only "owl" was sent. | [02](02-confirmed.png) |
| 6 | L | pass | After a reload nothing had been sent; sending again was refused the same way. | |
| 7 | L | **fail** | The waiting message was delivered once, but the notice did not say the profile had changed and did not offer "Confirm and start" until "Start now" had been clicked and refused. | [03](03-notice-before-click.png), [04](04-notice-after-click.png) |
| 8 | L+D | **fail** | Refusal and "Confirm and send" next to the button; confirming sends one message. A double click can move the Board. | [05](05-board-before-double-click.png), [06](06-board-moved-live.png), [07](07-board-moved-demo.png) |
| 9 | L | pass | Answer stayed in the card with the reason; confirm sent it once, the question closed, the Board stayed. | [08](08-answer-refused.png) |
| 10 | L | pass | A profile with another endpoint brought up "Switch coordinator provider?" in settings only. | [09](09-other-provider.png) |
| 11 | D (failed confirmation also L) | pass | Composer and Board, refusal and failed confirmation, English and Chinese, light and dark, 1280 and 720 wide: nothing cut off, no English in the Chinese texts. Live, "The coordinator is busy" kept the button and showed why. | [10](10-confirm-failed.png), [11](11-languages-themes.png) |
| 12 | D+L | **fail** | Composer: everything by keyboard, focus back in the composer. Notice "Confirm and start": focus falls to the page body. | [12](12-focus-on-body.png) |
| 13 | D+L | pass | The variable values, the fake token and the endpoint were not on the Board or conversation of the three projects, the Agents, Project or History tabs (last three sessions), the stored conversation entries or the server log. The endpoint shows only in its profile's own form, the token nowhere. Console: only refused requests. | |

## Failures

### Step 8: the second click of a double click lands on what moves up

The developer's doubt is real. When the refusal block goes away, the rail below moves up, and a second click at the same spot hits whatever is now there.

Demo, 9 of 9 tries (1280×800, 1440×900, 720×800; second click 80, 150 and 300 ms after the first):
1. Open `/?demo=m8&view=board&checks=missing&coordinator=changed`.
2. Click "Ask coordinator to configure", then double click "Confirm and send".
3. The second click hits an attention row. The Board opens "CSV export summary" (wide) or "Edit record metadata" (720 wide).

Live, moved in 2 of the 5 tries where the confirmation succeeded:
1. A project with a failing checks report ("Ask coordinator to fix" in the rail) and, below it, an open coordinator question tagged with several features.
2. Edit the profile, reload, click "Ask coordinator to fix", then click "Confirm and send" twice at the same spot, about a third of a second apart.
3. The block was gone after 167 ms; the second click, at 336 ms, hit the chip "Feature number 3" and the Board opened that feature. The other move was a second click at roughly half a second.

The three tries without a move: a card answer (second click at once), a rail with only plain text below (the click selected a word), and a second click that arrived while the button still said "Confirming…". Two further tries never confirmed ("coordinator is busy") and are not counted. An approval card can sit in the same place; I did not see a second click reach "Allow once".

### Step 7: the notice only learns of the changed profile after a refused start

1. Set a wrong model, send a message, wait for the error.
2. Choose Sonnet 5.6 and save.
3. Edit the coordinator's profile.
4. The notice reads "1 message is waiting for the coordinator. Start now", also after a reload and a server restart. Expected: it says the configuration changed and offers "Confirm and start".
5. Click "Start now": refused, and only now the text and "Confirm and start" appear. One more click delivers once.

The demo's `changed` state behaves the same way, so this looks intended by the implementation; it differs from the step as written.

### Step 12: focus falls to the page body after "Confirm and start"

Same defect as step 15 of `coordinator-start-failure`: `/?demo=m8&coordinator=changed-wake&view=chat`, Tab to "Confirm and start", press Enter; the focus is on `body`, not in the composer. Seen live too.

## Confusing or ugly, but passed

- With a message already waiting, a refused send shows two bars with two primary buttons at once, "Confirm and send" and "Start now" (demo `changed`).
- Sending while a message was waiting, or the coordinator was idle, gives no hint of the change beforehand; the first sign is the refusal.
- A confirmed send supersedes an open coordinator question, so its card vanishes from under the pointer too.
