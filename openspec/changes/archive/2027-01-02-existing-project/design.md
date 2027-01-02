# Design: an existing project on the Board

Roundtable of 2027-01-02, two rounds: Claude, the Codex seat (Sonnet 5.6 while Codex was out of quota) and Gemini. Positions are in `roundtable/`.

## Decided by all seats

**One way to start a Board.** The draft session, its route and schemas go. Drafting is a message to the coordinator with an intent; the conversation shows one line, the server adds the instructions. Stop, errors, questions and activity are those of the conversation, and reading needs no approval. "Ask the coordinator to bind" goes the same way. An empty Board offers it. Nothing starts when a project is added: it spends quota, and the person's first message comes first.

**A sample may stand for a group of tests.** `covers` on a sample, additive in `board.json`, `version` stays 1. A group is a file, a suite or class, or the tests of one file (and suite) whose names start with a prefix that ends at a separator. Each test counts once: exact binding, then the longest prefix, then suite, then file. The server lists unbound tests as such groups with counts, and a write returns what each group caught. pytest classes are kept apart, and duplicate names take the worst result.
- *Older versions* ignore `covers`, show such samples as not tested and drop the field when they edit the Board. `version: 2` would make the Board unreadable for them and was rejected.
- *Proof:* a group never turns solid green. A behaviour that needs independent proof has its own sample with one test.

**Skips don't hide passes.** A skipped sample stays "not tested, skipped", but no longer lowers a feature in which something passed. The count stands beside the state everywhere. No stored status `skipped`, because `state.json` is shared with older versions. "Not verified" is said once in the feature's detail.

**Skips at Merge.** Compared by file, name and count with a confined run of the target with the same command, directory and setup: an earlier candidate's result if it is that commit, otherwise one run, only when the candidate skips something.

| Case | Who |
|---|---|
| Skipped on the target too | nobody; counted and listed, and dependent Tasks start |
| Passed or failed on the target and now skipped, or missing while the number of skips rose; or new and skipped | the coordinator first: send back, or approve with the reason. If it remains, the person confirms, with the names |
| Nothing passed | the person confirms, as for unavailable checks |

The stored outcome stays `partial` with additive details, since older versions can't read a pass with skips; one shared rule says when a check is clean, for dependent Tasks, lines, remembered clicks, carried approvals and the web.

## Not agreed: the person decides

Until then both stay as they were before this change.

1. **A feature with passing tests and one agreed behaviour without any test.** Codex seat and Claude: "not tested", with the counts beside it ("没测 · 1 项没有测试 · 98 项通过"), because nobody checked something that was agreed. Gemini: "passed · 1 without a test", because "not tested" beside 98 passes repeats the false alarm and discourages writing down what has no test. *As built: not tested.*
2. **Skips when the target can't be compared** (its run failed, timed out or has no names). Claude and Gemini: the person confirms, with names and the reason, because unknown must not look fine and remembered clicks would merge by themselves. Codex seat: the coordinator decides and the person only sees it, because a confirmation nobody can judge is a rubber stamp. *As built: the person confirms.*

## Alternatives rejected

- Giving the draft session approve, refuse and stop: a second conversation.
- Binding in the background in parts: with groups it takes under a minute.
- Comparing skip counts only: one new skip and one fixed one would look the same.
