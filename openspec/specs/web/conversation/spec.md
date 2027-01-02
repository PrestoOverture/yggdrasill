# web/conversation Specification

## Purpose

Defines what the person sees and interacts with in the project conversation: transcript messages and Markdown rendering, live Task rows, the pending-decisions tray, the live bar with Stop, approval controls, and the composer with routing guards.

## Requirements

### Requirement: No-coordinator prompt
When no coordinator is configured for the project, the conversation SHALL display a single-line prompt with an "Open agent settings" button and disable the composer with that reason.

#### Scenario: Project opened with no coordinator
- **WHEN** the person opens a project whose coordinator is unset
- **THEN** the conversation displays a prompt with an "Open agent settings" button and disables the composer input and Send button

### Requirement: Inactive coordinator status note
When a configured coordinator is closed or interrupted, the conversation SHALL show a status note explaining that the next message starts it. When a message is already waiting, the note says so instead and offers to start the coordinator now.

#### Scenario: Coordinator is closed after restart
- **WHEN** the person opens a project whose configured coordinator is closed or interrupted
- **THEN** the conversation displays a status note explaining that sending a message will start the coordinator

#### Scenario: Message already waiting
- **WHEN** the person corrects the coordinator's model after a failed start
- **THEN** the note says that a message is waiting, and one click starts the coordinator with it

### Requirement: Coordinator quota error banner
When the coordinator fails due to a quota limit, the conversation SHALL display an alert banner with localized guidance to choose another agent or model and a button that opens the project's settings under Agents, where that is done. The banner says when the limit resets, or else since when it was reached. It goes away by itself when the server ends the error.

#### Scenario: Coordinator hits a quota error
- **WHEN** the coordinator ends in a quota error
- **THEN** the conversation shows an alert banner with that hint and a button that opens Settings → Agents for this project

#### Scenario: Reset time passes
- **WHEN** the shown reset time passes while the conversation is open
- **THEN** the banner disappears without a reload

### Requirement: Transcript pagination
When older conversation entries exist before the loaded page, the transcript SHALL offer a "Load earlier" button with loading and error feedback.

#### Scenario: Loading an earlier transcript page fails
- **WHEN** the person clicks "Load earlier" and the request fails
- **THEN** the error message appears beside the control and the button remains available to retry

### Requirement: Person message formatting
Person messages in the transcript SHALL render ordinary prose literally while styling inline code spans and triple-backtick fenced code blocks.

#### Scenario: Person sends prose with code
- **WHEN** the person sends a message containing ordinary prose, an inline code span, and a fenced code block
- **THEN** the code span and fenced block render as styled code while the surrounding prose stays literal

### Requirement: Coordinator Markdown rendering
Coordinator replies SHALL render allowlisted Markdown (headings, emphasis, strikethrough, nested and read-only task lists, blockquotes, rules, code blocks, scrollable tables, inert `[Image: alt]` text, and escaped raw HTML), falling back to verbatim text above 65,536 characters. External links SHALL open in a new tab showing their host in the tooltip, while local links stay inert text.

#### Scenario: External links and untrusted markup
- **WHEN** a completed coordinator reply contains raw HTML, an image, an external `https://` link, and a `http://localhost` link
- **THEN** raw HTML renders as literal text, the image renders as inert `[Image: alt]` text, the external link opens in a new tab showing its host in its tooltip, and the local link stays inert text

### Requirement: Streaming coordinator replies
While a coordinator reply is streaming, it SHALL show an animated caret and keep links inert while connected, and replace the caret with a disconnected label when offline.

#### Scenario: Streaming reply while connected vs disconnected
- **WHEN** a coordinator reply is still streaming
- **THEN** it shows an animated caret and inert links while connected, and replaces the caret with a disconnected label when offline

### Requirement: Copying coordinator replies
Completed coordinator replies SHALL offer a Copy Markdown button.

