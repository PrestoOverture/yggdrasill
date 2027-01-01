## MODIFIED Requirements

### Requirement: Task attachment
A Task SHALL attach only an active frozen version from its project matching the target tip, or the candidate below when the Task builds on one. The server rechecks that base before worker checkout and keeps the attachment private during dispatch. The worker prompt receives no package identifier.

#### Scenario: Target advances
- **WHEN** a packaged Task waits until its dispatch base has moved
- **THEN** dispatch fails and the coordinator needs a Task for the new base

#### Scenario: Candidate below
- **WHEN** a package was frozen on the candidate of #2 and a Task that depends on #2 attaches it
- **THEN** it is accepted, and a package frozen on the branch tip is not
