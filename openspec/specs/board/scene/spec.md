# board/scene Specification

## Purpose

Defines the shared tree, status signals and detail levels that clients receive from the Board.

## Requirements

### Requirement: Shared scene
Given the same Board facts and options the compiler SHALL produce the same scene. It supplies both maps, actions and overview, branch and feature details. Sample detail is available separately on demand.

#### Scenario: Refresh Task data
- **WHEN** the same Task snapshot is added to the same base separately or in a full compile
- **THEN** both produce identical scenes with the same geometry and sample statuses

### Requirement: Private acceptance data
The scene and sample detail SHALL NOT contain acceptance package identifiers, private test names, test source or diagnostics. Acceptance appears only as outcomes, counts, proof labels and server-written reasons.

#### Scenario: Acceptance-only sample
- **WHEN** a person opens a sample proved only by a hidden package
- **THEN** its detail shows the proof without the private test's name or source

### Requirement: Language
The compiler SHALL use Chinese status labels, reasons and section headings for zh and tags starting with zh-, ignoring case. Other languages use English for these labels. Authored text stays in its original language.

#### Scenario: Regional Chinese
- **WHEN** the Board language is zh-Hant
- **THEN** the generated section titles are Chinese

### Requirement: Tree order
The tree SHALL run left to right from trunk through branches and feature rows to sample leaves. Branches follow Board order. Features follow place order. Unknown or absent branches group under Unsorted, last, only while occupied.

#### Scenario: Legacy Board
- **WHEN** features have only old grid slots and no branches
- **THEN** Unsorted lists them in row order, then column order, with identity breaking ties

### Requirement: Feature places
The server SHALL append new features and agent reassignments after the highest occupied place in the destination branch. Updates within a branch retain the place. The scene offers vacant places and the next unallocated place as move targets.

#### Scenario: Middle gap
- **WHEN** an agent adds a feature where a middle row is vacant
- **THEN** the new feature goes after the last live feature and the gap remains

### Requirement: Sample places
The server SHALL keep the first valid claim to each stored sample place, appending missing or duplicate claims in list order after the highest retained place. Editing or binding an existing sample preserves its place. New samples append after live ones.

#### Scenario: Remove a sample
- **WHEN** a sample between two others is deleted
- **THEN** neither neighbour moves

### Requirement: Wrapped rows
A feature SHALL stay on its first row with two leaves per column and 48 places per row. Leaves follow place order, wrapping onto connected rows. The tree reserves space through the highest occupied place, including gaps.

#### Scenario: Late sample
- **WHEN** a feature reaches its 49th consecutive sample
- **THEN** the new leaf starts a second row and the row below moves down

### Requirement: Retained space
Tree places SHALL retain their allocated rows through deletion, swaps and moves, growing to fit the new occupant. Removing an empty branch releases its space. Unsorted releases its space when empty. The trunk and branches stay centred across their rows.

#### Scenario: Remove a wrapped feature
- **WHEN** a feature occupying two rows is deleted from a named branch
- **THEN** the next feature stays in place and both rows remain allocated

### Requirement: Stable positions
Selection, level, lens, status changes and Task markers SHALL NOT change the positions of tree features or samples for a fixed layout.

#### Scenario: Pending approval
- **WHEN** a Task approval appears for a passing feature
- **THEN** its marker leaves the feature and every leaf in place

### Requirement: Tree connectors
Connectors SHALL carry their child’s status and emphasis. Their weight increases at 8, 20 and 40 live descendant samples.

#### Scenario: Empty places
- **WHEN** a branch has many vacant rows but seven samples
- **THEN** the trunk connection has the lightest weight

### Requirement: Map names
The map SHALL prefer a nonblank feature short name over the title. It collapses whitespace and shortens long names with an ellipsis. Feature and branch limits are 6 and 8 characters for names containing CJK script, otherwise 20 and 24.

#### Scenario: Long title
- **WHEN** a feature has a long Latin title and no short name
- **THEN** its map name fits 20 characters including the ellipsis and detail keeps the full title

### Requirement: Feature signal
Each map feature SHALL carry at most one signal. New failures since Mark seen come first, then current activity, then changes since seen with the available commit count.

#### Scenario: Failure during work
- **WHEN** a sample has gone from passing to failed on an active feature
- **THEN** the feature signals the new failure

### Requirement: Attention priority
A feature SHALL prioritize failure, activity, changed paths or sample status, then pending decisions or Ready work. Samples prioritize failure over a changed status. Otherwise normal passing features and samples become quiet only beside failed, active or changed features.

#### Scenario: Only a decision
- **WHEN** one feature needs a decision and there is no other activity, change or failure
- **THEN** other passing features stay normal

### Requirement: Branch and trunk
Branch status SHALL reflect the worst non-deferred feature. Without deferred features, the trunk takes the worst feature status. Both take the highest feature emphasis in their group. Empty groups are untested with normal emphasis.

#### Scenario: Mixed branch
- **WHEN** an active passing feature shares a branch with a failed feature
- **THEN** the branch carries the failure and urgent emphasis

### Requirement: Branch detail
A branch SHALL give its full name, available summary and the same status line as its node. It lists features in place order with status and a link, using the signal before the primary reason for the short line.

#### Scenario: No activity
- **WHEN** an untested feature has a reason but no signal
- **THEN** the branch entry gives the reason

### Requirement: Branch counts
The live branch line SHALL give the total feature count, nonzero failed, stale and untested counts in that order, then the number of samples that passed, proven or not, and the number of proven samples if there are any. Older standalone views without command information keep legacy pass labels and sample totals.

