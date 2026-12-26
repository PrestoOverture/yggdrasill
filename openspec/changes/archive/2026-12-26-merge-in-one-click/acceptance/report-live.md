# Live report: merge in one click

Run on 2026-12-26 on the same server and project as [fewer approvals](../../fewer-approvals/acceptance/report-live.md), which lists the cards and restarts. Server from `main` 6aaabc1. Demo steps are reported elsewhere.

**L1–L8: 8 pass, 0 fail.**

| Step | Result | What the screen showed | Screenshot |
|---|---|---|---|
| L1 | Pass | Three tiny Tasks (#4–#6) in parallel, all Ready; a Merge line for each above the composer (#3 was Ready too) | [L1](shots/M-L1.png) |
| L2 | Pass | One click each within 1.5 s: #4 merged; #5 "Merges when checks pass", #6 "…, after #5". Both merged with no further click | [waiting](shots/M-L2a.png), [merged](shots/M-L7b.png) |
| L3 | Pass | `git log`: "Merge Task #4: Add MIT LICENSE file", "Add MIT LICENSE file (Task #4)" and so on; no internal IDs | — |
| L4 | Pass | #7 and #3 clicked; #3 waited and was taken back. It was not merged, Merge was back after about 1.5 minutes of checks, and one click merged it | [waiting](shots/M-L4a.png), [taken back](shots/M-L4b.png), [Merge back](shots/M-L4c.png), [merged](shots/M-L4d.png) |
| L5 | Pass, see note | The conflict in `README.md` was repaired with no question; #7 kept both lines and one click merged it. `README.md` on `main` holds both | [L5/L4](shots/M-L4a.png) |
| L6 | Pass | A change sent to #3 while it waited for #2 was in its first prompt ("Build the changed version from the start"). It built it, with a test, and asked nothing about it | [sent](shots/M-L6a.png), [thread](shots/M-L6b.png) |
| L7 | Pass | Server restarted while #5 and #6 waited; after reload both still said so, and both merged by themselves | [after restart](shots/M-L7a.png), [merged](shots/M-L7b.png) |
| L8 | Pass | After the last merge: no worktree folder under `.git/yggdrasill/worktrees` and no `ygg/` branch, in `conduit` and `tiny` | — |

**Note on L5:** the commit on `main` was made while #7 was still running, so the conflict was found at its first integration and repaired before it first became Ready. The path "Ready, click Merge, then repair" was therefore not exercised live.

No problems specific to this change. While a taken-back merge is being checked, the tray shows nothing for that Task; only the sidebar says "Working".
