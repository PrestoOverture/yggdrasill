## MODIFIED Requirements

### Requirement: Prerequisites
A Task SHALL wait until each of its prerequisites in the project has merged or can be built on. A failed, cancelled, discarded or integration-blocked prerequisite makes the wait coordinator-owned and queues a wake naming the blocker and cause. Continuing a parked prerequisite restores the ordinary dependency wait when its turn starts.

#### Scenario: Failed retry
- **WHEN** a prerequisite pauses after an unsuccessful automatic repair
- **THEN** its dependent stays waiting and reports that prerequisite as failed

#### Scenario: Prerequisite is Ready
- **WHEN** the only prerequisite is Ready with passed checks and an approved review
- **THEN** the dependent starts without a Merge

## ADDED Requirements

### Requirement: Building on unmerged work
A Task SHALL build on an unmerged prerequisite only when that one is Ready with fully passed confined checks, an approved review and, if attached, passed acceptance, and has no waiting message, running host check or open decision. The worker then starts on exactly that candidate.

#### Scenario: No checks configured
- **WHEN** the prerequisite is Ready with unavailable checks
- **THEN** its dependent waits for the Merge

#### Scenario: Message to the prerequisite
- **WHEN** a message waits for a Ready prerequisite
- **THEN** nothing new starts on it

### Requirement: One line of unmerged work
A Task with several unmerged prerequisites SHALL start only when one of their candidates contains all the others. It then builds on that one.

#### Scenario: Two prerequisites side by side
- **WHEN** a Task needs #2 and #3, both are Ready and neither builds on the other
- **THEN** it waits until one of them has merged and the other was rebuilt on it

### Requirement: Limits of unmerged work
At most five unmerged Tasks SHALL form a line, and at most six Tasks of a project build on unmerged work at a time. Queued work that builds on nothing unmerged goes first when slots are short. A Task held back by a limit says which one.

#### Scenario: Sixth in line
- **WHEN** a Task depends on the fifth unmerged Task of a line
- **THEN** it waits for a Merge and says that the line is full

### Requirement: Change below a Task
When a Task is reworked, gets a message or is rebuilt, each Task built on its earlier candidate SHALL leave Ready at once, drop its running checks and review, and wait for it. A worker that runs there finishes its turn, and one cut short is finished on the same checkout first. Results for an older base are dropped, also after a restart.

#### Scenario: Rework at the bottom
- **WHEN** the lowest of four Ready Tasks gets a message
- **THEN** the other three wait for it and none of them can be merged

#### Scenario: Message withdrawn
- **WHEN** the waiting message is taken back before the worker got it
- **THEN** the Tasks above are Ready again without a rebuild

### Requirement: Moving onto the changed work
Once the changed Task can be built on again, the server SHALL rebuild each Task above it in order from that Task's own changes alone, without a worker turn. The Task's checkout moves with it and its earlier commits are kept. Work that was removed below doesn't return, also after a failed rebuild or a restart. A conflict goes to the ordinary repair.

#### Scenario: File dropped below
- **WHEN** a rework of #2 removes a file it had added and #3 never touched it
- **THEN** the new candidate of #3 doesn't contain the file

### Requirement: End of a prerequisite that was built on
When a Task that others build on is discarded, cancelled or fails, those others SHALL keep their work and wait, and the coordinator is woken once for the whole line. The coordinator can move a Task's own work to the branch, with fresh checks and review, or discard it.

#### Scenario: Lowest Task discarded
- **WHEN** the person discards #2 and three Tasks build on it
- **THEN** the coordinator gets one wake naming the three, and nothing of them is lost or merged
