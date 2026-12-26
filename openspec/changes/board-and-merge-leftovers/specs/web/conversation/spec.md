## ADDED Requirements

### Requirement: Checks that run again after a Merge was taken back
A Task whose remembered Merge was taken back SHALL stay in the tray and the Board's "Ready to merge" group while only its checks run again. It says so and offers no Merge until it is Ready. It leaves both places when the checks fail or its worker starts again.

#### Scenario: Click taken back
- **WHEN** the person takes a waiting Merge back and the rebuild is still running
- **THEN** the Task stays in the tray and says that its checks run again, and Merge returns once they pass