#### Scenario: Mixed feature
- **WHEN** one feature has a verified sample and an untested sample
- **THEN** that feature contributes to Untested, and the line counts one passed and one verified sample

### Requirement: Overview
The overview SHALL supply HEAD, the latest run if any, running state, coverage gap and feature counts for failures, stale results, untested features, passes by verification, changes and activity. It offers Draft, Mark seen and Run tests with availability.

#### Scenario: No command
- **WHEN** the Board has no test command
- **THEN** both overview and feature detail disable Run tests with a reason

### Requirement: Attention list
The overview SHALL list failures first, then unseen acceptance overrides, pending decisions, active features and features changed since seen. Ready Tasks form a separate group.

#### Scenario: Failure without samples
- **WHEN** a feature fails because it alone owns a failing test path
- **THEN** the failure links to the feature and explains why

### Requirement: Coverage gap
The Board SHALL count tracked files outside every feature mapping, excluding Board metadata, recognized lockfiles and explicit coverage exclusions. Agent reads include up to 20 examples in Git index order.

#### Scenario: Focused read
- **WHEN** an agent requests only one feature
- **THEN** the gap still accounts for mappings across the project

### Requirement: Mark seen
Mark seen SHALL require a project commit and record the current sample statuses. Later reads compare the same feature and sample identities against that snapshot. A missing baseline produces no status change.

#### Scenario: Same commit
- **WHEN** another run changes a sample’s result without a commit
- **THEN** feature detail includes its previous and current statuses

### Requirement: Changes since seen
The Board SHALL identify commits and files since the marked commit, including unmatched files and their commits. Merge changes are relative to the first parent. Feature detail lists up to five matching commits and the number remaining.

#### Scenario: Busy feature
- **WHEN** seven commits touched the feature
- **THEN** detail includes five commits and counts two more

### Requirement: Feature detail
Feature detail SHALL give the title, branch link, summary, status explanation, sample counts, primary reason when applicable, active sessions and actions to ask about the feature or run tests. Expected behaviours include only intent. Behaviours and samples initially show up to eight each. Paths start collapsed.

#### Scenario: Large feature
- **WHEN** a feature has ten samples
- **THEN** all ten count and the last two start collapsed

### Requirement: Sample summaries
For each sample, feature detail SHALL give its text, available inputs and outputs, layer, status, all reasons and a one-line failure or first reason when applicable.

#### Scenario: Long failure
- **WHEN** a test reports a multiline failure
- **THEN** the summary collapses whitespace and fits 80 UTF-16 code units including any ellipsis

### Requirement: Sample detail
Individual sample detail SHALL include available failure text and kind, proof or comparison provenance, actions to ask about the sample and return to its feature, and up to five latest matching public runs with commit, time, result and available duration. Unknown selections return 404.

#### Scenario: Interleaved runs
- **WHEN** the latest run omits the bound test
- **THEN** its history starts with the most recent run that contains the test

### Requirement: Test source
For an available bound file, sample detail SHALL show the located test block at HEAD with its file, line range and commit. Missing, unsafe or unlocatable source is identified as unavailable.

#### Scenario: Uncommitted changes
- **WHEN** a local edit changes a test body but the declaration remains available
- **THEN** the returned source is the committed block

### Requirement: Verify availability
Sample detail SHALL report whether Verify can start with the default base and explain a refusal. Starting Verify rechecks availability.

#### Scenario: Another run starts
- **WHEN** a manual run acquires the repository slot after detail was read
- **THEN** the previously available Verify request is refused

### Requirement: Board notifications
The server SHALL notify connected clients of successful Board edits, publication or resolution, Merge evidence, Mark seen, manual run completion and Verify start and finish.

#### Scenario: Rearrange
- **WHEN** a person saves new Graph positions
- **THEN** clients receive a Board refresh notification

### Requirement: Sample labels
The scene SHALL distinguish facts, unverified hypotheses and human verdicts with labels. Intent and inference carry no layer label. For a feature that passed without verification, the live scene explains that it lacks independent proof.

#### Scenario: Passing hypothesis
- **WHEN** a hypothesis passes its public test without acceptance evidence
- **THEN** it retains its hypothesis label and the result is a pass without verification

### Requirement: Repository without commits
The Board of a repository without commits SHALL load as a project that has no Board yet, not as an error.

#### Scenario: New repository
- **WHEN** the person opens the Board of a project whose branch has no commit
- **THEN** the server answers that there is no Board yet

### Requirement: Passes without proof in the overview
The overview and a branch line SHALL count samples that passed without independent proof as passed, not as unverified. That the proof is missing stays in the feature's and the sample's own detail, and proven samples are counted on their own.

#### Scenario: No hidden acceptance
- **WHEN** sixteen samples of a branch pass and none has independent proof
- **THEN** the line says that sixteen passed

### Requirement: Deferred features in the overview
Features that were put off SHALL be counted as deferred in the overview and not as untested, so that its counts add up to the features on the map.

#### Scenario: One of nine put off
- **WHEN** eight features are merged and one is deferred
- **THEN** the overview names eight and one, and nothing is called untested

### Requirement: Counts beside a state
The line of a feature SHALL give its state and the numbers behind it: tests passed, failed and skipped, and behaviours without a test. A branch and the overview give their skipped tests too.

#### Scenario: Agreed behaviour without a test
- **WHEN** 98 tests of a feature pass and one agreed behaviour has no test
- **THEN** the line says not tested, one without a test and 98 passed
