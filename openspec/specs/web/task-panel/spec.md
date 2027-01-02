# web/task-panel Specification

## Purpose

Defines what the person sees and can act on inside the Task inspector panel: header metadata, lifecycle controls, Thread tab with direct Task messaging, Diff tab, Checks tab with host-check confirmation, and Merge tab.

## Requirements

### Requirement: Task panel header and navigation
The Task panel header SHALL show the Task number, title, and a close button. When opened from Board view, the header SHALL also show a "Back to Board inspector" link.

#### Scenario: Returning to the Board inspector
- **WHEN** the person opens a Task from Board view and clicks "Back to Board inspector"
- **THEN** the right panel returns to the Board inspector rail

### Requirement: Task header status pill
The Task panel header SHALL display a live status pill for the Task. When the live connection is down while an in-flight Task panel is open, the pill SHALL display the disconnected label with the last known Task state.

#### Scenario: Offline header status
- **WHEN** the live connection is down while an in-flight Task panel is open
- **THEN** the header status pill displays the disconnected label with the last known Task state

### Requirement: Task workspace and agent metadata
The Task panel header SHALL display the worker profile and model mark, the Task branch and target branch, the base revision (candidate target or dispatch base), and the verified effective session mode when recorded.

#### Scenario: Inspecting Task branch and worker details
- **WHEN** the person opens a Task with a recorded session mode
- **THEN** the header shows its worker profile and model mark, branch and target branch, base revision, and effective session mode

### Requirement: Review verdict and approval link
When coordinator review data is present, the Task panel header SHALL show the review verdict and rework count. When a Reviewing Task is waiting on an unresolved coordinator approval, the header SHALL show a "Show approval" button that navigates to and focuses that approval card.

#### Scenario: Reviewing Task blocked on coordinator approval
- **WHEN** a Reviewing Task is waiting on an unresolved coordinator approval
- **THEN** the Task panel header shows a "Show approval" button that navigates to and focuses that approval card

### Requirement: Count-only acceptance evidence
When acceptance check results exist for a Task, the Task panel header SHALL show count-only acceptance evidence—status, isolation label, and collapsible base counts—without exposing private test names.

#### Scenario: Viewing Task acceptance summary
- **WHEN** a Task has acceptance results
- **THEN** the header shows the acceptance status, isolation label, and collapsible base counts without showing private test names

### Requirement: Rebase and retest action
When a Ready Task is behind its target branch and no host check is running, the Task panel SHALL offer a Rebase & retest action.

#### Scenario: Ready Task falls behind target branch
- **WHEN** a Ready Task is behind its target branch and no host check is running
- **THEN** the Task panel offers the Rebase & retest button

### Requirement: Cancelling an active Task
When a Task is queued, working, waiting, reviewing, or interrupted, the Task panel SHALL offer a Cancel action.

#### Scenario: Cancelling a working Task
- **WHEN** a Task is working and the person clicks Cancel
- **THEN** the app requests cancellation for that Task

### Requirement: Discarding a Task with confirmation
When a Task is queued, ready, failed, interrupted, or cancelled and no host check is running, the Task panel SHALL offer Discard. Clicking Discard SHALL require an inline confirmation that names the Task number and, when others build on it, those Tasks, before its work is deleted.

#### Scenario: Confirming Discard
- **WHEN** the person clicks Discard on a cancelled or ready Task
- **THEN** an inline confirmation appears showing the Task number, and the Task is discarded only after confirming

#### Scenario: Others build on it
- **WHEN** the person clicks Discard on #4, and #5 and #6 build on it
- **THEN** the confirmation names both and says that the coordinator will propose what happens to them

### Requirement: Resetting transient state when switching Tasks
Switching the Task panel from one Task to another SHALL clear pending local confirmations, errors, and busy state while preserving each Task's unsent message draft.

#### Scenario: Switching Tasks resets transient confirmations
- **WHEN** the person switches the Task panel from one Task to another
- **THEN** pending local confirmations, errors, and busy state reset cleanly while each Task's unsent message draft is preserved

