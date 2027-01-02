## ADDED Requirements

### Requirement: Python environment of a worker
A worker SHALL be able to install a project's locked Python packages in its checkout, with the cache in its scratch folder. The environment folder is never counted as a change or part of a candidate.

#### Scenario: Not ignored
- **WHEN** a worker runs `uv sync` in a project whose `.gitignore` doesn't name `.venv`
- **THEN** the count of changed files and the candidate don't contain it
