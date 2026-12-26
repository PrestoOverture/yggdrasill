## MODIFIED Requirements

### Requirement: Quota failures
When a prompt failure indicates a quota, rate or credit limit, the server SHALL identify it as such, report the chosen model or agent default and suggest choosing another model in the profile. It includes when the limit resets if the adapter reports a plausible time.

#### Scenario: Credits depleted
- **WHEN** the adapter reports exhausted usage credits
- **THEN** the error includes model guidance

#### Scenario: Ordinary failure
- **WHEN** the adapter reports an unrelated prompt error
- **THEN** the error omits quota guidance

#### Scenario: Known reset
- **WHEN** the adapter reports a usage limit that resets in two hours
- **THEN** the error includes that time
