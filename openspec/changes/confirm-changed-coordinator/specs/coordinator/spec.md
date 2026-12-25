# Spec Delta

## ADDED Requirements

### Requirement: Saves that don't confirm
A project settings save that leaves the coordinator choice as it is, such as a change to the worker list, SHALL keep the provider configuration confirmed earlier and the coordinator's session.

#### Scenario: Worker list after an edited profile
- **WHEN** the coordinator's profile changed and the person saves only the worker list
- **THEN** the save succeeds and the next message to the coordinator is still refused until the person confirms

### Requirement: Recognisable refusal
A message or start refused because the coordinator's configuration changed SHALL carry its own code. When an automatic start meets the change, the conversation reports that reason separately from other errors.

#### Scenario: Wake after an edited profile
- **WHEN** a Task needs the coordinator after its profile changed
- **THEN** nothing is sent and the conversation reports that the configuration needs confirmation

### Requirement: Changed configuration while messages wait
While messages wait for a coordinator that isn't running, the conversation SHALL report a changed configuration without a refused start first. An earlier error keeps its reason next to that report. Undoing the edit clears the report, and a coordinator that stopped only because of the change then counts as not running instead of failed.

#### Scenario: Profile edited while a message waits
- **WHEN** a message waits for a coordinator that isn't running and the person edits its profile
- **THEN** the conversation reports that the configuration needs confirmation, also after a reload or a server restart, until the person confirms or undoes the edit
