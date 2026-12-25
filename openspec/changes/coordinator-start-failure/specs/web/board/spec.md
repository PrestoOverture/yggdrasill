# Spec Delta

## ADDED Requirements

### Requirement: Coordinator trouble on the Board
At L0 the Board rail SHALL show the conversation's notice while the coordinator is in an error or a message waits for a coordinator that isn't running, with the same actions. While the coordinator starts, the rail says so. A request button whose message still waits says that it is waiting for the coordinator, not only that it was sent.

#### Scenario: Request to a coordinator that can't start
- **WHEN** the person clicks "Ask coordinator to configure" and the coordinator fails to start
- **THEN** the Board shows that it isn't running and why, and the button says that the request is waiting
