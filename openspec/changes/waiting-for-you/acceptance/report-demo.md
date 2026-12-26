# Demo acceptance: waiting for you

Run 2026-12-26 on commit `6aaabc1`. Web app in demo mode (Vite, port 4631), headless Chrome 159, real mouse events, 1440×900 and 400×860. Headless Chrome shows no system prompt or notification, so `window.Notification` was replaced by a stand-in that records permission requests, titles and bodies; the click on a notification was fired from a script. Shots are in `shots/`.

**Result: D2–D5 pass, D1 and D6 fail. One extra defect in the two-tab notifications.**

| Step | Result | What the screen showed | Shots |
|---|---|---|---|
| D1 Conversation with several Ready Tasks | **fail** | Each Ready Task has its line with Merge above the composer, but of 17 lines only 3 are fully visible at 1440×900 and 1 at 400 px; the rest need scrolling inside the tray | `demo-d1-1440.jpg`, `demo-d1-400.jpg`, `demo-d1-400-expanded.jpg` |
| D2 Double-click Merge on the first line | pass | Only the clicked Task merged (gaps 40, 300, 600 ms), tried with two different Tasks scrolled to the top of the list; the line that moved up under the pointer stayed. The list's very first line (#1) is refused by the demo and nothing else merged | `demo-d2-before-Tighten.jpg`, `demo-d2-Tighten-300.jpg` |
| D3 Settings → Browsers, allowed and refused | pass | No permission request before the click. Allowed: ticked, still ticked after reload. Refused: unticked, "The browser blocks notifications for this page. Allow them in the site settings…" | `demo-d3-allowed.jpg`, `demo-d3-refused.jpg` |
| D4 Hidden tab, `waiting=arrive`, one and two tabs | pass | Exactly one notification: title "conduit", body "An approval is needed · A question for you" (Chinese: "1 项审批等你处理 · 1 个问题等你回答"). No command text. Clicking it opened conduit. But see the extra defect below | `demo-d4-1tab-clicked.jpg`, `demo-d4-2tab-clicked.jpg` |
| D5 `tasks=loose`, without and with `decisions=confirm` | pass | "Not tied to a feature" lists #41 and #42 as Working; a click opens the Task. "No decisions pending" appears only with that work listed below; with decisions it is gone | `demo-d5-quiet-1440.jpg`, `demo-d5-decisions-1440.jpg`, `demo-d5-quiet-400-list.jpg`, `demo-d5-quiet-opened.jpg` |
| D6 Icon rail, 400 px, dark, Chinese | **fail** | Marks "22" and "1" are readable, with "N 项等你处理" as their names; tab "(23) Yggdrasill"; nothing overflows. In the Chinese Board rail the new rows read "**Task** #41 … **Working**" | `demo-d6-dark-1440.jpg`, `demo-d6-dark-1440-rail.jpg`, `demo-d6-dark-400.jpg`, `demo-d6-light-400.jpg`, `demo-d6-board-zh-400.jpg`, `demo-d6-board-zh-1440.jpg`, `demo-d6-settings-zh-400.jpg` |

## D1 failure

Steps: open `?demo=m8&project=records&view=conversation` at 1440×900 and look at the tray. Visible: #1 (with its "Merge refused" box), #7 (Merging), #13. At 400×860: #1 only. After "Show all" at 400 px: no line is fully visible.

Cause: `apps/web/src/views/M8Shell.css:4572-4579`, `.m8-tray-ready-list` is capped at `min(18vh, 176px)` and scrolls. Nothing in the tray says how many are Ready (its "6 pending" counts approvals and questions; "16 ready" is in the bar below), and the only hint of more is a cut-off button. Up to about five plain lines fit at 1440×900, so whether this fails depends on what "several" means.

## D6 failure

Steps: open `?demo=m8&project=records&lang=zh&view=board&tasks=loose`, scroll the rail to "不属于任何功能".

Cause: these two texts come from the scene, in the **Board's** language (the demo Board is English): `packages/protocol/src/board-m8.ts:512` (`text.state[...]`), shown by `apps/web/src/views/BoardWithoutFeature.tsx:51,54`. The other rail cards there say "任务 #n". `web/shell` asks for status badges in the interface language and Board content in the Board's language; these look like badges. It shows only when the two languages differ.

## Extra defect: no notification after the speaking tab leaves

Steps: turn notifications on; open tab A, then tab B, both on `?demo=m8&project=records&waiting=arrive`; in tab A go to another address (another site, or another URL of the app); switch to a third tab and wait 15 s. Expected one notification from B; got none, in 3 of 3 kinds of address tried. Reloading A or closing A instead works.

Cause: tab A goes into the back/forward cache still holding the "speaker" Web Lock, so B never takes over (`navigator.locks.query()` shows B still pending). With `--disable-features=BackForwardCache` the notification arrives. Nothing releases the lock on `pagehide` or takes it again on `pageshow`: `apps/web/src/App.tsx:1684-1719`, `apps/web/src/state/notifications.ts:162` (`createTabPresence`). Seen in headless Chrome only; desktop Chrome also has this cache.

## Other observations

- The Board's "Working" filter says 0 while two Tasks without a feature run (`demo-d5-quiet-1440.jpg`).
- The Conversation / Board switch has the English `aria-label` "Workspace mode" in Chinese (`apps/web/src/views/MiddleHeader.tsx:137`; older than this change).
- The demo asks `/api/auth/session`, which Vite proxies to port 4317 unless `YGG_PORT` says otherwise, so a demo server can reach a live server on that port.

## Rerun

2026-12-26 on commit `ee26963`, same setup, back/forward cache on. **The two-tab defect is fixed.** Tab A, opened first, leaves and tab B stays; `window.Notification` is the same stand-in. In every run A came back from the cache (`pageshow` with `persisted`).

| Run | Result | Notifications |
|---|---|---|
| A goes to another site, a `data:` page, or another URL of the app; the item arrives while it is away (3 runs) | pass | exactly one, from B |
| Then A goes back and both tabs are hidden (same 3 runs) | pass | still exactly one; A's own late copy of the item stays silent (`demo-rerun-d4-a-back.jpg`) |
| A leaves and comes back before the item arrives, then both are hidden | pass | exactly one |
| The same, then B is closed | pass | exactly one, from A, so A takes its turn again |

Not rechecked, as decided: D1 (the tray height stays; it is meant for a handful of Ready Tasks) and D6 (the Board keeps its own language by design).
