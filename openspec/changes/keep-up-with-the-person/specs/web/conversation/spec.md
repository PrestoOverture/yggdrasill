## ADDED Requirements

### Requirement: Reply field of a long question
A question card SHALL keep its reply field and button in view however long the proposal is. The proposal scrolls inside the card, and the card shows that there is more.

#### Scenario: Plan of sixty lines
- **WHEN** a question with a proposal of sixty lines arrives in a 1440×900 window
- **THEN** the reply field is visible without scrolling, and the cut text shows that it goes on

### Requirement: Last step at any time
While a Task thinks, its row SHALL name the last finished step and when that was, from the first step on.

#### Scenario: Just edited
- **WHEN** a worker finished an edit five seconds ago and thinks
- **THEN** the row says so instead of only "Thinking"

### Requirement: Newest message after the width changes
When the conversation is at its end and the space for it changes, the newest message SHALL stay fully in view above the bar and the composer.

#### Scenario: Wider panel
- **WHEN** the person widens the Task panel while the newest reply is in view
- **THEN** the end of the reply is still visible

### Requirement: Merge that met a conflict
When a Merge the person clicked meets a conflict and the worker repairs it, the Task's row and the live bar SHALL say so, and with which Task if known, until the candidate is Ready again, also while the worker's live activity is shown.

#### Scenario: Second of two parallel Tasks
- **WHEN** the person merges #4 and then clicks Merge on #5, which changed the same files
- **THEN** #5 says that it is being fitted to #4's changes, beside what the worker does at the moment

### Requirement: Place after a Merge
A Merge SHALL NOT move the conversation: at its end it stays at the end, and scrolled up it stays where the person reads.

#### Scenario: Row that turns into a short line
- **WHEN** the person clicks Merge at the end of the conversation and the Task's row gets shorter
- **THEN** the newest message is still in view

### Requirement: Emphasis beside Chinese punctuation
Markdown emphasis SHALL work when it borders on Chinese punctuation without spaces.

#### Scenario: Quoted button name
- **WHEN** a reply contains `**「导出全部 CSV」**按钮`
- **THEN** the name is bold and no asterisks are visible
