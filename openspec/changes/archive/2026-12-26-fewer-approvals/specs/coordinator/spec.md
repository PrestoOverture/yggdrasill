# Spec Delta

## ADDED Requirements

### Requirement: Looking at the project
The coordinator SHALL have a tool that runs a shell command for reading the project, its Git history and Task candidates without an approval. The command runs in a sandbox where only a temporary folder is writable, the network is denied, and server data, credentials, agent sign-ins and the Keychain are unreadable. Time and output are limited, and a cut is stated.

#### Scenario: Comparing a candidate
- **WHEN** the coordinator runs several Git commands with variables and pipes to review a candidate
- **THEN** it gets the output and the person sees no card

#### Scenario: Attempted write
- **WHEN** such a command tries to change a project file or reach a server on this Mac
- **THEN** that part fails and nothing changes

### Requirement: Reading without cards
The coordinator's briefing and review requests SHALL tell it to read through that tool, and that commands in its own shell ask the person each time.

#### Scenario: Review
- **WHEN** a candidate is ready for review
- **THEN** the request names the tool for looking further than the supplied diff
