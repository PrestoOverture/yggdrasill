## ADDED Requirements

### Requirement: What changed
When the coordinator's configuration has to be confirmed again, the refusal and the conversation SHALL list what changed since it was last confirmed: the agent, the command, or a variable with its kind and name, and whether it is new, gone or different. They SHALL NOT contain a value or a hash of one. A project confirmed before the parts were kept reports the change without a list.

#### Scenario: Another address
- **WHEN** only the inherited service address of the coordinator changed
- **THEN** the refusal lists one change, a service address with its variable's name

#### Scenario: One change undone
- **WHEN** two variables changed and the person restores one of them
- **THEN** the conversation lists the other

### Requirement: End of a quota error
A coordinator's quota error with a known reset time SHALL last until that time, also across a restart. Then the coordinator counts as not running, and queued Task work can start it as after a restart. Without a known time it lasts until the coordinator starts, another choice is made or the server restarts.

#### Scenario: Limit resets
- **WHEN** the reset time of a quota error passes while a Task update is queued
- **THEN** the error ends and the coordinator starts once with that update

#### Scenario: Still limited
- **WHEN** the server restarts before the known reset time
- **THEN** the conversation still reports the quota error

## MODIFIED Requirements

### Requirement: Changed configuration while messages wait
While a coordinator is closed or interrupted, or messages wait for one that isn't running, the conversation SHALL report a changed configuration without a refused start first. An earlier error keeps its reason: next to that report while messages wait, alone when nothing does. Undoing the edit clears the report, and a coordinator that stopped only because of the change then counts as not running instead of failed.

#### Scenario: Profile edited while a message waits
- **WHEN** a message waits for a coordinator that isn't running and the person edits its profile
- **THEN** the conversation reports that the configuration needs confirmation, also after a reload or a server restart, until the person confirms or undoes the edit

#### Scenario: Profile edited with nothing waiting
- **WHEN** the person edits the profile of a closed coordinator and no message waits
- **THEN** the conversation reports that the configuration needs confirmation, and nothing says that the next message starts the coordinator