#### Scenario: Copying a completed reply
- **WHEN** a coordinator reply has finished
- **THEN** a Copy Markdown control appears on the reply so the person can copy its Markdown text

### Requirement: Composer Board anchor chips
Anchors attached from the Board SHALL appear in the composer as removable chips showing their label and Board revision, and SHALL be sent structurally with the message.

#### Scenario: Removing a composer anchor
- **WHEN** the person clicks the remove button on an attached anchor chip in the composer
- **THEN** that anchor chip is removed before the message is sent

### Requirement: Transcript Board anchor links
Sent messages SHALL display their attached Board anchor chips, navigating back to the matching feature or sample on the Board when present and showing non-navigable historical chips when the target is absent.

#### Scenario: Clicking a historical anchor on a message
- **WHEN** the person clicks an anchor chip on a sent message whose feature still exists on the Board
- **THEN** the app switches to Board view focused on that feature or sample

### Requirement: Live Task row in transcript
Each Task SHALL render as one live row at its creation point in the conversation rather than separate lifecycle cards, showing its worker mark, status icon, title (adding `#n` when titles collide), localized phase or status, live elapsed timer (or relative completion time once finished), and `Attempt N` only when greater than 1. Clicking the row SHALL open its Task panel.

#### Scenario: Opening a Task from the transcript
- **WHEN** the person clicks a Task row in the conversation
- **THEN** the Task panel opens for that Task

### Requirement: Merging from a Ready Task row
A Ready Task row in the conversation SHALL show a Merge button. When merging requires confirmation (partial checks, unavailable checks, or failed acceptance), clicking Merge SHALL display an inline confirmation tied to that candidate beneath the row before submitting.

#### Scenario: Merging from a Ready Task row
- **WHEN** a Ready Task row's Merge button is clicked and the candidate requires a confirmation
- **THEN** an inline confirmation box for that candidate appears beneath the row before submitting Merge

### Requirement: Merge refusal and rebuild notices on a Task row
When Merge is refused for the current candidate or triggers a rebuild because the target branch moved, the Task row SHALL display the localized refusal or rebuild notice beneath it and clear it once the candidate changes or merges.

#### Scenario: Merge refused or rebuilding on a Task row
- **WHEN** Merge is refused for the current candidate or triggers a moved-target rebuild
- **THEN** the Task row displays the localized refusal or rebuild notice beneath it and clears it when the candidate changes or merges

### Requirement: Jumping to a blocking review approval from a Task row
When a Reviewing Task is waiting on a pending coordinator approval, its Task row SHALL show a "Show approval" button that jumps to and focuses that approval card.

#### Scenario: Reviewing Task blocked on a coordinator approval
- **WHEN** a Reviewing Task is waiting on a pending coordinator approval
- **THEN** the Task row shows a "Show approval" button that jumps to and focuses that approval card

### Requirement: Inline routed message chips
A routed message SHALL appear as a quiet `→ title` chip beneath its originating message, one for each Task it went to, or standalone when that message is on an earlier unloaded page.

#### Scenario: Message routed to a Task
- **WHEN** a message is routed to a Task
- **THEN** a quiet `→ title` chip appears beneath its originating message

#### Scenario: Message for two Tasks
- **WHEN** the coordinator passes one message on to #4 and #5
- **THEN** both are named beneath it

### Requirement: Reassigning a queued routed message
While a routed message is still queued for delivery, its chip SHALL offer a Reassign control allowing the person to redirect it to the coordinator (for person-authored routes) or another eligible Task.

#### Scenario: Reassigning a queued Task message to the coordinator
- **WHEN** the person opens Reassign on a queued person-authored route chip, selects Coordinator, and confirms
- **THEN** the message is redirected to the coordinator and the chip updates to show `→ Coordinator`

