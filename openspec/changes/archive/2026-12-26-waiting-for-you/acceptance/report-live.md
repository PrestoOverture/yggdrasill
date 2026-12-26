# Live report: waiting for you

Run on 2026-12-26 on the same server as [fewer approvals](../../fewer-approvals/acceptance/report-live.md), which lists the cards, restarts and other problems. Server from `main` 6aaabc1. Second projects: `tiny` (a new small repository) and `conduit-clone`. Demo steps are reported elsewhere.

**L1–L9: 8 pass, 1 fail (L8, as worded).**

| Step | Result | What the screen showed | Screenshot |
|---|---|---|---|
| L1 | Pass | With `tiny` open, conduit got "1" when a Task there became Ready, and later "2" within 14 s of a request that raised an approval; the tab read "(1)" / "(2) Yggdrasill" (title read in the browser) | [Ready](shots/W-L1.png), [approval](shots/W-L1b.png) |
| L2 | Pass | Merging #2 removed the mark and the tab number; answering and settling lowered it | [L2](shots/W-L2a.png) |
| L3 | Pass | "waiting …" in the tray, Task panel and Board rail: Ready Task ("8 h 1 min"), question ("2 min", "3 min"), approval ("2 min"). In the panel the time is on the card in the thread, not in the header, for a question or approval | [Ready, rail](shots/W-L3-rail.png), [question, panel](shots/W-L3-panel3.png), [question, rail](shots/W-L3-rail2.png), [approval, panel](shots/W-L3b-panel.png), [approval, rail](shots/W-L3b-rail.png) |
| L4 | Pass | Half a message survived a reload, was absent in `tiny`, came back, and was gone after sending and reloading | [reload](shots/W-L4a.png), [other project](shots/W-L4b.png), [sent](shots/W-L4c.png) |
| L5 | Pass | Composition events: no lost or doubled characters; Enter during composition did not send (no real input method was used) | [L5](shots/W-L5.png) |
| L6 | Pass | #4–#6, with no feature, listed under "Not tied to a feature" as Working | [L6](shots/W-L6.png) |
| L7 | Pass | With a passing test and nothing linked: Problems 0, no "matches no sample", both at Ready and in a Board run just after Merge | [Ready](shots/W-L7a.png), [after merge](shots/W-L7b.png) |
| L8 | **Fail** | The clone went from 8 Planned to 7 Merged, 1 Planned after Run tests (154 results). "Foundation" has a green tick and passing tests but counts as Planned; the original project counts it Merged | [result](shots/W-L8b.png), [Planned filter](shots/W-L8c.png) |
| L9 | Pass | Filters: Working, Planned, Merged, Problems; "More" has Failed, Stale, Untested, Changed, Unmapped. No "Verified" | [L9](shots/W-L9.png) |

## L8 failure

1. In a finished project, click "Commit to main" on the Board.
2. Clone it, remove the remote, add the clone as a project, open Board, click "Run tests".
3. Click the "Planned 1" filter: "Foundation" (API foundation) is the one left.

**Cause:** both of its samples are inferred by the coordinator, and only agreed samples (`intent` or `verdict`) count (`apps/server/src/board/scene-cache.ts:153`). The code follows the change's spec ("At least one agreed sample is needed"), while the scenario says any feature whose tests pass. The planner should decide which is wrong. As it stands, a teammate sees a green feature counted as Planned.

**Decision (planner, 2026-12-26):** the spec is right and the scenario's wording was wrong. Nobody agreed on an inferred sample, so it proves no planned behaviour. With the corrected wording L8 passes.
