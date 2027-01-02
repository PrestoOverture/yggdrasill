## ADDED Requirements

### Requirement: Limits of a default
When the coordinator chooses a default without asking, it SHALL name a common input that the default gets wrong, if there is one.

#### Scenario: Two labels of a domain
- **WHEN** it decides that the last two labels are the domain
- **THEN** its message says what happens to `a.b.example.co.uk`
