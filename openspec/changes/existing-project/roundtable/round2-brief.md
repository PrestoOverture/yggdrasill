# Round 2

All seats agree on most of it. Agreed by all three, unless a seat now objects:

- **Q1:** drafting goes through the conversation; the draft session, its route and schemas go. The button sends one line, the server adds the instructions (`intent: "draft_board"`). An empty Board offers it; nothing starts when a project is added.
- **Q2:** a sample may stand for a group of tests. Additive in `board.json`, `version` stays 1. About 40-60 samples for a library like this. The server lists groups with counts. pytest classes and expanded case names are matched properly; duplicate names take the worst result.
- **Q3:** a skipped test no longer turns a feature with passing tests into "not tested"; the count stands beside the state. The overview doesn't say "not verified"; the detail says it once.
- **Q4:** tests skipped on the target too ask nobody, and dependent Tasks start. Newly skipped tests go to the reviewer first and, if they remain, to the person, with names. If the target has no comparable result and the candidate skips something, the server runs the target once, confined.

Open between the seats:

1. **Free name prefixes in a group (Q2).** Backend seat: file, suite or class, or one parameterised function, no free prefixes. Claude and Gemini: prefixes too. Fact: `test/test_output.py` in the trial's project holds 230 functions, no class, and covers formats of two features, named `test_simple_…`, `test_grid_…` and so on.
2. **A feature with passing tests and a behaviour without any linked test (Q3).** Backend seat: still "not tested". Claude: "passed", with "1 without a test" beside it. Gemini: "passed" from one passing test on.
3. **A stored sample status `skipped` (Q3).** Gemini: add it. Backend seat: don't, statuses are stored in `state.json` and an older server can't read an unknown one. Claude: no opinion in round 1.
4. **No comparison possible (Q4).** Backend seat and Gemini: the person confirms, as today, with names and the reason. Claude: the coordinator decides, the person isn't asked.
5. **How the check is stored (Q4).** Backend seat: outcome stays `partial`, with additive skip details and one shared "clean" rule. Gemini: such a check becomes `passed` (non-additive).

Reply once per open point and, if you object, per agreed point: agree, revise or object, with the reason. At most 350 words in all.