### Requirement: Collapsed resolved questions
Resolved or cancelled questions SHALL collapse in the transcript to a muted Q/A entry with the origin, the question's first line and the answer or status, absorbing the linked answer message so it is not shown twice. A click shows the whole question in its own formatting.

#### Scenario: Answering a question card
- **WHEN** a pending question is answered
- **THEN** it disappears from the pending-decisions tray and appears in the transcript as one muted Q/A entry

#### Scenario: Long proposal
- **WHEN** the answered card held a plan of twenty lines
- **THEN** the transcript shows its first line and the answer, and the plan only after a click

### Requirement: Transcript acceptance and Merge-refusal notices
Project-level blocked-acceptance notices and Merge-refusal cards SHALL remain visible in the transcript, and earlier refusal cards SHALL show a "Merged later" badge once the Task merges.

#### Scenario: Earlier refusal card after Merge
- **WHEN** a Task merges after an earlier Merge refusal
- **THEN** the earlier refusal card stays in the transcript with a "Merged later" badge

### Requirement: Live bar activity summary
Directly above the composer, the conversation SHALL display a live bar whenever the coordinator is active, project acceptance checks are running, active or ready Tasks exist, or the connection is down, and hide it when idle. It SHALL show coordinator activity, a line with the present activity for each of up to three running Tasks, and counts for working, needs-you, and ready Tasks. A click on such a line opens the Task.

#### Scenario: Live bar hidden when idle
- **WHEN** the coordinator is idle, no acceptance checks are running, no active or ready Tasks exist, and the connection is up
- **THEN** the live bar is hidden

#### Scenario: Row out of view
- **WHEN** #4 works, its row has scrolled out of view and the coordinator is idle
- **THEN** the bar says what #4 does, how many files it changed and for how long it has been working

### Requirement: Live bar acceptance check progress
When an unattached project acceptance baseline or revision check is running, the live bar SHALL show its localized phase and elapsed time without exposing private package details.

#### Scenario: Project acceptance check running
- **WHEN** an unattached acceptance baseline or revision check is in progress
- **THEN** the live bar shows its localized phase and elapsed time without exposing private package details

### Requirement: Live bar disconnected state
When the live connection drops while the conversation is open, the live bar SHALL stop animating, hide the Stop button, and display "Reconnecting · last known state".

#### Scenario: Disconnected live bar
- **WHEN** the live connection drops while the conversation is open
- **THEN** the live bar stops animating, hides the Stop button, and displays "Reconnecting · last known state"

### Requirement: Stopping an active coordinator turn
While a cancellable coordinator turn is active and connected, the live bar SHALL display a Stop button. Clicking Stop SHALL request cancellation for that turn and display a dismissible summary of continuing working Tasks and running acceptance checks, or an already-stopped notice if the turn has already ended.

#### Scenario: Stopping an active coordinator turn
- **WHEN** the person clicks Stop in the live bar while a coordinator turn is running
- **THEN** the app requests stop for that turn and displays a dismissible notice summarizing any working Tasks and running acceptance checks that continue

### Requirement: Pending decisions tray
Directly above the live bar, the conversation SHALL display a tray with every unresolved approval and question card, oldest first, expanding the oldest and collapsing the rest behind a count toggle. Below them, each Ready Task has one line with its title and Merge button. Clicking a Task origin or title SHALL open that Task, a settled entry leaves, and controls SHALL be disabled while disconnected.

#### Scenario: Multiple pending decisions
- **WHEN** three decisions are pending across Tasks and the coordinator
- **THEN** the tray shows the oldest decision inline and a toggle button indicating two more decisions that expands or collapses the remaining cards

#### Scenario: Ready Task far up
- **WHEN** a Task created long ago becomes Ready
- **THEN** the person can merge it from the tray without scrolling, with the same confirmations as on its row

### Requirement: Jumping to a pending decision
Activating "Show approval" for a pending approval card SHALL expand the tray if the card is collapsed, close any narrow modal right drawer blocking it, and scroll to and focus the approval card.

