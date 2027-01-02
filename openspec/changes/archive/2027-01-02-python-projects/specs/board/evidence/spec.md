## ADDED Requirements

### Requirement: What a Python project lacks
When the tests of a Python project can't run because its packages aren't installed, the recorded reason SHALL say in one sentence what is missing: uv on this computer or a lockfile that the server can install.

#### Scenario: No lockfile
- **WHEN** a Python project with dependencies has no `uv.lock` and its tests fail to import one
- **THEN** the reason says so
