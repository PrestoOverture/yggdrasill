## ADDED Requirements

### Requirement: End of the stopped notice
The notice that the coordinator was stopped SHALL go away once a later message of the person has been answered.

#### Scenario: Next question
- **WHEN** the person stopped the coordinator, asked something else and got the reply
- **THEN** no "Stopped." stands above the composer

### Requirement: Lines of a collapsed command
A collapsed command SHALL say how many of its lines are hidden, counted as they are shown, also when its first line wraps.

#### Scenario: Long first line
- **WHEN** the first line of a three-line command takes two rows in a narrow window
- **THEN** the number says what expanding adds
