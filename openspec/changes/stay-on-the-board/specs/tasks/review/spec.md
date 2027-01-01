# Spec Delta

## ADDED Requirements

### Requirement: Note before Merge
With an approval the coordinator SHALL be able to give the person a note of at most 300 characters on what to do or know before merging, such as a backup. The server redacts secrets in it and shows it with that candidate. A rebuild that keeps the approval keeps the note. It doesn't block Merge. The guidance reserves it for consequences the person can't see in the diff summary.

#### Scenario: Database upgrade
- **WHEN** the coordinator approves a candidate that upgrades the person's database at the next start
- **THEN** the Ready Task carries the note to back up the file first
