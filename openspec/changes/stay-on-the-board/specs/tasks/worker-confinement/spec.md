# Spec Delta

## ADDED Requirements

### Requirement: Processes left behind
When a worker's session, a confined check or the coordinator's session ends, the server SHALL stop the processes still running in its sandbox, also those that left its process group. After a restart it does the same for sessions that ended with the server. It stops only processes it can attribute to that sandbox and logs what it stopped.

#### Scenario: Test server survives its test
- **WHEN** a worker's test starts a web server that keeps running and the Task is merged
- **THEN** the web server is stopped and its port is free

#### Scenario: The person runs the same program
- **WHEN** the person runs the project's server from their own terminal at that time
- **THEN** it keeps running
