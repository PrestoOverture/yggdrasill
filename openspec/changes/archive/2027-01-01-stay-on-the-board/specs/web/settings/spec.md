# Spec Delta

## MODIFIED Requirements

### Requirement: Agents whose check failed
In Settings → Agents, Claude Code and Codex SHALL stay selectable as coordinator when their check failed, shown as "Unverified" with the reason. Every other installed agent whose check failed or returned nothing, and which therefore can't be the coordinator, SHALL be listed under "Couldn't be checked (N)" with the reason and Recheck. That section starts collapsed unless the project or the defaults use one of them.

#### Scenario: Failed check of Claude Code
- **WHEN** the check of Claude Code ends with an error
- **THEN** it can be chosen as coordinator, with an "Unverified" badge and the reason

#### Scenario: Failed check of another agent
- **WHEN** the check request of another installed agent fails
- **THEN** the agent is listed with the reason, and Recheck starts a new check

#### Scenario: Agents the person doesn't use
- **WHEN** five installed agents can't be checked and the person uses only Claude Code
- **THEN** the section is one collapsed line with the number
