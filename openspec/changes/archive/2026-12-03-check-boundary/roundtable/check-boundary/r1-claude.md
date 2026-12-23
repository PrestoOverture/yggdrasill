# Round 1 — Claude (written before reading the other seats)

**Keep checks inside the boundary.** The check executes the candidate, which is code no person has reviewed yet (sources, tests, package scripts, install hooks). Running it unconfined would be the first time worker-written code runs with the person's full rights, and it happens before Land, before anyone looks at the diff. The boundary is what makes a passed check trustworthy as a gate: the check cannot rewrite the person's checkout, move refs in the common Git dir, or read Yggdrasill's secrets and database. It does not stop network or reads elsewhere, but it keeps the Land guarantee intact.

**Nested sandbox → visible skip, not a hole.** The server already sets `TMPDIR` etc. for confined processes; add a marker (e.g. `YGG_CONFINED=1`). Tests that need `sandbox-exec` skip with a reason when it is set. The check result records the number of skipped tests from the JUnit report, and the Land card shows "passed · N skipped" so the person sees that part was not verified. The full suite still runs in the person's own `bun test` and in CI.

**Projects whose tests truly cannot run confined**: a per-project setting "Run checks without the filesystem boundary", off by default, recorded on each check and shown on the Land card. Later, not in the first fix.

**Dependencies**: the worktree setup step (install) runs inside the same boundary, with caches allowed by host permissions as today.

Gives up: those 22 tests are not part of the Land gate for this repository.
