# Spec Delta

## Purpose

Defines what the person sees and can act on inside the Task inspector panel: header metadata, lifecycle controls, Thread tab with direct Task messaging, Diff tab, Checks tab with host-check confirmation, and Merge tab.

## ADDED Requirements

### Requirement: Task panel header and metadata
The Task panel header SHALL show the Task number, title, close button (plus a "Back to Board inspector" link when opened from Board view), live status pill, worker profile and model mark, branch and target branch, base SHA (candidate target or dispatch base), verified effective session mode when recorded, review verdict and rework count, and count-only acceptance evidence (status, isolation label, and collapsible base counts without private test names).

#### Scenario: Reviewing Task blocked on coordinator approval
- **WHEN** a Reviewing Task is waiting on an unresolved coordinator approval
- **THEN** the Task panel header shows a "Show approval" button that navigates to and focuses that approval card

#### Scenario: Offline header status
- **WHEN** the WebSocket connection is down while an in-flight Task panel is open
- **THEN** the header status pill displays the disconnected label with the last known Task state

### Requirement: Task lifecycle actions and Discard confirmation
The Task panel SHALL offer Rebase & retest when a Ready Task is behind its target branch and no host check is running, Cancel when a Task is queued, working, waiting, reviewing, or interrupted, and Discard when a Task is queued, ready, failed, interrupted, or cancelled without a running host check. Clicking Discard SHALL require an inline confirmation naming the Task number and branch before deleting the worktree.

#### Scenario: Confirming Discard
- **WHEN** the person clicks Discard on a cancelled or ready Task
- **THEN** an inline confirmation dialog appears showing the branch name, and the Task is discarded only after confirming

#### Scenario: Switching Tasks resets transient confirmations
- **WHEN** the person switches the Task panel from one Task to another
- **THEN** pending local confirmations, errors, and busy state reset cleanly while each Task's unsent message draft is preserved

### Requirement: Task Thread brief, messages, and history cards
The Thread tab SHALL display the Task brief (rendered as Markdown with Copy Markdown), active wait or blocked-prerequisite notice, active conflict-markers summary, durable Task messages with delivery state (coordinator messages as Markdown with Copy Markdown; person messages with literal prose and styled code blocks), and Task history cards with settled or superseded cards inert.

#### Scenario: Loading and empty Thread states
- **WHEN** Task detail is loading with no cached data
- **THEN** the Thread tab shows a loading message, and if loading completes with no messages, cards, or worker events it shows an empty-thread note

### Requirement: Worker session timeline in Thread tab
The Thread tab SHALL render the worker's session timeline—collapsible subagent blocks, plan checklist, streaming or completed Markdown replies, collapsible thoughts, localized tool calls with file locations and collapsible output, status notices, errors with quota hints, and abnormal turn ends—while omitting duplicate user messages and approval events already shown as cards.

#### Scenario: Tool calls localized in Chinese
- **WHEN** the interface language is Chinese and a worker session emits a tool call with output
- **THEN** the tool status badge and collapsible Output label render in Chinese

### Requirement: Direct Task messaging and per-Task drafts
When a Task is queued, working, waiting, reviewing, ready, or interrupted and no host check is running, the Thread tab SHALL provide a message box that preserves unsent drafts per Task across close and reopen, warns before clearing a Ready or Reviewing candidate, nudges on affirmative replies while an approval is pending, and offers Retry on retryable send errors.

#### Scenario: Messaging a Ready Task
- **WHEN** the person opens the Thread tab of a Ready Task
- **THEN** the message box is visible with a note warning that sending a follow-up clears the Ready candidate

#### Scenario: Direct message fails to send
- **WHEN** sending a Task message fails with a retryable error
- **THEN** the panel shows the error banner with a Retry button and keeps the person's draft in the input

### Requirement: Task Diff tab
The Diff tab SHALL display the Task's diff stat when present and its unified diff patch with distinct styling for file headers, hunks, additions, deletions, and context lines, or an empty notice when no patch is available.

#### Scenario: Task with no diff yet
- **WHEN** the person opens the Diff tab on a queued or newly started Task whose patch is null
- **THEN** the Diff tab displays an empty-diff notice

### Requirement: Confined check and falsification evidence in Checks tab
The Checks tab SHALL display active conflict-markers evidence (up to five file paths plus overflow count), confined check details (outcome, failure kind, counts, dependency setup evidence, command, cwd, exit code, timeout, finish time, diff flag chips, and diagnostic output), and revert falsification evidence (outcome, reference-only label, Task-scoped case verdicts, and collapsible full case list), or an empty notice when no evidence exists.

#### Scenario: Viewing failed check evidence
- **WHEN** a confined integration check fails with test counts and dependency setup metadata
- **THEN** the Checks tab shows the failure kind badge, pass/fail/skip counts, setup outcome and command, and diagnostic output

### Requirement: Host check confirmation and status in Checks tab
When a Ready Task has partial confined checks and no host check is running, the Checks tab SHALL offer "Run full check on host" behind an inline SHA-bound confirmation box showing diff flags and a link to Diff. While running, it SHALL show a running host-check card and hide the trigger; once finished, it SHALL show the host check outcome and whether a pass waives partial confirmation.

#### Scenario: Starting a host check on a partial candidate
- **WHEN** the person clicks "Run full check on host" on a Ready Task with partial confined checks
- **THEN** an inline confirmation box shows the short candidate SHA, diff flags, and a "Review diff" button, and starts the host check only after confirming

#### Scenario: Host check is running
- **WHEN** a host check is running on the Task
- **THEN** the Checks tab displays a running host-check card and hides the trigger button until the run finishes

### Requirement: Merge summary, refusals, and rebuilds in Merge tab
The Merge tab SHALL summarize the target branch, full candidate SHA, confined and host check statuses, delivered person instruction count (linking to Thread), diff flags, diff stat, and any base-behind warning with Rebase & retest. It SHALL display active localized Merge refusal reasons (with up to five blocking paths and remaining count) and Merge rebuild notices, or a merged summary once landed.

#### Scenario: Merge refused by overlapping local changes
- **WHEN** Merge is refused for the current candidate SHA
- **THEN** the Merge tab displays the localized refusal reason and clears it once a new Merge starts, the candidate changes, or the Task merges

#### Scenario: Target branch moved during Merge
- **WHEN** Merge triggers a rebuild because the target branch moved
- **THEN** the Merge tab shows the localized rebuilding notice and disables Merge until a fresh Ready candidate arrives

### Requirement: Merge action and chained SHA-bound confirmations
The Merge tab SHALL allow Merge on Ready and Reviewing Tasks when no host check is running, requiring SHA-bound inline confirmations for failed or unavailable acceptance, unavailable checks, partial checks (unless waived by a passing host check on the same SHA), and unreviewed Reviewing candidates, carrying earlier confirmations through chained prompts for the same SHA.

#### Scenario: Merging during coordinator review
- **WHEN** the person opens the Merge tab of a Reviewing Task and clicks Merge
- **THEN** an inline confirmation explains that coordinator review has not finished for that candidate SHA and merges only after confirmation
