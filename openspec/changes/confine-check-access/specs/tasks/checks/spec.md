# Spec Delta

## MODIFIED Requirements

### Requirement: Phase networks
Confined setup SHALL permit outbound network access. The test phase and package manager version lookup SHALL deny off-host outbound connections while allowing local Unix sockets and addresses of this host, except container engine endpoints. Version lookup also denies writes.

#### Scenario: Registry access
- **WHEN** a test tries an off-host connection that worked during installation
- **THEN** the sandbox denies it

#### Scenario: Local service
- **WHEN** a test connects to a loopback server that is not a container engine
- **THEN** the connection succeeds

## ADDED Requirements

### Requirement: Private data in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the contents and metadata of server data, acceptance storage and coordinator scratch, including resolved aliases at launch.

#### Scenario: Hidden acceptance test
- **WHEN** candidate code tries to read a file of a stored acceptance package during a check
- **THEN** the read is denied

### Requirement: Credentials in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the contents of the same home credential paths that are denied to Task workers. An unreadable package manager configuration in the home directory MUST NOT by itself fail an install from a public registry.

#### Scenario: Package manager hook
- **WHEN** a repository's package manager hook tries to read an SSH key during setup
- **THEN** the read is denied

#### Scenario: Personal registry settings
- **WHEN** the home directory has a .npmrc and the candidate needs only public packages
- **THEN** setup installs them

### Requirement: Container engines in checks
Confined setup, tests, version lookup and lockfile regeneration SHALL be denied the same container engine endpoints as Task workers.

#### Scenario: Docker during a test
- **WHEN** a candidate's test tries to list containers while Docker is running
- **THEN** it cannot connect
