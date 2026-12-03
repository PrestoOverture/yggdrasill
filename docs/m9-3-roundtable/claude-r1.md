# Claude — round 1 (written before reading the other seats)

## 1. Direction
Not either/or, but the split matters: **code produces facts, agents make judgements, gates only protect safety.** The PRD's "facts only from scripts" is the Board's value; it does not require facts to block anything.
- Keep as gates (safety/integrity, cheap, no judgement): confined integration check, conflict-marker check, Land refusals (moved target, dirty checkout), dependency blocker.
- Keep as signals only: existing-tests-modified, revert falsification / solid green, Verify, watchdog. They already do not block Land; they feed the coordinator and the Board. That is the right shape, so M9.1–M9.2 is not drift.
- The drift risk is M9.3: hidden packages add private MCP tools, leak guards, an isolation probe and per-Task extra runs to defend against a worker gaming tests. With override allowed, they become a signal anyway, at high cost.

## 2. M9.3
Defer the hidden-package machinery. Reshape the goal ("tests the worker did not write and could not tailor its code to") as **tests written after the worker is done, by someone else**: a reviewer agent adds acceptance tests against the brief once the candidate is ready. Secrecy comes from timing, so no isolation probe is needed. Those tests run through the existing check and revert falsification and can earn solid green (`source: "revert"`). Cost: one reviewer turn plus one check run (+1 revert run if production changed) per Task.

## 3. Organisational correction
- **Review step before Land** (default on, per-project toggle): when a Task is ready, the server starts a read-only reviewer session, ideally a different provider from the worker. Input: brief, diff, check results, flags. Output: a verdict (`ok` / `concerns` / `rework`), findings, optional added tests (as a follow-up commit through a short Task). The coordinator acts on it: rework goes back to the worker with findings; the person sees one line on the ready card, never an approval queue.
- **Brief as contract:** the coordinator's Task brief gets Goal / Constraints / Success Conditions (as in our own Goal Contracts) so the reviewer has something to check against.
- **Drift during work:** the coordinator already gets wakes; add the reviewer's verdict to them. Roundtable stays a coordinator tool for decisions, not per Task.
- Cost: ~1 reviewer turn per Task (+1 rework round when needed); no extra human steps.

## 4. Before dogfooding
1. 15.10/15.11 (Verify in scene/web).
2. Approval noise: coordinator read-only shell commands allowed without a card.
3. Review step (above), with brief-as-contract.
4. Approve on Board cards (Next 2) only if still needed after 2.
5. Worker probe robustness (Next 4).
Then use Yggdrasill on a second project.

## 5. Pilot
On a clone of this repo, run 4–5 real items from roadmap Next through the coordinator with the review step on, with one Task seeded to drift (brief says X, worker told privately to do Y, or a test that passes without the change). Success: the reviewer flags the drift and the coordinator sends rework without the person; reviewer cost per Task recorded.

## Open for the person
Review step default on? Same provider allowed as reviewer when only one is signed in?
