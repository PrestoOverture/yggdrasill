# Spec Delta

## ADDED Requirements

### Requirement: Choosing the interface language
Settings SHALL offer the interface language for this browser as English or 中文, each in its own language, and apply the choice at once without losing a half-written message or unsaved settings. The control is visible without opening a project.

#### Scenario: Switch to Chinese
- **WHEN** the person chooses 中文 in Settings
- **THEN** the interface is in Chinese at once and after a reload

## MODIFIED Requirements

### Requirement: Inspecting a session timeline in History
Selecting a managed or legacy session in Settings → History SHALL show its status badge, recorded event timeline, and any quota error hints in the detail pane. It SHALL open at the newest event, with the system briefing collapsed. A status event that has a text, such as the reason of an error, SHALL show it.

#### Scenario: Inspecting a session in History
- **WHEN** the person opens Settings → History and selects a managed or legacy session from the list
- **THEN** its recorded timeline events appear in the detail pane alongside its status badge and any quota error hints

#### Scenario: Failed session
- **WHEN** the person opens a session that ended in an error
- **THEN** the error is visible without scrolling and the system briefing is one collapsed line
