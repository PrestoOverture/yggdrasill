# Spec Delta

## ADDED Requirements

### Requirement: Commit preview
The Merge tab SHALL show the commit that Merge will add: subject, body, author, and that it is one commit on the target branch. A candidate from before this rule shows its actual commits. The tab says when Git has no identity for the person or the repository asks for signed commits.

#### Scenario: Before Merge
- **WHEN** the person opens the Merge tab of a Ready Task
- **THEN** the subject, the author and "1 commit" are visible without another click

### Requirement: Changing the message
The person SHALL be able to edit subject and body in the Merge tab. Saving says that the checks run again and that Merge then needs a click. An unsaved edit disables Merge and survives switching tabs.

#### Scenario: Save
- **WHEN** the person changes the subject and saves
- **THEN** the Task shows that it is being checked again, and then is Ready with the new subject

#### Scenario: Merge with an unsaved edit
- **WHEN** the person has changed the subject and not saved it
- **THEN** Merge is disabled and the tab says why