#### Scenario: Jumping to a hidden decision in the tray
- **WHEN** the person activates "Show approval" for a card currently collapsed in the tray
- **THEN** the app expands the tray, closes any narrow modal right drawer blocking it, and scrolls to and focuses the approval card

### Requirement: Approval card context
Pending approval cards across the tray, Task panel, and Board rail SHALL display the origin, an optional agent purpose when distinct from the command, an optional checkout-touch warning, an optional tool-kind badge, and the redacted command.

#### Scenario: Approval with purpose and checkout warning
- **WHEN** a pending approval includes a distinct agent purpose and touches the project checkout
- **THEN** the approval card shows the purpose line, the checkout warning, and the redacted command

### Requirement: Collapsible long approval commands
Approval commands spanning more than two visual lines SHALL start collapsed behind a two-line preview showing a hidden-lines count and a Show/Hide full command toggle, without disabling the option buttons.

#### Scenario: Long approval command toggled
- **WHEN** a pending or resolved approval command spans more than two visual lines
- **THEN** the card starts collapsed with a hidden-lines count and toggles between the preview and full command when the person clicks Show/Hide full command

### Requirement: Approval option order and labels
Approval options SHALL list one-time options before always-allow options and localize generic option wording while preserving specific scope text.

#### Scenario: Ordering approval options
- **WHEN** an approval presents both an always-allow option and a one-time option
- **THEN** the one-time option appears before the always-allow option with localized generic wording and preserved scope text

### Requirement: Confirming shortened always-allow options
Clicking an always-allow option whose label was shortened with an ellipsis SHALL show an inline confirmation displaying the complete option text and submit the decision only after the person confirms.

#### Scenario: Shortened always-allow option clicked
- **WHEN** the person clicks an always-allow option whose label was shortened with an ellipsis
- **THEN** the card displays an inline confirmation showing the complete option text and sends the approval only after the person confirms

### Requirement: Submitting a message from the composer
The composer SHALL send on Enter (unless Shift is held or text composition is active) or on Send click.

#### Scenario: Pressing Enter vs Shift+Enter
- **WHEN** the person presses Enter with a non-empty draft outside text composition
- **THEN** the message is submitted, while Shift+Enter inserts a newline instead

### Requirement: Leading Task routing chip
When the composer draft starts with a leading `#n` Task address, a destination chip above the input SHALL name that Task (with a reset warning for Ready or Reviewing Tasks, or a not-found note) and offer a toggle to send to the coordinator instead.

#### Scenario: Leading Task address on a Ready Task
- **WHEN** the person types `#2 adjust copy` while Task #2 is Ready
- **THEN** the destination chip shows `→ #2 · <title>` with a warning that messaging it resets Ready, plus a button to switch the destination to Coordinator

### Requirement: Closed-Task routing fallback
Submitting a leading `#n` address for a closed or unavailable Task SHALL keep the draft and display a banner offering to send the message verbatim to the coordinator or continue editing.

#### Scenario: Addressing a closed Task
- **WHEN** the person submits `#1 follow up` for a merged, failed, cancelled, or discarded Task
- **THEN** the composer displays a banner offering "Send to Coordinator instead" and "Keep editing" without discarding the draft

### Requirement: Affirmative reply guard during pending approval
Submitting a short affirmative reply while an approval is pending (without choosing the coordinator override) SHALL nudge the person to the approval card with options to jump to the card, send as text anyway, or dismiss.

#### Scenario: Typing "yes" while an approval is pending
- **WHEN** an approval card is unresolved and the person submits `yes` without choosing Coordinator override
- **THEN** the composer shows a nudge banner pointing to the pending approval card with buttons to jump to the card, send as text anyway, or dismiss

### Requirement: Coordinator error notice
When the coordinator is in an error other than a quota error, the conversation SHALL show a notice that it isn't running, with the server's reason, how many messages wait, and a button that opens the agent settings. While messages wait, it and the quota banner also offer "Try again". The button is disabled while the start runs, and a refusal is shown in the notice.

