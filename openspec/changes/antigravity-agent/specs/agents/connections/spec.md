# Spec Delta

## MODIFIED Requirements

### Requirement: Availability
Startup SHALL check for executables on PATH, and for Antigravity also in the folder its installer uses, without running or installing them for detection. A command on PATH or in `agents.json` wins. The registry listing SHALL give a reason for missing commands and omit launch environment values. The built-in Claude and Codex launches SHALL request pinned adapter versions through npx.

#### Scenario: Only npx was found
- **WHEN** the launcher is available but its adapter package is absent
- **THEN** the listing reports launcher availability and warns that launch may fetch the package

#### Scenario: Antigravity installed but not on PATH
- **WHEN** `agy` is only in its installer's folder
- **THEN** Antigravity is listed as available and starts from there
