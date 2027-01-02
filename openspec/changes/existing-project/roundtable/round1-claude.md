# Round 1: Claude

Written before reading the other positions.

## Q1. One way to start a Board
Through the conversation; remove the session, its status bar, its History link and `POST /board/draft`. The button sends a message in the person's language to the coordinator, as "Ask the coordinator to bind" does, and the two become one button whose text depends on whether there are features yet. Reason: every rule for messages, Stop, errors, quotas and activity then applies, and `inspect` needs no approval. A second session kind would need all of it again. The drafting instructions move into the coordinator's guidance, in short, or come with that message. Protocol: non-additive removal of the draft request and response; only our own web app uses them. Risk: drafting occupies the coordinator; with faster writing (Q2) that is a minute or two. Adding a project: an offer on the empty Board, and nothing automatic. The person's first message matters more than a map nobody asked for, and a wrong map costs trust. Size M.

## Q2. Binding many tests
A Board is a description in plain words, not an index of tests. 5-12 features with 3-8 samples each are readable; 300 lines are not. So a sample may cover a group: a file, a class or suite, or a name prefix in a file. Its text says what the group checks, and it shows "68 tests passed"; a failure names the exact tests. Data: an optional `tests` list beside `test` on a sample, each entry `{ file, name? }` where the name is a suite or prefix. Additive; an older version drops the field and shows the sample as unbound, without losing the Board if it doesn't write. The server tells the agent which groups exist with their counts, so nobody has to guess how pytest names cases. A test added to a covered file is covered at once, which removes most of the upkeep after each Merge. The single binding stays for behaviour that deserves its own line and for proof by hidden tests. Risk: a broad group hides that a behaviour has no test. The agent should choose the smallest natural group, and the detail lists its tests. Size M-L.

## Q3. What the states promise
- Failed: something that is checked doesn't work.
- Outdated: it passed, but the code has changed since.
- Passed: everything that ran for it passed. What didn't run is named beside it: "3 skipped", "1 without a test".
- Not tested: nothing passed or failed for it.
- Verified: independent proof, unchanged.
So skipped tests and samples without a test no longer turn a feature with passing tests into "not tested"; they are counted in its line. The overview doesn't say "not verified": absence of a special proof isn't news. The feature's detail says it. Protocol: additive (counts), but the meaning of a feature's status changes. Risk: an agreed behaviour without a test hides behind a pass; the count in the line and the coordinator's upkeep must carry that, and "Merged" keeps its own stricter rule. Size M.

## Q4. Skipped tests and Merge
A skip matters when a test that ran on the target no longer runs. Compare by test identity with the last run of the target commit, or of an earlier target commit if the test is in it.
- Skipped there too: nobody is asked; the check counts as passed, and a dependent Task starts.
- Ran there and is skipped now: the coordinator gets the names and must send it back or explain in its approval. The person sees one orange line with the names and confirms.
- New and skipped, or no target run to compare with: the coordinator gets the names and decides; the person sees the count and isn't asked.
An agent that silences a test is the case worth a stop; a missing optional package isn't. Protocol: additive (skips split into known, new and newly skipped, with names). When unknown, no confirmation: the coordinator's review is the signal. Risk: names that change between runs make a skip look new; then it is a matter for the coordinator, not for the person. Size M.