#### Scenario: Unknown model
- **WHEN** a message can't be delivered because the agent refuses the model
- **THEN** the conversation says that the coordinator isn't running and why, and that the message is waiting

#### Scenario: Try again
- **WHEN** the person clicks "Try again" twice quickly
- **THEN** one start request is sent, and the notice goes away once the coordinator runs

### Requirement: Confirm and send
When a message is refused because the coordinator's configuration changed, the composer SHALL keep the draft and its anchors, say that the profile changed since this project last used it, and offer "Confirm and send" and the agent settings. Confirming selects the same coordinator again and sends the message once. A failure keeps the draft and shows the reason.

#### Scenario: Edited endpoint
- **WHEN** the person sends a message after the coordinator's profile got another endpoint and clicks "Confirm and send"
- **THEN** the message is sent once, and the coordinator starts with the new configuration

#### Scenario: Not now
- **WHEN** the person edits the draft instead of confirming
- **THEN** nothing is confirmed, and the next send is refused in the same way

### Requirement: Confirming an answer or redirect
When an answer to the coordinator's question, a Task confirmation or a redirect to the coordinator is refused because its configuration changed, the card SHALL keep what the person entered or chose, say why, and offer to confirm and send it. Confirming sends it once.

#### Scenario: Answer after an edited profile
- **WHEN** the person answers the coordinator's question after the profile changed and confirms
- **THEN** the answer is sent once and the question closes

### Requirement: Confirming from the error notice
When the coordinator isn't running because its configuration changed, the coordinator notice SHALL say so and offer "Confirm and start" in place of "Try again" while messages wait. While a refused draft offers "Confirm and send", the notice shows only the count, without a button of its own.

#### Scenario: Changed while messages wait
- **WHEN** a message waits and the profile changes before the coordinator starts
- **THEN** one click confirms the coordinator and delivers the message once

### Requirement: Task confirmation buttons
A question that asks whether to create another Task SHALL show Confirm and Decline buttons wherever its card appears, in place of typing the word.

#### Scenario: Confirming on the Board
- **WHEN** the person clicks Confirm on that card in the Board rail
- **THEN** the Task is created and the card settles

### Requirement: Merge that waits for a rebuild
While a clicked Merge waits for its rebuild, the Task row, the Task panel and the Board rail SHALL say that it merges by itself once the checks pass, and offer to take the click back. When it falls back to Ready, they give the reason.

#### Scenario: Main moved
- **WHEN** the person clicks Merge and the target has moved
- **THEN** the row says "Merges when checks pass" with a way to take it back, and asks for no second click

#### Scenario: Fallback
- **WHEN** the rebuilt checks skip cases
- **THEN** the row shows Merge again and why it didn't merge by itself

### Requirement: Waiting time
An open approval or question and a Ready Task SHALL show how long they have waited once that is at least a minute, in the tray, the Task panel and the Board rail, and keep it current.

#### Scenario: Coming back
- **WHEN** the person returns after 14 minutes and an approval came in one minute after they left
- **THEN** its card says that it has waited 13 minutes

### Requirement: Kept draft
A half-typed message SHALL survive a reload or a closed tab in the same browser, per project, with its Board anchors. Sending or clearing it removes it.

#### Scenario: Reload
- **WHEN** the person types half a message and reloads the page
- **THEN** the text is back in the composer and nothing was sent

### Requirement: Named changes before confirming
Wherever the app offers to confirm a changed coordinator, it SHALL say what changed in plain words, with variable names but no values. It shows up to three changes and then how many more there are. Without a list it says only that the profile changed. While a confirmation is needed, the conversation SHALL NOT say that the next message starts the coordinator.

#### Scenario: Two changes
- **WHEN** a message is refused after the service address and a key changed
- **THEN** the notice names both next to "Confirm and send"

