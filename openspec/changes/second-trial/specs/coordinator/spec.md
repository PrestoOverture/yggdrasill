# Spec Delta

## ADDED Requirements

### Requirement: Tests of a merged Task
After a Merge, tests that the Task added and that no sample uses SHALL be bound to fitting samples of the Task's features without the person's click. Where a feature describes the behaviour and no sample is free for the test, a sample is added for it. This happens once per Merge. A test that fits none SHALL be left unbound without a message.

#### Scenario: New tests after a Merge
- **WHEN** a merged Task added tests for behaviour that its feature describes
- **THEN** the samples show these tests and their results without a request by the person

#### Scenario: Parameterised tests
- **WHEN** a sample is bound to a parameterised test of one suite
- **THEN** only the results of that declaration count as its tests, and a title that merely holds a `$` or `%` stands for itself

#### Scenario: More new tests than fit
- **WHEN** a Task added more unused tests than one update lists
- **THEN** the coordinator is told how many more there are

#### Scenario: Nothing fits
- **WHEN** an added test fits no sample of the Task's features
- **THEN** it stays listed as unbound and the person gets no message

### Requirement: Words the person knows
The coordinator SHALL name buttons as they read in the language of the conversation, such as "合并" in Chinese. It SHALL NOT send the person messages about its own tool calls or their limits.

#### Scenario: Chinese conversation
- **WHEN** a Task is Ready and the person writes Chinese
- **THEN** the coordinator refers to "合并", not "Merge"

#### Scenario: Board edit that has to wait
- **WHEN** the coordinator can't complete a Board edit before a Merge
- **THEN** the person gets no message about it
