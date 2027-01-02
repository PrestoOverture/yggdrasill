## ADDED Requirements

### Requirement: New skips in the review
The review request SHALL name the tests that are newly skipped or missing, and the coordinator sends the Task back or approves it with the reason.

#### Scenario: Test skipped by the worker
- **WHEN** a candidate skips a test that passed on the target
- **THEN** the review names the test

## MODIFIED Requirements

### Requirement: Check confirmations
Merge SHALL require separate explicit confirmation for unavailable checks or for partial checks that aren't clean on the chosen SHA, even after coordinator approval. The partial challenge names the new skips, or says why they couldn't be compared. A passing host result for the same candidate waives only the partial confirmation. Confirmation challenges return 409 without posting a Git refusal.

#### Scenario: Partial host run
- **WHEN** both confined and host checks skipped a test that the target runs
- **THEN** the person must still confirm the skipped checks

#### Scenario: Known skips
- **WHEN** all skipped tests are skipped on the target too
- **THEN** one click merges

### Requirement: Remembered Merge
When a moved target makes a Merge that needed no confirmation rebuild, the server SHALL remember the click and merge once the rebuilt candidate has the same worker commit, a clean check, an approved review and no acceptance concern. Otherwise it stays Ready with the reason and needs a new click. The click survives a restart. Several remembered clicks on one branch are worked off in order.

#### Scenario: Three clicks
- **WHEN** the person clicks Merge once on each of three Ready Tasks that don't conflict
- **THEN** all three merge without another click

#### Scenario: Rebuilt checks skip cases
- **WHEN** the rebuilt candidate passes with newly skipped cases
- **THEN** it is Ready, not merged, and says why

### Requirement: Approval carried over
A rebuilt candidate SHALL keep the coordinator's approval when the worker commit is unchanged, the target merged in without a conflict, no hidden package is attached and the check is clean. The summary says that it was carried over.

#### Scenario: Only main moved
- **WHEN** another Task merges and an approved Task is rebuilt with a clean check
- **THEN** it is Ready again without a new review
