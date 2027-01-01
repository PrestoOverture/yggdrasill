## MODIFIED Requirements

### Requirement: Words the person knows
The coordinator SHALL name buttons as they read in the language of the conversation, such as "合并" in Chinese, and only those the person needs: Merge rebuilds a moved Task by itself, so it doesn't send the person to retest first. It SHALL NOT send the person messages about its own tool calls or their limits.

#### Scenario: Chinese conversation
- **WHEN** a Task is Ready and the person writes Chinese
- **THEN** the coordinator refers to "合并", not "Merge"

#### Scenario: Board edit that has to wait
- **WHEN** the coordinator can't complete a Board edit before a Merge
- **THEN** the person gets no message about it

#### Scenario: Second of two Ready Tasks
- **WHEN** one of two Ready Tasks has merged
- **THEN** the coordinator tells the person to merge the other, without another button before it

## ADDED Requirements

### Requirement: Coordinator's last step
While the coordinator works, its activity SHALL also say what it finished last in this turn and when: looked at the project, changed the Board, created or changed a Task, reviewed, or asked. It SHALL NOT contain its text or tool input.

#### Scenario: Planning takes minutes
- **WHEN** the coordinator has changed the Board and prepares Tasks for a minute
- **THEN** the activity says that it is thinking and that the Board was changed, with the time

### Requirement: Title of a Task that grows
When a message adds work to a Task, the coordinator SHALL be able to change its title in the same step, and is told to do so when the old title no longer covers the work.

#### Scenario: Second request joins
- **WHEN** favourites are added to the running Task "Article comments"
- **THEN** the Task can be renamed to cover both, and the Board lists it by the new title
