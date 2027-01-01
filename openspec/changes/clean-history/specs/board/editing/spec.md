# Spec Delta

## ADDED Requirements

### Requirement: Board file deleted from the branch
When the branch no longer has the Board file, the Board SHALL count as local: its edits stay, nothing is diverged, and Merges work. The file returns only when the person commits it again.

#### Scenario: Removed by hand
- **WHEN** the person deletes the tracked Board file in a commit of their own
- **THEN** the Board shows the local edits and the next Merge works and doesn't bring the file back

## MODIFIED Requirements

### Requirement: Publication state
The Board SHALL report whether the branch has a Board file. If it does, it reports agreement for identical snapshots, counts local revisions still awaiting publication and reports divergence, with the available revisions, for independent, conflicting branch edits.

#### Scenario: Equal revision numbers
- **WHEN** a hand commit gives the tracked Board different content at the same revision as the local Board
- **THEN** the scene still reports divergence

#### Scenario: Never shared
- **WHEN** a project's branch never had a Board file
- **THEN** the scene reports a local Board and no divergence

### Requirement: Explicit publication
A person SHALL be able to publish pending edits in one Board-only commit under their own Git identity for the repository. The server SHALL refuse an unsafe checkout update and identify overlapping local changes. Unrelated staged changes stay staged.

#### Scenario: Unpublished work overlaps
- **WHEN** the person has uncommitted edits to the tracked Board
- **THEN** publication reports the blocking path and leaves the local Board pending

#### Scenario: Author of the publication
- **WHEN** the repository has a Git user name and email and the person shares the Board
- **THEN** the commit names that person as author and committer

## REMOVED Requirements

### Requirement: Publication through Merge
**Reason**: It put a tool file into each of the person's merges. Earlier versions did so without asking.
**Migration**: The person publishes with "Commit to branch". A file that a branch already has stays as it is until then.
