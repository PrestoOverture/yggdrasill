# board/work-status Specification

## Purpose

Defines how Tasks, decisions and agreed scope contribute to the Board, and what the coordinator receives after Merge.

## Requirements

### Requirement: Agreed scope
The coordinator briefing SHALL ask for all agreed features, including later phases, to be saved as planned after alignment and before dispatch. It asks for mappings, behaviour bindings and JUnit setup, with missing reporter support in the first Task.

#### Scenario: Later wiring
- **WHEN** only the first of two phases is ready to dispatch
- **THEN** the instructions call for both phases to be recorded on the Board

### Requirement: Scope updates
Feature edits SHALL preserve omitted scope. Agents may record planned, partial or deferred work, or declare completion for a specific full candidate commit.

#### Scenario: Rename only
- **WHEN** an agent updates a partial feature’s title without changing its scope
- **THEN** the feature remains partial

### Requirement: Activity
The Board SHALL associate mapped features with current-turn tool locations in running or approval-waiting sessions and changes in unmerged run worktrees or Task worktrees during work, waits, review and Merge. Declared features of working, reviewing or merging Tasks with known sessions also count as active.

#### Scenario: No mapped files
- **WHEN** a working Task names an unmapped feature before editing
- **THEN** the Board lists the worker on that feature

### Requirement: Task links
For Task decisions and Ready entries the scene SHALL combine declared features with observed activity and applicable candidate changes outside Board metadata. Links include only features on the Board, once each in tree order.

#### Scenario: Extra path touched
- **WHEN** a Ready candidate also touches a second feature
- **THEN** both features link to that Task

### Requirement: Pending decisions
The scene SHALL include each pending approval or question once in conversation order, across pages. It supplies approval options or an answer action tied to the card. Coordinator questions can name their own features. Unscoped decisions stay at overview level.

#### Scenario: Shared question
- **WHEN** a question linked to two features is answered from the conversation
- **THEN** it disappears from the overview and both feature details on refresh

### Requirement: Approval context
The Board SHALL preserve the approval title, offered options and available tool kind, purpose and checkout warning. An approval blocking the active review links to the reviewed Task and its features while retaining coordinator origin.

#### Scenario: Two reviews
- **WHEN** a coordinator approval blocks one review while another waits
- **THEN** only the blocked review receives that link and its execution pauses

### Requirement: Ready group
The scene SHALL list each Ready Task once in number order with the candidate, diff summary and link, checks, and available review, report issue, checked Board, base lag and overdue context. Acceptance is limited to public outcome and counts.

#### Scenario: Ready without feature links
- **WHEN** a Task is Ready without declared or observed scope
- **THEN** the overview still includes it with its candidate and Diff action

### Requirement: Merge action
Board Merge SHALL target the Ready Task and exact candidate. It lists applicable confirmations in order for failed acceptance, unavailable checks and partial checks. A passing host check on that candidate waives the partial confirmation.

#### Scenario: Partial after host pass
- **WHEN** a Ready candidate has skipped confined tests and a passing host check on that same candidate
- **THEN** the Board omits the partial-check confirmation

### Requirement: Blocked Merge
The scene SHALL disable Merge with a reason during a host check, queued follow-up, unresolved acceptance rebuild choice, stop or active Merge on a Ready Task. A Task under review has no Board Merge action.

#### Scenario: Host check running
- **WHEN** the person requests the scene during a Ready Task’s host check
- **THEN** the Ready entry remains with Merge disabled

### Requirement: Upcoming Tasks
Upcoming SHALL list queued and dependency-waiting Tasks with declared Board features, in Task number order. Each entry gives planned scope, state, known dependencies and any blocker. Other waits do not qualify.

#### Scenario: Waiting for a reply
- **WHEN** a worker needs a person’s answer
- **THEN** the Task is absent from Upcoming

### Requirement: Feature markers
Tree and Graph SHALL count linked decisions and Ready Tasks together and upcoming Tasks separately. Feature detail lists decisions before Ready Tasks with other affected features, then upcoming work separately. Upcoming alone changes no emphasis.

#### Scenario: Shared approval
- **WHEN** one approval affects two features
- **THEN** each gets one marker count and a reference to the other affected feature

### Requirement: Filter membership
Working, Planned, Merged, Problems and Verified SHALL each count distinct non-deferred features and supply their exact membership in tree order. Membership may overlap across filters.

#### Scenario: Two Tasks
- **WHEN** two working Tasks name the same feature and a third names it for later work
- **THEN** the feature counts once in Working and once in Planned

