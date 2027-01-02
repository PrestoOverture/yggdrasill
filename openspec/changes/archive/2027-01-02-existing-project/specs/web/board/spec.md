## REMOVED Requirements

### Requirement: Failed Board draft
**Reason**: Drafting is a turn of the coordinator.
**Migration**: The conversation's error notice, also shown on the Board, covers it.

## ADDED Requirements

### Requirement: Sample that stands for many tests
A sample that covers a group SHALL show its text with the numbers of its tests, and on a failure the first failing test. Its detail lists failed and skipped tests first and the passed ones on demand.

#### Scenario: Passed with skips
- **WHEN** 38 of 42 tests pass and 4 are skipped
- **THEN** the sample says that 38 passed and 4 were skipped

### Requirement: Missing proof said once
That a feature has no independent proof SHALL stand once in its detail and not beside its name, in the tree or in the overview.

#### Scenario: No Docker
- **WHEN** nothing can be verified on this computer
- **THEN** a feature whose tests pass reads "passed"

## MODIFIED Requirements

### Requirement: Drafting the Board
Clicking "Draft the board" SHALL send one line to the coordinator, without a dialog, and keep the person on the Board, which shows the coordinator's activity with Stop and fills as drafting progresses. Without a coordinator it SHALL open Settings → Agents instead. While the request waits or runs, the button says so.

#### Scenario: Starting a Board draft
- **WHEN** the person clicks "Draft the board" in a project with a coordinator
- **THEN** the conversation has one line that asks for it, and the Board shows the progress

#### Scenario: No coordinator
- **WHEN** the person clicks "Draft the board" in a project without a coordinator
- **THEN** Settings → Agents opens and no draft starts

### Requirement: Board header actions
The Board header SHALL display `Run tests` and `Mark as read`, and keep drafting the Board again in the More menu once there are features, disabling any unavailable action with a localized reason.

#### Scenario: Actions disabled while verification runs
- **WHEN** a Board test run or sample verification is active
- **THEN** the header indicates the active run and disables `Run tests` with a localized reason

### Requirement: Unverified passes
A passing sample without independent acceptance proof SHALL read "Passed", with a one-line explanation of the missing proof in its detail. The interface does not use "unfalsified". When the Verified count is zero, its pill gives the server's reason.

#### Scenario: Zero verified
- **WHEN** acceptance is unavailable and the person points at or focuses the Verified pill
- **THEN** the reason is shown
