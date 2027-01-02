## ADDED Requirements

### Requirement: Package stores of a worker
Package managers that a worker starts SHALL keep their stores and caches in its scratch folder, never in the checkout, and accept the installed version as checks do.

#### Scenario: Install in the checkout
- **WHEN** a worker installs the packages of a project with pnpm
- **THEN** the Task's count of changed files doesn't grow by the store's files
