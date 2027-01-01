# Spec Delta

## ADDED Requirements

### Requirement: Composer on the Board
The Board SHALL have the conversation's composer in a compact form, also when there is no Board yet or it is empty. It has the same routing, draft, guards and errors. After sending, the person stays on the Board and sees that the message was sent and what the coordinator is doing.

#### Scenario: First request
- **WHEN** the person opens a new project on the Board and sends a request there
- **THEN** the Board stays open and shows that the coordinator is working

#### Scenario: Same draft
- **WHEN** the person writes half a message on the Board and switches to the conversation
- **THEN** the half message is there

### Requirement: Waiting items without a Board
Without a Board file or features, the Board SHALL still show open questions and approvals with their actions, Ready Tasks, and the coordinator's trouble and activity.

#### Scenario: Question on an empty project
- **WHEN** the coordinator asks a question before a Board exists
- **THEN** the Board shows the question with its answer field, and answering doesn't leave the Board

### Requirement: Note before Merge on the Board
A Ready Task's card on the Board SHALL show the coordinator's note next to Merge, in full and without a click.

#### Scenario: Backup
- **WHEN** a Ready Task carries a note to back up a file
- **THEN** the note is visible above the Merge button

### Requirement: Activity of a waiting Task
A feature SHALL read "Working now" only while a worker, a check or a review runs for it. While its Task waits for the person, the feature and the rail say that it waits for the person, once.

#### Scenario: Worker asks a question
- **WHEN** the only Task of a feature waits for an answer
- **THEN** the map and the rail show it as waiting for the person, and no second card says that it is active

### Requirement: One entry for a working Task
The overview rail SHALL show each working Task once, with the features it works on, however many they are. The filter pills count features and SHALL say so, so that their numbers aren't read as Tasks.

#### Scenario: One Task on six features
- **WHEN** one Task works on six features
- **THEN** the rail has one entry for it that names the features, and the sidebar counts one working Task

### Requirement: Returning to the Board
Switching back to the Board SHALL show the last known Board at once and refresh it in place. The loading screen appears only when nothing is known yet.

#### Scenario: Quick look at the conversation
- **WHEN** the person switches to the conversation and back
- **THEN** the map is visible without a loading screen

## MODIFIED Requirements

### Requirement: L1 feature actions and Ask an agent
Selecting a feature SHALL open the L1 rail displaying its header metadata, `Run tests`, and `Ask an agent`, which attaches a structured anchor chip for that feature to the Board's composer and puts the focus there.

#### Scenario: Asking an agent from L1
- **WHEN** the person clicks "Ask an agent" on a feature in the L1 rail
- **THEN** the Board stays open and its composer has the focus and an anchor chip for that feature
