# Spec Delta

## ADDED Requirements

### Requirement: Merge that waits for a rebuild
While a clicked Merge waits for its rebuild, the Task row, the Task panel and the Board rail SHALL say that it merges by itself once the checks pass, and offer to take the click back. When it falls back to Ready, they give the reason.

#### Scenario: Main moved
- **WHEN** the person clicks Merge and the target has moved
- **THEN** the row says "Merges when checks pass" with a way to take it back, and asks for no second click

#### Scenario: Fallback
- **WHEN** the rebuilt checks skip cases
- **THEN** the row shows Merge again and why it didn't merge by itself
