# Spec Delta

## ADDED Requirements

### Requirement: What waits per project
The project list SHALL give each project the number of open approvals, open questions and Ready Tasks that wait for the person, by kind, and send changes live to every signed-in page, whichever project it shows. It carries no commands or message text.

#### Scenario: Another project
- **WHEN** a worker in project A asks for an approval while the page shows project B
- **THEN** the page learns that project A has one item waiting

#### Scenario: Settled elsewhere
- **WHEN** the approval is answered in another tab
- **THEN** the number drops on every page
