# Spec Delta

## MODIFIED Requirements

### Requirement: Coordinator status pill
The top header SHALL show a clickable coordinator status pill displaying the effective coordinator and model (or a "No coordinator" badge when unset) that opens Settings → Agents. When the coordinator session is closed or interrupted, the pill SHALL show a localized "not running" indicator with a tooltip explaining that the next message starts it. In an error it shows a localized error label, not only a colour, with the reason in the tooltip.

#### Scenario: Clicking the coordinator pill
- **WHEN** the person clicks the coordinator pill in the header
- **THEN** the Settings dialog opens on the Agents tab for the current project

#### Scenario: Coordinator is inactive after restart
- **WHEN** the coordinator session is closed or interrupted
- **THEN** the header pill displays a localized "not running" status indicator and tooltip explaining that the next message starts it

#### Scenario: Coordinator failed to start
- **WHEN** the coordinator is in an error
- **THEN** the pill says so in words
