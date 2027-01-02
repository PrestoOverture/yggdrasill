## ADDED Requirements

### Requirement: End of the stopped notice
The notice that the coordinator was stopped SHALL go away once a later message of the person has been answered.

#### Scenario: Next question
- **WHEN** the person stopped the coordinator, asked something else and got the reply
- **THEN** no "Stopped." stands above the composer

### Requirement: Lines of a collapsed command
A collapsed command SHALL offer to show all of it without claiming a line count, and to show less once expanded.

#### Scenario: Long first line
- **WHEN** a long command starts collapsed, including when its first line wraps
- **THEN** it offers to show all of it and shows no hidden-line count
