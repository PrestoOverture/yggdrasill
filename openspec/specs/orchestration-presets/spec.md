# orchestration-presets Specification

## Purpose

Describes the server's saved presets and runs, including delegation, snapshot discussions and manual handling of worker branches.

## Requirements

### Requirement: Saved presets
A new installation SHALL offer Solo, Claude leading Codex, and a two-round Claude and Codex discussion synthesized by Claude. Clients SHALL be able to list, create, edit and delete presets persistently.

#### Scenario: Delete a built-in
- **WHEN** the person deletes a built-in preset and reopens the same data folder
- **THEN** the preset remains absent

### Requirement: Preset roles
Solo SHALL require at least one participant. Lead–workers SHALL require one lead and at least one worker. Roundtable SHALL require at least two participants, exactly one synthesizer and one to five whole rounds.

#### Scenario: Invalid edit
- **WHEN** a client tries to save a roundtable with six rounds
- **THEN** the server answers 400 and keeps the old preset

### Requirement: Run overrides
Starting a run SHALL require a known project and preset and a nonblank prompt. The client SHALL be able to override role profiles, rounds and the worker limit without changing the saved preset. The effective worker limit SHALL be a positive integer when supplied.

#### Scenario: Duplicate override
- **WHEN** the client changes the same role twice in one run request
- **THEN** the server answers 400 before creating a run

### Requirement: Run history
The server SHALL save a run before publishing it and keep its status and participating sessions available in History.

#### Scenario: A new participant joins
- **WHEN** a session is added to a running preset
- **THEN** subscribers receive the updated run and it is available in the project's run list

### Requirement: Solo prompts
Solo SHALL give each participant a separate session and the original prompt.

#### Scenario: Two participants
- **WHEN** a Solo run has two participants
- **THEN** each receives the same prompt independently

### Requirement: Lead capability
A lead SHALL support HTTP or stdio MCP to receive delegation tools. If neither is available the server SHALL fail the run with the reason before prompting the lead.

#### Scenario: No supported transport
- **WHEN** initialization establishes that the lead cannot use MCP
- **THEN** the run reports the missing capability

### Requirement: Delegation queue
A lead SHALL be able to delegate, list workers and wait for a specific worker. Delegation SHALL return an ID immediately, use the first worker profile when none is specified and queue excess work in order. The default concurrency limit SHALL be one.

#### Scenario: Two requests
- **WHEN** the first worker is busy and a second request arrives under the default limit
- **THEN** the lead can see the queued worker before its session starts

### Requirement: Worker checkout
Each delegated worker SHALL receive its task as the prompt in a separate worktree on a new branch based on the registered checkout's HEAD at worker start.

#### Scenario: Two workers
- **WHEN** the lead delegates two tasks
- **THEN** the workers have distinct branches and working directories

### Requirement: Worker results
Waiting for a worker SHALL return its status, final reply or available error, and a change summary against its starting commit after successful worktree finalization. Normal run completion SHALL wait for both the lead and all delegated work.

#### Scenario: Lead finishes first
- **WHEN** the lead returns while a worker still awaits approval
- **THEN** the run remains active

### Requirement: Saving uncommitted work
The server SHALL commit pending worker changes on the managed branch at delegated turn finalization and check again before merge. It SHALL use the first nonblank task line when available and supply missing Git identity details for that commit only.

#### Scenario: Worker leaves edits
- **WHEN** a worker finishes with uncommitted tracked edits and new unignored files
- **THEN** the worker branch includes the edits and files without staging them in the main checkout

### Requirement: Manual merge
Manual merge SHALL create a merge commit on the current branch of the main worktree. The server SHALL answer 409 for a dirty or detached main checkout, a merge already in progress, a snapshot or a branch with nothing new to merge.

#### Scenario: Already integrated
- **WHEN** all the worker's commits are already in the main checkout's history
- **THEN** the server reports nothing to merge

### Requirement: Merge conflicts
On a merge conflict the server SHALL abort the merge and report conflicting paths with 409.

#### Scenario: Same line edited
- **WHEN** the worker and main branch have incompatible edits to the same line
- **THEN** the response identifies the file and the main checkout has no merge in progress

### Requirement: Discarding a worktree
Discard SHALL remove the managed worktree and its worker branch if present. Preset controls SHALL refuse to merge or discard Task and integration worktrees.

#### Scenario: Task worktree
- **WHEN** the client tries to discard a known Task's worktree through preset controls
- **THEN** the server answers 409 and directs the client to the Task

### Requirement: Roundtable discussion
Roundtable participants SHALL answer the original prompt independently, then receive the other participants' previous answers in each later round. The synthesizer SHALL receive all final answers and its reply SHALL become the run result.

#### Scenario: Second round
- **WHEN** two participants complete the first round
- **THEN** each receives the other's answer alongside the original prompt

### Requirement: Roundtable snapshots
Participants and the synthesizer SHALL each use a separate detached worktree at the run's starting commit. The server SHALL close snapshot sessions and remove their worktrees before reporting success.

#### Scenario: Checkout advances
- **WHEN** the project advances before synthesis
- **THEN** the synthesizer still uses the participants' original commit

### Requirement: Read-only permissions
Read-only preset sessions SHALL have no Board write tools. Outside read, search, think and fetch the server SHALL reject permission requests automatically or cancel them if rejection is unavailable.

#### Scenario: Edit request
- **WHEN** a roundtable participant requests permission to edit
- **THEN** the transcript records the refusal without waiting for the person

### Requirement: Run cancellation
Cancelling a running preset SHALL stop queued delegation, close participating sessions and attempt snapshot cleanup. A stored running roundtable SHALL remain cancellable after restart. Repeating cancellation on a finished run SHALL return its existing outcome.

#### Scenario: Interrupted roundtable
- **WHEN** the person cancels a stored running roundtable after restart
- **THEN** the server closes the interrupted sessions and removes their recorded snapshots
