# Demo acceptance: merge in one click

Run 2026-12-26 on commit `6aaabc1`. Web app in demo mode (Vite, port 4631), headless Chrome 159, real mouse events, 1440×900 and 400×860. Shots are in `shots/`.

**Result: D1–D5 pass.**

| Step | Result | What the screen showed | Shots |
|---|---|---|---|
| D1 `?demo=m8&project=records&merge=waiting` | pass | #19 "Merges when checks pass", #18 "…, after #19", each with "Take back", on the row, tray, Task panel (header, thread card, Merge tab) and Board rail ("Merging by itself"). Grey text, no Merge button | `demo-d1-tray-row.jpg`, `demo-d1-panel-19.jpg`, `demo-d1-panel-mergetab-18.jpg`, `demo-d1-rail.jpg` |
| D2 Take back in each of the four places | pass | #18 (queued): Merge is back at once in every place. #19 (rebuilding): shows "Integrating", and about 20 s later "Ready" with Merge | `demo-d2-tray-18.jpg`, `demo-d2-row-18.jpg`, `demo-d2-panel-18.jpg`, `demo-d2-rail-18.jpg`, `demo-d2-19-integrating.jpg`, `demo-d2-panel-19.jpg`, `demo-d2-rail-19.jpg` |
| D3 Double-click Merge on #19 (it will wait) | pass | Still "Merges when checks pass · Take back" after double-clicks from the tray, row, rail (30, 300, 500 ms) and panel Thread and Merge tabs (also 650 ms), although "Take back" appears under the pointer in the tray | `demo-d3-tray-300.jpg`, `demo-d3-row-500.jpg`, `demo-d3-rail-500.jpg`, `demo-d3-panel-Thread-500.jpg`, `demo-d3-panel-Merge-500.jpg` |
| D4 Fallback state (#14) | pass | "Didn't merge by itself: some checks were skipped or couldn't run." with Merge on the tray, row, panel and rail. Clicking it in the tray asks "Confirm Merge with partial checks". In the rail Merge is enabled after ticking "Merge with 2 skipped checks" | `demo-d4-tray-row.jpg`, `demo-d4-panel.jpg`, `demo-d4-rail.jpg`, `demo-d4-clicked.jpg` |
| D5 D1 and D4 in Chinese, dark, 1440 and 400 px | pass | Nothing overflows; the app's own words are Chinese (the rest is demo data) | `demo-d5-400-tray-wait.jpg`, `demo-d5-400-tray-fb.jpg`, `demo-d5-400-panel-wait.jpg`, `demo-d5-400-panel-fb.jpg`, `demo-d5-400-rail-wait.jpg`, `demo-d5-400-rail-fb.jpg`, `demo-d5-1440-tray-wait.jpg`, `demo-d5-1440-rail-wait.jpg` |

## Other observations

- While a taken-back rebuild runs, #19 leaves the tray and the rail; only the row, sidebar and panel say "Integrating" / "Working". The panel's thread card is still headed "Ready to merge", with a greyed Merge and "Task is no longer ready" (`demo-d2-19-integrating.jpg`).
- A waiting #19 row shows "24h 3m" as elapsed time seconds after the click. Probably the demo fixture's old date; worth a look on the live run.