### Requirement: Thread loading and empty states
When Task detail is loading with no cached data, the Thread tab SHALL show a loading message. When loading completes with no messages, cards, or worker events, it SHALL show an empty-thread note.

#### Scenario: Loading and empty Thread states
- **WHEN** Task detail is loading with no cached data
- **THEN** the Thread tab shows a loading message, and if loading completes with no messages, cards, or worker events it shows an empty-thread note

### Requirement: Task brief and active blockers in Thread
The Thread tab SHALL display the Task brief rendered as Markdown with Copy Markdown, along with any active wait or blocked-prerequisite notice and active conflict-markers summary. Once the worker has started, a long brief is folded to a few lines and the tab opens at the newest step.

#### Scenario: Viewing a blocked Task's brief
- **WHEN** a Task is waiting on a blocked prerequisite
- **THEN** the Thread tab shows the Task brief as Markdown with Copy Markdown alongside the blocked-prerequisite notice

#### Scenario: Looking in while it works
- **WHEN** the person opens a Task that has been running for three minutes
- **THEN** its newest steps are in view without scrolling, and the brief can be unfolded

### Requirement: Task messages and history cards in Thread
The Thread tab SHALL display durable Task messages with their delivery state—coordinator messages as Markdown with Copy Markdown, and person messages with literal prose and styled code blocks—alongside Task history cards where settled or superseded cards stay inert.

#### Scenario: Settled card in Task Thread
- **WHEN** an earlier approval or question card in the Task Thread has been settled or superseded
- **THEN** the card remains visible in history without active controls

### Requirement: Worker session timeline in Thread tab
The Thread tab SHALL render the worker's session timeline—collapsible subagent blocks, plan checklist, streaming or completed Markdown replies, collapsible thoughts, localized tool calls with file locations and collapsible output, status notices, errors with quota hints, and abnormal turn ends—while omitting duplicate user messages and approval events already shown as cards.

#### Scenario: Tool calls localized in Chinese
- **WHEN** the interface language is Chinese and a worker session emits a tool call with output
- **THEN** the tool status badge and collapsible Output label render in Chinese

### Requirement: Direct Task messaging and draft preservation
When a Task is queued, working, waiting, reviewing, ready, or interrupted and no host check is running, the Thread tab SHALL provide a message box that preserves unsent drafts per Task across closing and reopening the panel.

#### Scenario: Preserving a draft across panel close
- **WHEN** the person types an unsent draft in a Task's Thread tab, closes the panel, and reopens that Task
- **THEN** the unsent draft remains in the Task message box

### Requirement: Direct message warnings and approval nudge
The Task message box SHALL warn when messaging a Ready or Reviewing Task will clear the current candidate, and SHALL nudge the person toward a pending approval card when they submit a short affirmative reply.

#### Scenario: Messaging a Ready Task
- **WHEN** the person opens the Thread tab of a Ready Task
- **THEN** the message box is visible with a note warning that sending a follow-up clears the Ready candidate

### Requirement: Retrying failed direct Task messages
When sending a direct Task message fails with a retryable error, the Thread tab SHALL show an error banner with a Retry button and keep the person's draft in the input.

#### Scenario: Direct message fails to send
- **WHEN** sending a Task message fails with a retryable error
- **THEN** the panel shows the error banner with a Retry button and keeps the person's draft in the input

### Requirement: Task Diff tab
The Diff tab SHALL list the changed files with their added and removed lines, and show each file's patch in its own section with distinct styling for hunks, additions, deletions and context. Clicking a file goes to its section. Lock files and the Board file come last and start folded. Long lines wrap. The panel can be widened for reading. Without a patch it shows an empty notice.

#### Scenario: Task with no diff yet
- **WHEN** the person opens the Diff tab on a queued or newly started Task that has no patch yet
- **THEN** the Diff tab displays an empty-diff notice

#### Scenario: Small change with a large lock file
- **WHEN** a Task changes three lines of code and 400 lines of a lock file
- **THEN** the code is visible first and the lock file is one folded line with its counts