### Requirement: Checks that run again after a Merge was taken back
A Task whose remembered Merge was taken back SHALL stay in the tray and the Board's "Ready to merge" group while only its checks run again. It says so and offers no Merge until it is Ready. It leaves both places when the checks fail or its worker starts again.

#### Scenario: Click taken back
- **WHEN** the person takes a waiting Merge back and the rebuild is still running
- **THEN** the Task stays in the tray and says that its checks run again, and Merge returns once they pass

### Requirement: Stopped messages and failure lines
The conversation SHALL say under a stopped message that it won't be answered. It shows a coordinator message marked as a failure as a muted error line, without the look or actions of a reply.

#### Scenario: Message after Stop
- **WHEN** the person stops the turn that was answering a message
- **THEN** that message says that it was stopped and won't be answered

#### Scenario: Failed turn
- **WHEN** a turn fails and its last message is the error text
- **THEN** the transcript shows one muted error line and no reply

### Requirement: Focus after coordinator actions
After Stop and after a start or confirmation from a notice, the keyboard focus SHALL be in the composer. The second click of a double click on such a button SHALL do nothing.

#### Scenario: Typing after Stop
- **WHEN** the person clicks Stop and types
- **THEN** the text goes into the composer

#### Scenario: Double click on a notice button
- **WHEN** the person double clicks "Start now" and the notice disappears after the first click
- **THEN** one start is sent and nothing under the pointer is clicked

### Requirement: Note before Merge in the conversation
A Ready Task's row SHALL show the coordinator's note next to Merge, in full.

#### Scenario: Backup
- **WHEN** a Ready Task carries a note to back up a file
- **THEN** the note is visible beside the Merge button

### Requirement: Newest message in view
When the person sends a message, or a message arrives while they are at the end of the conversation, the newest message SHALL be in view. If they have scrolled up, the conversation SHALL stay where it is. The bars at the bottom SHALL NOT cover any part of the conversation, also when they grow.

#### Scenario: Reply and Ready bar arrive together
- **WHEN** the person is at the end, and a reply and a Ready Task arrive
- **THEN** the whole reply can be read above the bar

#### Scenario: Reading further up
- **WHEN** the person has scrolled up and a reply arrives
- **THEN** the text they read doesn't move

### Requirement: Activity in the Task row
The row of a running Task SHALL say in one short text what its worker does now and how many files it changed, next to the elapsed time. When nothing was reported for a while it says what was finished last and how long ago.

#### Scenario: Worker runs a command
- **WHEN** the worker runs commands
- **THEN** the row says so in the interface language, without showing the command

#### Scenario: Worker silent for forty seconds
- **WHEN** the last finished step was an edit forty seconds ago and twelve files are changed
- **THEN** the row says that it is thinking, twelve files changed, last step 40 s ago

### Requirement: Commit subject before a one-click Merge
Where a Ready Task can be merged with one click, the subject of its commit SHALL be readable next to the button, with a way to its edit. It SHALL NOT add a click to the Merge.

#### Scenario: Merging from the list
- **WHEN** a Task is Ready in the conversation's list
- **THEN** its commit subject is shown there and Merge still takes one click

### Requirement: Waiting for another Task
A Task that waits for another SHALL say in the interface's language what it waits for: that the other is Ready, that it has merged, or that it changed and is checked again. A full line says so.

#### Scenario: Chinese interface
- **WHEN** #2 waits for #1 to be ready and the interface is Chinese
- **THEN** the sidebar, the row and the panel say so in Chinese

### Requirement: Merging a line from the conversation
Where a Ready Task offers Merge, a Task on top of others SHALL show "On top of #n" and "Merge #n first", and for a line that can be merged at once a button naming the first and last Task. Before the click the person can see every Task, commit subject and note it covers. If the line stops, the notice says what has merged.

