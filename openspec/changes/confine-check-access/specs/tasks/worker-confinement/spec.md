# Spec Delta

## MODIFIED Requirements

### Requirement: Network and Docker
Workers SHALL retain general outbound network access in either mode. The worker policy MUST deny reading, inspecting or connecting to container engine Unix sockets known at launch, including resolved aliases: the system Docker socket and the default sockets of Docker Desktop, Colima, OrbStack, Rancher Desktop and Podman in the homes and the temporary directory. Default locations are denied even if the engine starts later.

#### Scenario: Socket alias
- **WHEN** a configured Docker Unix socket is a symlink at launch
- **THEN** the worker cannot connect to its target

#### Scenario: Another engine
- **WHEN** the person runs containers with Colima or OrbStack
- **THEN** the worker cannot connect to that engine's socket

## ADDED Requirements

### Requirement: Configured container endpoints
The worker policy MUST also deny Unix and TCP endpoints named by the server or launch DOCKER_HOST or saved in the Docker CLI's contexts at launch. A TCP endpoint is denied by port. Remote endpoints on ports 80 and 443 are excepted. Unreadable context data does not block the launch.

#### Scenario: Saved context
- **WHEN** a Docker CLI context names a socket outside the default locations
- **THEN** the worker cannot connect to it

#### Scenario: Local TCP daemon
- **WHEN** DOCKER_HOST names a TCP port on this host
- **THEN** the worker cannot connect to that port and other ports still work