### Requirement: Conflict-markers evidence in Checks tab
When active conflict markers are reported on a Task, the Checks tab SHALL display conflict-markers evidence listing up to five affected file paths plus an overflow count for any remaining files.

#### Scenario: Viewing conflict markers across many files
- **WHEN** conflict markers are reported in more than five files
- **THEN** the Checks tab lists the first five paths and an overflow count for the rest

### Requirement: Confined check evidence in Checks tab
The Checks tab SHALL display confined check details—outcome, failure kind, pass/fail/skip counts, dependency setup evidence, command, working directory, exit code, timeout, finish time, diff flag chips, and diagnostic output—or an empty notice when no check evidence exists.

#### Scenario: Viewing failed check evidence
- **WHEN** a confined integration check fails with test counts and dependency setup details
- **THEN** the Checks tab shows the failure kind badge, pass/fail/skip counts, setup outcome and command, and diagnostic output

### Requirement: Revert falsification evidence in Checks tab
When revert falsification ran for a Task, the Checks tab SHALL show its outcome, a reference-only label, Task-scoped case verdicts, and a collapsible full case list. When it is off or was skipped, nothing is shown.

#### Scenario: Inspecting revert falsification results
- **WHEN** a Task has revert falsification results
- **THEN** the Checks tab displays the outcome, reference-only label, Task-scoped case verdicts, and a toggle to expand the full case list

#### Scenario: Turned off
- **WHEN** automatic falsification is off
- **THEN** the Checks tab has no section for it

### Requirement: Starting a host check with confirmation
When a Ready Task has partial confined checks and no host check is running, the Checks tab SHALL offer "Run full check on host" behind an inline confirmation tied to that candidate showing its short revision, diff flags, and a "Review diff" link.

#### Scenario: Starting a host check on a partial candidate
- **WHEN** the person clicks "Run full check on host" on a Ready Task with partial confined checks
- **THEN** an inline confirmation box shows the short candidate revision, diff flags, and a "Review diff" button, and starts the host check only after confirming

### Requirement: Host check progress and result
While a host check is running on a Task, the Checks tab SHALL display a running host-check card and hide the trigger button. Once finished, it SHALL show the host check outcome and note whether a passing run waives partial-check confirmation.

#### Scenario: Host check is running
- **WHEN** a host check is running on the Task
- **THEN** the Checks tab displays a running host-check card and hides the trigger button until the run finishes

### Requirement: Merge tab candidate summary
The Merge tab SHALL summarize the target branch, full candidate revision, confined and host check statuses, delivered person instruction count (linking to Thread), diff flags, diff stat, and any base-behind warning with Rebase & retest, or show a merged summary once landed.

#### Scenario: Inspecting a Ready candidate before merging
- **WHEN** the person opens the Merge tab of a Ready Task with delivered person instructions
- **THEN** the tab shows the target branch, candidate revision, check statuses, diff summary, and a delivered instruction count linking to Thread

### Requirement: Merge refusal notice in Merge tab
When Merge is refused for the current candidate, the Merge tab SHALL display the localized refusal reason (with up to five blocking paths and any remaining count) and clear it once a new Merge starts, the candidate changes, or the Task merges.

#### Scenario: Merge refused by overlapping local changes
- **WHEN** Merge is refused for the current candidate
- **THEN** the Merge tab displays the localized refusal reason and clears it once a new Merge starts, the candidate changes, or the Task merges

### Requirement: Merge rebuild notice in Merge tab
When Merge triggers a rebuild because the target branch moved, the Merge tab SHALL show the localized rebuilding notice and disable Merge until a fresh Ready candidate arrives.

#### Scenario: Target branch moved during Merge
- **WHEN** Merge triggers a rebuild because the target branch moved
- **THEN** the Merge tab shows the localized rebuilding notice and disables Merge until a fresh Ready candidate arrives

### Requirement: Merging with candidate confirmations
The Merge tab SHALL allow Merge on Ready and Reviewing Tasks when no host check is running, requiring inline confirmations tied to that candidate for failed or unavailable acceptance, unavailable checks, partial checks (unless waived by a passing host check on that same candidate), and unreviewed Reviewing candidates.