#### Scenario: Morning after
- **WHEN** #2 to #5 are cleanly Ready in a line
- **THEN** one click on "Merge #2 to #5" merges all four

#### Scenario: Lower Task changes while the list is open
- **WHEN** #3 gets a message before the click
- **THEN** the button goes away and the click merges nothing

### Requirement: Coordinator's steps in the live bar
While the coordinator works, the live bar SHALL show what it does now, what it finished last in this turn, and for how long the turn has been running.

#### Scenario: After an answered question
- **WHEN** the person answered a question and the coordinator plans for two minutes
- **THEN** the bar shows the running time and, once the Board was changed, says so

### Requirement: Way to the diff next to Merge
Where a Ready Task can be merged, the person SHALL be able to open its diff with one click from the same place.

#### Scenario: Looking before merging
- **WHEN** the coordinator writes that the person can look at the changes first
- **THEN** the changes are one click away next to Merge, without opening the panel first

### Requirement: Line that is being merged
While a clicked line merges, its group SHALL say that it is being merged and how far it is, and give no reason why it can't be merged.

#### Scenario: Fourth of five
- **WHEN** three of five Tasks have merged and the fourth is merging
- **THEN** the group says so, and offers no button until the line has ended or stopped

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

### Requirement: Queued message
A message that waits behind a running turn SHALL say that the coordinator gets to it soon. The line goes away when the message is delivered.

#### Scenario: Second wish
- **WHEN** the person writes while the coordinator works
- **THEN** the message says that it is queued, and not that it waits for the end of the turn

### Requirement: Agreeing with one click
A question that carries a short answer SHALL show it as one button beside the reply field. A click sends it as the answer. With text in the field, only that text is sent.

#### Scenario: Recommended plan
- **WHEN** the person clicks the button
- **THEN** the card closes with that answer, as if it had been typed

### Requirement: Height of a question card
A question card SHALL grow with its text as far as the window allows, leaving the newest message, the reply field and the composer in view, before its text scrolls.

#### Scenario: Plan of sixteen lines
- **WHEN** a plan of sixteen lines arrives in a 1440×900 window
- **THEN** all of it is readable without scrolling inside the card

### Requirement: End of the stopped notice
The notice that the coordinator was stopped SHALL go away once a later message of the person has been answered.

#### Scenario: Next question
- **WHEN** the person stopped the coordinator, asked something else and got the reply
- **THEN** no "Stopped." stands above the composer

### Requirement: Lines of a collapsed command
A collapsed command SHALL offer to show all of it without claiming a line count, and to show less once expanded.

#### Scenario: Long first line
- **WHEN** a long command starts collapsed, including when its first line wraps
- **THEN** it offers to show all of it and shows no hidden-line count

### Requirement: Thinking or silent
While an agent thinks, the coordinator's bar and the row of a Task SHALL tell recent signs from silence. With a sign in the last moments the text says that it goes on. After a minute without any sign it says for how long nothing came. The last finished step may stand beside it, but its age alone SHALL NOT be the only thing that changes.

#### Scenario: Long thought
- **WHEN** the worker read a file two minutes ago and has sent thoughts since, the last three seconds ago
- **THEN** the row reads as still thinking with recent signs

#### Scenario: Nothing arrives
- **WHEN** no sign of any kind arrived for 80 seconds
- **THEN** the text says that nothing came for 1 minute

### Requirement: Stop stays in place
Stop SHALL keep its place in the live bar for the whole turn, whatever the text beside it says.

#### Scenario: Longer text
- **WHEN** the bar changes from "Thinking · 5 s" to a longer line
- **THEN** Stop is where it was

### Requirement: Declining a question
A question card SHALL have a quiet button that answers that the person doesn't want it now.

#### Scenario: Too large
- **WHEN** the person clicks it on a plan
- **THEN** the coordinator gets "Never mind, leave it." as the answer, and the card closes
