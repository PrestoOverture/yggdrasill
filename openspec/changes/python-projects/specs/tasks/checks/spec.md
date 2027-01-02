## ADDED Requirements

### Requirement: Python packages from a lockfile
For a check directory with a committed `uv.lock` and no lockfile of a JavaScript package manager, the server SHALL install the locked packages before the tests: first with network the wheels alone and the project's build requirements, then without network the project itself. Project code and source distributions never run while the network is open. A host check installs the same way in its own scratch, without a sandbox: there only uv's offline mode holds.

#### Scenario: Library with dependencies
- **WHEN** a candidate of a project with `uv.lock` is checked and its tests import the project and a dependency
- **THEN** both are there and the tests run without network

#### Scenario: uv too old or no matching Python
- **WHEN** uv is older than 0.8.15, or no installed Python matches what the project asks for
- **THEN** the setup fails and says so, and no Python is downloaded

#### Scenario: Only a source distribution
- **WHEN** a locked package has no wheel for this computer
- **THEN** the setup fails and names that package

### Requirement: Environment of Python tests
The test command SHALL run with the environment made for this check first in its path, and uv SHALL neither sync it nor use the network. The person's own environments are never used.

#### Scenario: Plain pytest
- **WHEN** the command is `pytest` and another pytest is installed on the computer
- **THEN** the one from the lockfile runs

### Requirement: Reusing Python packages
A store of packages SHALL be reused only if it was filled before any project code ran, for the same lockfile, platform, Python and uv version.

#### Scenario: Next candidate
- **WHEN** a second candidate changes only code
- **THEN** its packages are installed without a download