#### Scenario: Merging during coordinator review
- **WHEN** the person opens the Merge tab of a Reviewing Task and clicks Merge
- **THEN** an inline confirmation explains that coordinator review has not finished for that candidate and merges only after confirmation

### Requirement: Chained Merge confirmations
When multiple Merge confirmations are required for the same candidate, confirming one prompt SHALL carry earlier confirmations forward into the next prompt rather than asking again, and pending confirmations SHALL clear if the candidate changes.

#### Scenario: Multiple confirmations for one candidate
- **WHEN** a candidate requires both partial-check confirmation and failed-acceptance confirmation
- **THEN** confirming the first carries it into the second prompt for that candidate without repeating the first prompt

### Requirement: Older binding on a candidate
When the server reports that a Ready candidate was checked with an older binding, the Ready card and the Task panel's check evidence SHALL say "Checked with frozen binding (rev N)". The note does not block Merge or ask for confirmation.

#### Scenario: Ready Task with an older binding
- **WHEN** a Task is Ready with a candidate checked against the binding of revision 4
- **THEN** its card and panel show the note and Merge works as before

### Requirement: Review waiting for a usage limit
While a Task in review waits for the coordinator's usage limit to reset, the Task panel, the sidebar, its row in the conversation and the Board SHALL say so with the reset time instead of showing a running review. An unresolved coordinator approval or a refused merge is shown first. Lists and labels give the wait and the time in short form, so that the time stays visible.

#### Scenario: Limit with a reset time
- **WHEN** a Task is in review and the coordinator reports a quota error that resets at 14:20
- **THEN** the Task says that its review waits for the usage limit until 14:20, without a running animation

### Requirement: Output without control codes
The interface SHALL show command output, check output, failure messages and commands without terminal control codes and keep their text and line breaks. Text that only looks like such a code stays.

#### Scenario: Coloured test output
- **WHEN** a failed check's output contains terminal colours
- **THEN** the Thread and Checks tabs show the plain text

### Requirement: Long commands in the Thread tab
A command in the Thread tab that spans more than two visual lines SHALL start collapsed behind a two-line preview with the number of hidden lines and a toggle, as on approval cards.

#### Scenario: Very long command
- **WHEN** a worker ran a command of forty lines
- **THEN** the thread shows two lines and the number of hidden lines, and the toggle shows the rest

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

### Requirement: Note before Merge in the Merge tab
The Merge tab SHALL show the coordinator's note above the Merge button.

#### Scenario: Backup
- **WHEN** a Ready Task carries a note to back up a file
- **THEN** the Merge tab shows it

### Requirement: Task on top of another
The panel of a Task that builds on unmerged work SHALL name and link the Task below, show this Task's diff alone by default, and offer the diff of the whole line. Its Merge tab explains what has to merge first.

#### Scenario: Switching the diff
- **WHEN** the person opens the diff of #3, which builds on #2, and chooses the whole line
- **THEN** it shows the changes of both against the branch, and says so

### Requirement: Diff while the worker writes
The Diff tab of a running Task SHALL show the files changed so far, say that the worker is still writing, and keep up without losing the place where the person reads.

#### Scenario: Two minutes in
- **WHEN** the worker has written ten files and isn't finished
- **THEN** the tab lists the ten files with their lines and says that this isn't the final state

### Requirement: Messages at their place in the Thread
The Thread SHALL show messages to a Task among its worker's steps in order of time.

#### Scenario: Message to a Ready Task
- **WHEN** the person sends a Ready Task a change from its panel
- **THEN** the message is at once the newest entry, and the steps it causes follow below it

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

### Requirement: Skipped tests by name
Where the interface asks the person to confirm skipped tests, and in the Checks tab, it SHALL list them by name, new ones apart from those the target skips too.

#### Scenario: Known skips
- **WHEN** a Ready Task skips 31 tests as the target does
- **THEN** it reads as passed with 31 skipped as on the target, and the list opens on demand
