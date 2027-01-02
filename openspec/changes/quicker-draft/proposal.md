# A quicker draft

## Goal

The Board of an existing library is filled in under four minutes, its outline in under one, and a person who waits knows what comes when. A handful of small things that cost trust in trial v (`trial/report-v.md`) are gone: a coordinator that believes a cancelled Task still runs, a Stop button that moves away from the pointer, numbers that contradict each other.

Where the 6:09 of trial v went: a failed `get_board` and four rounds of reading before the outline; an extra round of reading for each of four Board writes, because the reply repeats whole features and Antigravity puts a result of 10 KiB or more into a file; about 45 seconds of thinking per branch over which prefixes select which tests, and a second pass after the run, because some matched nothing.

## Constraints

- **Group 1, Codex seat:** `apps/server`, `packages/protocol` (additive only). **Group 2, Gemini:** `apps/web`. Nobody edits the other side.
- Specs to follow: `board/editing`, `board/evidence`, `coordinator`, `web/board`, `web/conversation`, `web/shell`.
- The server reads the repository for the overview only the way `inspect` does: tracked files, the same limits and the same refusal of paths outside the project. No contents of files that `inspect` wouldn't show.
- The overview and the reply to a write stay under 9,000 bytes each.
- A draft still needs no approval, never asks, and Stop ends it.
- Small changes are preferred over new mechanisms: reuse the existing grouping of tests, the update that a coordinator turn already gets, and the existing components.
- Out of scope: whether Ready Tasks count in Working (decided in `signs-of-life`), the wording of independent acceptance, terminal fonts.
- This computer overheats: one test run at a time, with `nice`, only the affected files; no full suite. Claude runs it once before the push.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `board/editing`: overview for an empty Board, short replies to writes, tests run before they are bound
- `coordinator`: hears what the person did to a Task
- `web/board`: waiting for a draft, number of features, Not tested in the menu, examples over several lines
- `web/conversation`: Stop stays in place

## Success Conditions

1. Tests: `get_board` in a project without a Board isn't an error. It returns `rev: 0` and an overview: the start of the README, the tracked files (folders with counts where there are too many), the test files, and the test script or runner it can tell from the build configuration. At most 9,000 bytes also for a repository of 20,000 files and for a README in Chinese. Files that are untracked or outside aren't in it.
2. Tests: the reply of `apply_board_changes` and of the single Board writes has the revision, what was applied, the IDs of the items the server created, and everything the agent has to act on (counts of groups, warnings, errors per change). It doesn't repeat texts the agent sent. A write of nine features with sixty samples gets a reply under 9,000 bytes. After a revision mismatch the reply says which features changed or how to read them.
3. Test: the draft instructions ask for the test command in the outline's write, then for `run_tests` once, and then for one write per branch that takes the groups and prefixes from the run's `unbound.groups`; where there is no run or it has no report, the groups come from the test files as today. No second run at the end unless the command changed.
4. Tests: after the person cancelled, discarded or retried a Task, the coordinator's next turn says so, once, in the update that it gets anyway, also after a restart. If the Board has agreed behaviours of a cancelled Task without a test, it is asked to remove them or keep them as planned, in line with what the person wants.
5. Web tests in both languages:
   - Without a Board and while the coordinator drafts one, the Board says what comes: the outline after about a minute, then branch by branch with its tests. During the draft "Checks aren't configured" with its button isn't shown, and a feature without samples isn't called "not tested".
   - The header says how many features the Board has.
   - "Not tested" in the More menu has exactly the features whose state is not tested; a passed feature isn't in it.
   - A behaviour or an example with line breaks keeps its lines and spaces, in a fixed-width font if it has more than one line.
   - Stop is in the same place for the whole turn, whatever the text beside it says.
   - In the settings Tab reaches every control in order, also past the field for the model, and back with Shift+Tab. (In trial v the focus fell to the page after that field, and nothing below could be reached by keyboard.)
   - A click on a feature on the Board shows that feature, also while a Task is open in the panel.
   - A sample that covers a file whose other tests belong to other samples doesn't claim "all tests in" that file.
   - After a Merge the Board doesn't show the old numbers again between "updating" and the new ones.
6. Live with the account "Work" on a fresh clone of the same library, three drafts: the outline in under 60 seconds and the filled Board in under 4 minutes in at least two of them, with no more unbound tests than in trial v (55).
