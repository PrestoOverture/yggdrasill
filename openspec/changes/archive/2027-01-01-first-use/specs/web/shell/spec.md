# Spec Delta

## ADDED Requirements

### Requirement: Offer to create the repository
When the server refuses a folder because it has no Git repository or no commit, the app SHALL say so and offer to create what is missing, after the folder window and in the path dialog alike. It says that files in the folder aren't changed or committed. Declining adds nothing.

#### Scenario: Empty folder
- **WHEN** the person adds an empty folder and accepts the offer
- **THEN** the project is added and its conversation opens, without a terminal

#### Scenario: Declined
- **WHEN** the person declines the offer
- **THEN** no project is added and the folder is unchanged

## MODIFIED Requirements

### Requirement: Interface language selection
The web interface SHALL use the language chosen in Settings in this browser, or else the browser's own language: Chinese for any Chinese variant, English otherwise. A `?lang=` query parameter SHALL win over both for that page. Board content keeps the Board's own language.

#### Scenario: Chinese browser
- **WHEN** a person whose browser prefers Chinese opens the app for the first time
- **THEN** the interface is in Chinese while Board content keeps its own language

#### Scenario: Opening the app in Chinese
- **WHEN** the person opens the app with `?lang=zh`
- **THEN** shell labels, status badges, and banners render in Chinese while Board content retains the Board's own language

#### Scenario: Chosen language
- **WHEN** the person chooses English in Settings in a Chinese browser and reloads
- **THEN** the interface is in English

## REMOVED Requirements

### Requirement: Sidebar Files section
**Reason**: The section only ever showed a notice that it wasn't finished. Both trial users took it as a sign that the product isn't ready.
**Migration**: None. Changed files stay in each Task's diff.
