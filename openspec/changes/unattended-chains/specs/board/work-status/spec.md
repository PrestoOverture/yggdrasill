## ADDED Requirements

### Requirement: Line of Ready Tasks
A Ready entry that builds on unmerged work SHALL name the Task below and keep its own diff, checks and review. Merge is off with "Merge #n first" until that one has merged. When the whole line up to this entry can be merged in one click, the entry offers that and lists each Task with its commit and its note before Merge.

#### Scenario: Three in line
- **WHEN** #2, #3 and #4 are cleanly Ready in a line
- **THEN** #2 can be merged, #3 and #4 name the one below, and #4 offers to merge #2 to #4

### Requirement: No credit before the Merge
A Task that builds on unmerged work SHALL NOT make a feature count as merged or verified, nor change the evidence of the branch, before it has merged itself.

#### Scenario: Whole line Ready
- **WHEN** four Tasks are Ready in a line
- **THEN** the merged and verified counts are the same as before they started
