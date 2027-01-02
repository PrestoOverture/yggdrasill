## ADDED Requirements

### Requirement: Escape in the Task panel
Escape SHALL close the docked Task panel when no dialog, menu or confirmation is open above it. A draft in its message field is kept.

#### Scenario: After reading the Diff
- **WHEN** the person presses Escape on the Diff tab of a docked panel
- **THEN** the panel closes and the conversation has the focus

### Requirement: Review that was stopped
The panel and the Task's row SHALL say when a review waits because the person stopped it, and that the next message continues it. They show why a candidate wasn't reviewed in the language of the interface. A Ready Task without a review doesn't look like a reviewed one.

#### Scenario: After Stop
- **WHEN** the person stopped the coordinator during the review of #2
- **THEN** the row says that the review is stopped and continues with the next message

### Requirement: No link to where one is
Cards inside a Task's own Thread SHALL have no button that opens the same Task.

#### Scenario: Card in the Thread
- **WHEN** the person reads a Ready card in the Thread of its Task
- **THEN** there is no "Open Task" button

### Requirement: Attempts with a reason
Where a Task shows a second or later attempt, it SHALL say why: changed wishes, findings of the review, failed checks or a changed base, if known.

#### Scenario: New wish
- **WHEN** a Task works on its second attempt because the person changed a wish
- **THEN** its panel says that it goes on because of the new wish

### Requirement: Board beside the panel
Switching to the Board SHALL return a widened Task panel to its normal width, so that the tree isn't covered.

#### Scenario: Widened Diff
- **WHEN** the person widened the panel in the conversation and switches to the Board
- **THEN** the tree is laid out beside the panel
