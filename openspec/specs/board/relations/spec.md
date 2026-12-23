# board/relations Specification

## Purpose

Explains how agents record dependencies between features and how the Graph identifies what to check next.

## Requirements

### Requirement: Directed dependencies
Agents SHALL be able to add, replace or remove a dependency between two distinct existing features in one edit or a batch. Each direction is independent. Invalid endpoints are rejected. Removing a missing dependency between valid features returns 404.

#### Scenario: Mutual dependency
- **WHEN** an agent replaces one direction
- **THEN** the other direction remains intact

### Requirement: Evidence limits
Each write SHALL require a single line of 1–120 characters after trimming and one to three verbatim single-line quotes, each at most 200 characters with at least eight non-whitespace characters.

#### Scenario: Short quote
- **WHEN** a quote contains seven letters surrounded by spaces
- **THEN** the server rejects the edit and identifies the path

### Requirement: Evidence files
Quotes SHALL occur in readable tracked regular working-tree files of at most 1 MiB inside the repository. Evidence through symlinks is rejected.

#### Scenario: Untracked file
- **WHEN** the quote exists only in an untracked file
- **THEN** the dependency is rejected without advancing the revision

### Requirement: Relation freshness
The Board SHALL check each quote against the working tree on a fresh read. A relation is verified only with evidence and every quote found. Missing or unreadable evidence leaves it visible for recheck.

#### Scenario: Restored quote
- **WHEN** an uncommitted edit removes and then restores the only quote
- **THEN** the next fresh read verifies the dependency again without a Board edit

### Requirement: Focused relation reads
Agent reads filtered by feature SHALL return incoming and outgoing relations touching any selected feature. Full detail gives every quote and whether it was found. Summary includes quotes only for unverified relations.

#### Scenario: One missing quote
- **WHEN** an agent requests a summary for the feature depended upon
- **THEN** the incoming dependency includes the evidence needing review

### Requirement: Relation lifetime
Removing a feature SHALL remove its incident relations in the same revision. Moving, renaming or remapping it preserves them. Reads ignore missing endpoints, self-links and later copies of the same ordered pair. The next edit drops ignored links.

#### Scenario: Duplicate pair
- **WHEN** a hand edit adds another explanation for the same ordered pair
- **THEN** the first explanation survives

### Requirement: Graph membership
The Graph SHALL include every feature with its branch name, even if isolated. Each recorded dependency yields an arrow from the feature relied upon to the feature to check. Task dependencies and file changes alone create no arrows.

#### Scenario: No dependencies
- **WHEN** a Board has features but no relations
- **THEN** all features remain and the Graph explains that no relations exist

### Requirement: First arrangement
Without saved positions the Graph SHALL follow tree order across five columns until relations exist. The first edit leaving relations saves a deterministic arrangement of the resulting features, favouring nearby dependencies and branch peers.

#### Scenario: Batch draft
- **WHEN** features and dependencies are created together
- **THEN** the saved layout accounts for the whole batch

### Requirement: Stable Graph cells
Saved features SHALL keep their cells through additions, removals of neighbours, branch moves, renames, status changes and relation changes. New features take free cells. On duplicate claims the first feature in Board order keeps the cell and the others are placed again.

#### Scenario: Last edge removed
- **WHEN** the last dependency disappears
- **THEN** the saved layout remains

### Requirement: Rearrangement
Only a person SHALL be offered an explicit rearrangement of all Graph positions at the current revision. Without relations the action is disabled with a reason.

#### Scenario: Stale request
- **WHEN** a person requests rearrangement after the Board changes
- **THEN** the server returns a conflict with the current view

### Requirement: Overflow
A fresh arrangement over 1,000 features SHALL use tree order. Extra features stay visible in additional rows without a guarantee of stable positions beyond the first 200 rows.

#### Scenario: Large Board
- **WHEN** a fresh layout has 1,001 features
- **THEN** the last feature appears beyond the stored grid

### Requirement: Overview edges
The overview SHALL select at most 24 arrows, at most the number of features overall and at most four incident on each feature. It prioritizes connecting features without an edge and favours cross-branch links. Status and evidence freshness do not affect selection.

#### Scenario: Crowded hub
- **WHEN** a feature has six dependents
- **THEN** at most four incident arrows appear in the overview but the full Graph retains all six

### Requirement: Arrow routes
The Graph SHALL supply deterministic horizontal and vertical routes for all relations, avoiding node interiors and shared overlapping segments. Selection leaves routes unchanged.

#### Scenario: Mutual pair
- **WHEN** two features depend on each other
- **THEN** their arrows take distinct routes

### Requirement: Check next
When a feature fails or has mapped changes since seen, the Graph SHALL flag its outgoing arrows and immediate dependents, including unverified links. This signal leaves the dependents’ evidence status unchanged.

#### Scenario: Two hops
- **WHEN** a failed feature has a passing dependent which itself has a dependent and neither has changed
- **THEN** only the direct dependent is flagged on account of the failure

### Requirement: Relation detail
Feature detail SHALL separate dependents from dependencies, each in tree order with up to eight initially visible. Each entry links to the neighbour with its name, status, explanation, evidence and any need for recheck.

#### Scenario: Many dependencies
- **WHEN** a feature relies on nine others
- **THEN** the list counts nine and initially shows eight