### Requirement: Working
Working SHALL include declared or observed features of Tasks working, in review or merging. A Task that is Ready doesn't put a feature in Working, also not through the changes in its checkout. The scene distinguishes declared and observed scope and whether a worker turn, integration, exact review turn or Merge is executing. Stalled or approval-blocked reviews are not executing.

#### Scenario: Queued review
- **WHEN** the coordinator is running another turn
- **THEN** the linked waiting review still contributes to Working without claiming execution

#### Scenario: Waiting for the Merge
- **WHEN** the only open Task of two features is Ready
- **THEN** Working counts neither of them, and both show the Ready Task

### Requirement: Planned
Planned SHALL include declared upcoming work and agreed non-deferred scope that is neither Merged, being worked on nor waiting for its Merge in a Ready Task. Explicit partial scope always stays Planned, including after a passing candidate.

#### Scenario: Undispatched phase
- **WHEN** a planned feature has no Task
- **THEN** it still appears in Planned

#### Scenario: Two running Tasks
- **WHEN** both features of a project are being worked on
- **THEN** Working counts two and Planned none

#### Scenario: Built and not merged
- **WHEN** the only Task of a planned feature is Ready
- **THEN** the feature is in neither Working nor Planned

### Requirement: Merged Tasks
The overview SHALL count and link landed Tasks whose candidates are in current HEAD history, separately from the features they delivered.

#### Scenario: No mapped overlap
- **WHEN** a landed candidate is in history but touches no feature paths
- **THEN** the Task counts and no feature gains Merged from that Task

### Requirement: Merged and Touched
A landed candidate in HEAD history SHALL count a feature as Merged only with actual target-to-candidate path overlap outside Board metadata and either completion naming that candidate, qualifying candidate evidence, or its Task's own declaration of a feature that is complete by now. Partial scope rules out Merged. Other eligible overlaps are Touched.

#### Scenario: Scaffolding
- **WHEN** a candidate touches a planned feature with no qualifying evidence or completion
- **THEN** the scene lists the overlap as Touched only

#### Scenario: Two Tasks for one feature
- **WHEN** #2 builds a feature and #3, which also names it, extends it later
- **THEN** both are listed as merged for the feature

### Requirement: Candidate evidence
For Merged the server SHALL accept a qualifying hidden proof on that candidate, or its clean, successful promoted confined run when every agreed sample of the feature is bound and passes there. Agreed samples are those marked as intent or decided by a human, and at least one is needed. When a binding records a test body, it must match the candidate for the public pass to count.

#### Scenario: Later binding
- **WHEN** a feature gains a binding to a test body different from the one on the landed candidate
- **THEN** that pass cannot establish completion

#### Scenario: Unrelated passing test
- **WHEN** the only passing bound test on a touched feature belongs to an inferred sample
- **THEN** the feature is Touched and not Merged

#### Scenario: Agreed behaviour still missing
- **WHEN** one agreed sample passes on the landed candidate and another has no test
- **THEN** the feature is not Merged and planned scope stays Planned

### Requirement: Problems
Problems SHALL include failed features, outstanding acceptance concerns, failed or interrupted Tasks and outstanding runner or report problems. Unscoped issues are project-wide. Staleness and missing setup alone do not qualify.

#### Scenario: Two causes
- **WHEN** one feature has failed evidence and a failed Task and a separate failure has no owner
- **THEN** both causes remain visible, the feature counts once and the separate failure adds no feature

### Requirement: Verified
Verified and the live Board header SHALL count only non-deferred features with at least one sample and fresh independent proof on every sample. A zero count includes a known availability reason or the proof requirement. Reading the Board starts no readiness check.

#### Scenario: Mixed proof
- **WHEN** one sample is verified and another passes without proof
- **THEN** the feature adds nothing to Verified

### Requirement: No decisions pending
When no approval, question or Ready Merge waits, the scene SHALL supply a “No decisions pending” summary with the failed Task count and planned and untested feature counts, even when problems remain.

#### Scenario: Interrupted work
- **WHEN** one Task is interrupted and another failed with no decisions or Ready Tasks
- **THEN** both are problems and the summary counts one failed Task

### Requirement: Refresh
The server SHALL coalesce Task and activity notifications by project. Task refreshes reread current work and observations and can reuse unchanged Git evidence for less than 30 seconds. Full or forced refreshes rebuild it. Clients can distinguish newer base scenes and Task revisions.

#### Scenario: Worktree edit
- **WHEN** an active worker changes a mapped file in its managed worktree without a commit
- **THEN** the next Task refresh reflects that activity

