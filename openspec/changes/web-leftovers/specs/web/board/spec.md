## ADDED Requirements

### Requirement: The moment after a Merge
From a completed Merge until the Board of the new commit is loaded, the Board SHALL mark what it shows as being updated.

#### Scenario: Merge on the Board
- **WHEN** a Merge has completed and the new Board takes a second to load
- **THEN** the header says that the Board is being updated, and then shows the new numbers
