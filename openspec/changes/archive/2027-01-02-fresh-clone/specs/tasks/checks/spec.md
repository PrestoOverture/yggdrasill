## ADDED Requirements

### Requirement: Installed package manager
Dependency setup and the test command SHALL use the package manager that is installed, also if the project names another version of it. It doesn't download the named one, and the frozen lockfile still decides what is installed.

#### Scenario: Older pnpm
- **WHEN** a project names pnpm 10.33.2 and the computer has 9.0.0
- **THEN** the packages are installed from the lockfile with 9.0.0 and the tests run
