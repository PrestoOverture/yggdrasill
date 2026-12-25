# Spec Delta

## ADDED Requirements

### Requirement: Turning on notifications
Settings SHALL offer notifications for this browser, off by default. Turning them on asks for the browser's permission. If it is refused or unavailable, the setting stays off and says what to change. No other place asks for the permission.

#### Scenario: Permission refused
- **WHEN** the person turns notifications on and the browser refuses
- **THEN** the setting is off and explains how to allow them
