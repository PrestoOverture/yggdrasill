# Nothing slips through

## Goal

What a Merge brings to the branch is exactly what was checked and clicked, and the coordinator hears of all of it. Codex's review of the server work of 2027-01-02 reproduced ten defects at `63219ce`: three let wrong content merge (discarded work returns through a conflict repair; failures in test reports get lost in two ways), five leave a Task stuck, lose an update or credit the wrong test, two are smaller.

## Constraints

- Codex: `apps/server`, and `packages/protocol` only if a fix needs it, additive.
- Each defect gets a test that fails before its fix. The smallest sensible fix; no new mechanism where an existing one can carry it.
- A single report file works as before, and so does a command that writes no report.
- A check that couldn't read everything it should isn't a pass. It is a fact for the person and the coordinator, not a new gate: what is allowed after an unavailable check stays allowed after confirming.
- Out of scope: the web app; what `keep-up-with-the-person` changes.

## Capabilities

### Modified Capabilities

- `tasks/lifecycle`: a requested move survives a repair; a Task that ends below a line that already waits
- `tasks/checks`: reports that can't all be read, linked or repeated reports, packages
- `tasks/merge`: a Git error after the branch moved; the update for a merged line

## Success Conditions

1. Tests in a real repository: #1 adds a file, #2 on top is repaired after a conflict, #1 is discarded and #2 moved to the branch during the repair. After #2's Merge the branch doesn't hold #1's file, also with a restart in between.
2. Tests for reports: more reports than one check reads, a folder that is too deep, an unreadable entry beside a failing report, a reports folder replaced by a link, one file reachable twice, a case of a file that its package no longer has. No failure is lost, nothing old counts as new, nothing counts twice, nothing is credited to another package.
3. A test fails each Git command that runs after the branch has moved, once, in a line of four: no Task stays in Merge, the line goes on or stops with a reason, and the coordinator gets one update that names exactly what merged.
4. A test discards a Task whose dependents were already blocked: the coordinator is woken for them.
5. A test merges a line while the Board's optional preparation fails, and one with a Task without changes: the update still names every merged Task, and a dangling link in the project doesn't keep a coordinator from starting.
