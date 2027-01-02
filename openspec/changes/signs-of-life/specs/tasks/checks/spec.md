## ADDED Requirements

### Requirement: Why a test was skipped
Where a report says why a test was skipped, the Task's list of skipped tests and the tests behind a Board sample SHALL show the first line of it, at most 200 characters, with known secrets redacted wherever the report's other text is. Tests that passed or are gone carry no reason.

#### Scenario: Missing dependency
- **WHEN** a report skips a test because a library can't be imported
- **THEN** the skipped test says so in one line, before and after the Merge