### Requirement: Runner suggestions
Briefing and upkeep SHALL offer fixed JUnit suggestions for recognized Bun, Vitest, Jest, Node, pytest or Go projects from root manifests. Suggestions never set configuration or run commands.

#### Scenario: Script found
- **WHEN** a root package lists Vitest as a dependency
- **THEN** the suggested recipe does not execute the project script

### Requirement: Upkeep after Merge
When a Merge changes files outside Board metadata the server SHALL queue durable coordinator upkeep with the landed Task, combining pending wakes. The prompt asks for mapping, scope and reporting checks, unambiguous bindings and the next agreed phase. Empty and Board-only changes skip upkeep.

#### Scenario: Two quick Merges
- **WHEN** a second qualifying Task lands before queued upkeep runs
- **THEN** one pending wake covers both Tasks

### Requirement: Upkeep evidence
Upkeep SHALL carry merged Task numbers and commits, up to 200 distinct changed paths and 200 public test identities, latest coverage gap and runner suggestions. It treats redacted paths and names as untrusted, excluding diagnostic text and private acceptance identities.

#### Scenario: Long test name
- **WHEN** a public name or file exceeds 500 UTF-16 code units
- **THEN** the pair is omitted instead of shortening it into another possible binding

### Requirement: Upkeep priority
Queued person turns SHALL take precedence over a pending Board upkeep wake when the coordinator selects its next request.

#### Scenario: New instructions
- **WHEN** a person sends a message before the connected coordinator starts queued upkeep
- **THEN** the coordinator receives the person’s turn first

### Requirement: Work without a feature
The scene SHALL list working, reviewing, merging, queued and dependency-waiting Tasks that name no feature and touch none, with their state. The filter counts stay counts of features.

#### Scenario: README work
- **WHEN** two workers change only the README and no feature is declared
- **THEN** the scene lists both Tasks as running

### Requirement: Finished without Task history
A feature with agreed scope SHALL also count as Merged when every agreed sample is bound and passes in a clean, successful run on the current commit, even if no recorded Task delivered it. At least one agreed sample is needed, and partial scope rules it out. A feature without scope, such as one drafted from existing code, was not delivered here and doesn't count.

#### Scenario: Fresh clone
- **WHEN** a teammate opens a clone of a finished project and runs the tests
- **THEN** the features whose agreed samples pass are Merged and not Planned

#### Scenario: Local edits
- **WHEN** the same tests pass with uncommitted changes in the checkout
- **THEN** that run doesn't make a feature Merged

#### Scenario: Board just drafted
- **WHEN** the Board of an existing project was drafted, its tests pass and no Task was merged
- **THEN** Merged counts none of its features

### Requirement: Line of Ready Tasks
A Ready entry that builds on unmerged work SHALL name the Task below and keep its own diff, checks and review. Merge is off with "Merge #n first" until that one has merged. When the whole line up to this entry can be merged in one click, the entry offers that and lists each Task with its commit and its note before Merge.

#### Scenario: Three in line
- **WHEN** #2, #3 and #4 are cleanly Ready in a line
- **THEN** #2 can be merged, #3 and #4 name the one below, and #4 offers to merge #2 to #4

### Requirement: No credit before the Merge
A Task that builds on unmerged work SHALL NOT make a feature count as merged or verified, nor change the evidence of the branch, before it has merged itself.

#### Scenario: Whole line Ready
- **WHEN** four Tasks are Ready in a line
- **THEN** the merged and verified counts are the same as before they started

### Requirement: Own features of a Task
A Task that names features on the Board SHALL count in Working and Merged only for those, and in Merged also for a feature whose completion names its candidate. Other features it touches are listed with it as also touched and count in no filter because of it; while it runs, they aren't shown as being worked on. A Task that names none is linked by what it touches.

#### Scenario: Shared file
- **WHEN** a running #1 changes a file that also belongs to a feature only the waiting #2 names
- **THEN** that feature is in Planned and not in Working, and #1 lists it as also touched

#### Scenario: Comments beside sign in
- **WHEN** a merged Task that names "comments" also changed a file of "sign in"
- **THEN** "sign in" doesn't list it among the Tasks that built it

### Requirement: Time of a Merge
The scene SHALL give each merged Task the time of its Merge, if known.

#### Scenario: Five merged Tasks
- **WHEN** five Tasks have merged
- **THEN** the scene tells which one was the last

### Requirement: Own features of a Ready Task
The entry of a Ready Task SHALL name only the features the Task names, or what it touches if it names none.

#### Scenario: Shared script
- **WHEN** three Ready Tasks changed the same script
- **THEN** each entry names one feature
