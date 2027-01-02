## ADDED Requirements

### Requirement: Open project of the same name
When projects share a name, the header SHALL show the parent folder of the open one too.

#### Scenario: Sidebar closed
- **WHEN** `ledger` in `r/` is open beside another `ledger` and the sidebar is collapsed
- **THEN** the header still tells which one it is
