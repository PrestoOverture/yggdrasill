## MODIFIED Requirements

### Requirement: Lost review
Undelivered reviews SHALL wait through coordinator startup or restart recovery. Missing, lost, interrupted or failed coordinators release checked work with an unreviewed reason, except after the person's Stop or while a usage limit with a known reset time stands. Unresolved acceptance failure takes precedence as a concern with a failure count. Restart can resume a pending verdict and control on the exact checked attempt.

#### Scenario: Delivered review interrupted
- **WHEN** the server restarts during a review without a verdict
- **THEN** the checked candidate can reach Ready without a second worker turn

## ADDED Requirements

### Requirement: Review the person stopped
When the person stops the coordinator during a review, the candidate SHALL stay in review and say that it waits because of the Stop, also after a restart. A review that waited behind the stopped turn waits with it. It doesn't start the coordinator by itself. The coordinator's next start, for whatever reason, reviews the same candidate. The person can merge it meanwhile without a review after confirming.

#### Scenario: Stop during a review
- **WHEN** the person presses Stop while the coordinator reviews #2, and then asks what is left
- **THEN** #2 isn't shown as Ready before the coordinator has reviewed it in the session that answers

### Requirement: Reason for a missing review
A verdict of "not reviewed" SHALL carry a code for its reason besides the summary, so that the person reads it in the language of the interface.

#### Scenario: No coordinator
- **WHEN** a Task is Ready without a review because the project has no coordinator
- **THEN** the verdict has the code for it, and a Chinese interface shows a Chinese reason
