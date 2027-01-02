# A project that already exists

## Goal

Somebody who adds an existing project gets a Board that describes it, in minutes and in one place, and its states say what they mean. In trial q (`trial/report-q.md`, a Python library with 549 tests) the Board's main button led into a dead end, the detour took nine silent minutes, and afterwards the Board called half of a well-tested library "not tested" while each Merge asked the person to confirm 31 skipped tests they had nothing to do with.

## Constraints

- `design.md` holds the decisions of the roundtable and the two points left to the person. Those two stay as they are today.
- Codex's seat: groups 1-3 (`apps/server`, `packages/protocol`). Group 1 first; group 3 after `heard-at-once` is merged. Gemini: group 4 (`apps/web`), after the protocol parts of groups 1-3.
- `packages/protocol` stays additive, except that the draft request and its schemas go together with the web's use of them. Boards and records of today load unchanged.
- Solid green still needs independent proof, and a group of tests never gets it.
- The one extra run of the target is confined like any check and happens only when a candidate skips something.
- No new view and no setting.

## Capabilities

### Modified Capabilities

- `board/editing`: drafting through the conversation, groups of tests
- `board/evidence`: results of a group, classes of pytest, skips in a feature
- `board/scene`: counts beside a state
- `tasks/checks`, `tasks/merge`, `tasks/lifecycle`: skipped tests against the target, when a check is clean
- `coordinator`: where "Run tests" is
- `web/board`, `web/task-panel`: what the person sees of it

## Success Conditions

1. Tests with reports of pytest (with and without classes, expanded cases), Bun, Node and Vitest: a sample that covers a file, a suite or a prefix has the right counts; each test counts once; the same method name in two classes stays apart and a failure wins; a prefix that ends inside a word is refused with a better one.
2. A test with a report of 549 cases in 9 files without classes: the server lists the unbound tests as groups with counts, and one write with at most 60 samples leaves none unbound.
3. Tests: a feature with 98 passing and 3 skipped tests is passed, with the skips counted in its line, its branch and the overview; one with only skipped tests is not tested; one with an agreed behaviour without a test is not tested, with the counts beside it.
4. Tests: skips that the target has too make a clean check: one click merges, a dependent Task starts at Ready, a remembered click and a carried approval hold. A newly skipped or vanished test goes to the coordinator with its name, and after an approval to the person. Stored records without the new details behave as today.
5. Tests: a draft request reaches the coordinator as one line in the person's language with the instructions attached; the old route, schemas and session kind are gone; a draft session left from before shows as ended.
6. Tests: adding a test to an existing Python file isn't "existing tests modified"; changing one is.
7. Web tests in both languages for group 4.
8. Live with the account "Work" and a fresh clone of the same library: from the click on "Draft the Board" to a filled Board, no approval, no feature called "not tested" because of skips, and a Merge without a second confirmation. Held in the trials t, u and v of 2027-01-02. The Board took 4:45, 4:09 and 6:09; the goal of 4 minutes moved to the change `quicker-draft`.
