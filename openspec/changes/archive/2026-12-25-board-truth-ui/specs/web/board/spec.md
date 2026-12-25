# Spec Delta

## MODIFIED Requirements

### Requirement: Work-status filter pills and More menu
The Board header SHALL display five primary single-select filter pills (`Working`, `Planned`, `Merged`, `Problems`, `Verified`) with counts and a `More` menu containing `Failed`, `Stale`, `Untested`, `Changed`, `Unmapped`, plus a `Show all` option to clear an active filter. Selecting a primary pill SHALL highlight exactly the features the server lists for its count and dim the rest across Tree and Graph without changing any node position; clicking the active pill again SHALL clear the filter.

#### Scenario: Filtering to Working features
- **WHEN** the person clicks the `Working` filter pill
- **THEN** only features with active working Tasks keep full prominence while non-matching features dim in place without shifting layout

#### Scenario: Clearing a More filter
- **WHEN** the person selects `Stale` from the `More` menu and later opens `More` and clicks `Show all`
- **THEN** all features return to normal unfiltered prominence

#### Scenario: Planned without a Task
- **WHEN** the server lists a feature as Planned that no Task names and the person clicks `Planned`
- **THEN** that feature is highlighted and the number of highlighted features equals the count

### Requirement: L0 attention rail
At L0, the Board rail SHALL list attention items in priority order—failed samples, forced-Merge concerns, pending decisions rendered inline (each shown once even when affecting multiple features, with project-wide chips for unscoped decisions), active features, and changed features. When no approval, question or Ready Task waits, the rail SHALL say "No decisions pending" followed by the server's facts, and show the last-run summary.

#### Scenario: Multi-feature pending decision in L0
- **WHEN** a single pending approval or question affects two features
- **THEN** it appears once in the L0 rail with links to both features

#### Scenario: Problems without decisions
- **WHEN** one Task failed and nothing waits for the person
- **THEN** the rail says "No decisions pending" with the failed Task in the facts and does not say that nothing needs attention

## ADDED Requirements

### Requirement: Facts under No decisions pending
Each nonzero fact under "No decisions pending" SHALL be clickable. The failed Task fact opens the Problems filter, and the planned and untested facts highlight those features.

#### Scenario: Untested fact
- **WHEN** the person clicks "3 untested"
- **THEN** exactly those three features are highlighted

### Requirement: Merged Tasks line
At L0 the Board SHALL show "N Tasks merged" as its own line, separate from the Merged filter, and open the list of those Tasks when clicked. Choosing a Task opens it. With none, the line is hidden.

#### Scenario: Task without a merged feature
- **WHEN** a merged Task completed no feature
- **THEN** it is in the list while the Merged filter does not count its features

### Requirement: Unpublished Board edits
With unpublished Board edits the header SHALL show a quiet badge offering "Commit to <branch>". One click publishes once, and the action is disabled while it runs. A refusal shows the reason and the blocking path next to the badge and keeps the edits pending. A published Board shows no badge.

#### Scenario: Double click
- **WHEN** the person double-clicks "Commit to main"
- **THEN** one commit is made and the badge disappears

#### Scenario: Local file in the way
- **WHEN** the tracked Board file has uncommitted local changes
- **THEN** the refusal names that file and the badge stays

### Requirement: Diverged Board
When the Board has diverged the badge SHALL turn amber and open the two versions with their revisions and three choices: keep the Board edits, use the branch version, or ask the coordinator to reconcile. Nothing is chosen for the person, and closing the panel changes nothing.

#### Scenario: Keep the Board edits
- **WHEN** the person chooses to keep the Board edits
- **THEN** the badge returns to its quiet state with "Commit to <branch>"

#### Scenario: Board moved meanwhile
- **WHEN** the Board changes while the choices are open and the person picks one
- **THEN** the server's refusal is shown and the choices refresh

### Requirement: Check health
The Board SHALL show the server's check-health state (checks not set up, a report problem or a runner error) in the header and at L0 with one action to ask the coordinator to set up or fix the checks. Healthy checks show nothing.

#### Scenario: No test command
- **WHEN** the project has no test command
- **THEN** the Board says "Checks not set up" and offers "Ask coordinator to configure"

### Requirement: Unbound tests
A feature with tests that no sample uses SHALL list them in its L1 rail as unbound tests, collapsed when there are several, with one action to ask the coordinator to bind them. Unbound tests without a feature are listed at L0.

#### Scenario: One unbound test
- **WHEN** a feature has a reported test that no sample uses
- **THEN** its L1 rail names the test and offers "Ask coordinator to bind"

### Requirement: Asking the coordinator from the Board
A one-click request to the coordinator SHALL be sent as the person's message without leaving the Board, in the interface language and naming the specific problem. The button then shows that the request was sent and does not send it again. A failure is shown next to the button, and with no coordinator it leads to agent settings.

#### Scenario: Sent request
- **WHEN** the person clicks "Ask coordinator to fix"
- **THEN** the message appears once in the conversation and the Board stays open at the same place

### Requirement: Unverified passes
A passing sample without independent acceptance proof SHALL read "Passed · unverified" with a one-line explanation in its detail. The interface does not use "unfalsified". When the Verified count is zero, its pill gives the server's reason.

#### Scenario: Zero verified
- **WHEN** acceptance is unavailable and the person points at or focuses the Verified pill
- **THEN** the reason is shown

### Requirement: Older binding on a sample
When the server reports that a sample was checked with an older binding, the L2 sample rail and the Ready entry in the Board rail SHALL say "Checked with frozen binding (rev N)".

#### Scenario: Binding changed after the freeze
- **WHEN** a sample's binding changed after its acceptance package was frozen at revision 4
- **THEN** both places name revision 4
