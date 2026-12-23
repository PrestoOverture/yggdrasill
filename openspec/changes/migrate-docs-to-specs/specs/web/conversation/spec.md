# Spec Delta

## Purpose

Defines what the person sees and interacts with in the project conversation: transcript messages and Markdown rendering, live Task rows, the pending-decisions tray, the live bar with Stop, approval controls, and the composer with routing guards.

## ADDED Requirements

### Requirement: Empty, no-coordinator, and coordinator-status states
When no coordinator is configured, the conversation SHALL display a single-line prompt with an "Open agent settings" button and disable the composer with that reason. When a configured coordinator is closed or interrupted, the conversation SHALL show a status note that the next message starts it; on a quota error it SHALL display an alert banner with localized guidance and a button to open Profiles settings.

#### Scenario: Project opened with no coordinator
- **WHEN** the person opens a project whose coordinator is unset
- **THEN** the conversation displays a prompt with an "Open agent settings" button and disables the composer input and Send button

#### Scenario: Coordinator hits a quota error
- **WHEN** the coordinator status is `error` with a quota error payload
- **THEN** the conversation shows an error banner with the localized model-change hint and a button that opens Settings → Profiles

### Requirement: Transcript pagination
When older conversation entries exist before the loaded page, the transcript SHALL offer a "Load earlier" button with loading and error feedback.

#### Scenario: Loading an earlier transcript page fails
- **WHEN** the person clicks "Load earlier" and the request fails
- **THEN** the error message appears beside the control and the button remains available to retry

### Requirement: Person and coordinator message rendering
Person messages SHALL render ordinary prose literally while styling inline code spans and triple-backtick fenced blocks. Coordinator replies SHALL render allowlisted Markdown (headings, emphasis, strikethrough, nested and read-only task lists, blockquotes, rules, code blocks, scrollable tables, inert `[Image: alt]` text, and escaped raw HTML), falling back to verbatim text above 65,536 UTF-16 code units. Completed coordinator replies SHALL offer Copy Markdown.

#### Scenario: Streaming reply while connected vs disconnected
- **WHEN** a coordinator message has status `streaming`
- **THEN** it shows an animated caret and inert links while connected, and replaces the caret with a disconnected label when offline

#### Scenario: External links and untrusted markup
- **WHEN** a completed coordinator reply contains raw HTML, an image, an external `https://` link, and a `http://localhost` link
- **THEN** raw HTML renders as literal text, the image renders as inert `[Image: alt]` text, the external link opens in a new tab showing its host in its tooltip, and the local link stays inert text

### Requirement: Board anchor chips in composer and transcript
Anchors attached from the Board SHALL appear in the composer as removable chips showing their label and Board revision, and SHALL be sent structurally with the message. Sent messages SHALL display their anchors, navigating back to the matching feature or sample on the Board when present and showing non-navigable historical chips when the target is absent.

#### Scenario: Removing a composer anchor
- **WHEN** the person clicks the remove button on an attached anchor chip in the composer
- **THEN** that anchor chip is removed before the message is sent

#### Scenario: Clicking a historical anchor on a message
- **WHEN** the person clicks an anchor chip on a sent message whose feature still exists on the Board
- **THEN** the app switches to Board view focused on that feature or sample

### Requirement: Single live Task row per Task
Each Task SHALL render as one live row at its creation point in the conversation rather than separate lifecycle cards, showing its worker mark, status icon, Task title (adding `#n` when titles collide), localized phase or status, live elapsed timer (or relative completion time once finished), `Attempt N` only when greater than 1, and a Merge button when Ready. Clicking a Task row SHALL open its Task panel.

#### Scenario: Merging from a Ready Task row
- **WHEN** a Ready Task row's Merge button is clicked and the candidate requires a confirmation (partial checks, unavailable checks, or failed acceptance)
- **THEN** an inline confirmation box bound to that candidate SHA appears beneath the row before submitting Merge

#### Scenario: Merge refused or rebuilding on a Task row
- **WHEN** Merge is refused for the current candidate or triggers a moved-target rebuild
- **THEN** the Task row displays the localized refusal or rebuild notice beneath it and clears it when the candidate changes or merges

#### Scenario: Reviewing Task blocked on a coordinator approval
- **WHEN** a Reviewing Task is waiting on a pending coordinator approval
- **THEN** the Task row shows a "Show approval" button that jumps to and focuses that approval card

### Requirement: Inline routed chips and reassignment
A routed message SHALL appear as a quiet `→ title` chip beneath its originating user message (or standalone if that message is on an unloaded page). While the delivery is `queued`, the chip SHALL offer a Reassign control allowing the person to redirect it to the coordinator (for person-authored routes) or another eligible Task.

#### Scenario: Reassigning a queued Task message to the coordinator
- **WHEN** the person opens Reassign on a queued person-authored route chip, selects Coordinator, and confirms
- **THEN** the message is redirected to the coordinator and the chip updates to show `→ Coordinator`

### Requirement: Collapsed Q/A lines and transcript notices
Resolved or cancelled questions SHALL collapse in the transcript to a single muted Q/A line showing origin, question, and answer or status, absorbing the linked answer message so it is not shown twice. Project-level blocked-acceptance notices and Merge-refusal cards SHALL remain visible in the transcript, with a "Merged later" badge on earlier refusal cards after the Task merges.

#### Scenario: Answering a question card
- **WHEN** a pending question is answered
- **THEN** it disappears from the pending-decisions tray and appears in the transcript as one muted Q/A line

### Requirement: Live bar above the composer
Directly above the composer, the conversation SHALL display a live bar whenever the coordinator is active, project acceptance checks are running, active or ready Tasks exist, or the connection is down, and hide it when idle. It SHALL show coordinator activity (thinking, starting, awaiting approval, or tool kind), acceptance check progress with elapsed time, and working / needs-you / ready counts.

#### Scenario: Disconnected live bar
- **WHEN** the WebSocket connection drops while the conversation is open
- **THEN** the live bar stops animating, hides the Stop button, and displays "Reconnecting · last known state"

#### Scenario: Project acceptance check running
- **WHEN** an unattached acceptance baseline or revision check is in progress
- **THEN** the live bar shows its localized phase and elapsed time without exposing private package details

### Requirement: Stopping an active coordinator turn
While a cancellable coordinator turn is active and connected, the live bar SHALL display a Stop button. Clicking Stop SHALL request cancellation for that turn and display a dismissible summary of continuing working Tasks and running acceptance checks (or an already-stopped notice on HTTP 409).

#### Scenario: Stopping an active coordinator turn
- **WHEN** the person clicks Stop in the live bar while a coordinator turn is running
- **THEN** the app requests stop for that turn and displays a dismissible notice summarizing any working Tasks and running acceptance checks that continue

### Requirement: Pending decisions tray
Directly above the live bar, the conversation SHALL display a tray holding every unresolved approval and question card (for both Tasks and the coordinator) in oldest-first order, expanding the oldest card and collapsing additional pending decisions behind a count toggle. Clicking a Task origin SHALL open that Task; resolving a decision SHALL remove it from the tray, and while disconnected the tray's resolution controls SHALL be disabled.

#### Scenario: Multiple pending decisions
- **WHEN** three decisions are pending across Tasks and the coordinator
- **THEN** the tray shows the oldest decision inline and a toggle button indicating two more decisions that expands or collapses the remaining cards

#### Scenario: Jumping to a hidden decision in the tray
- **WHEN** the person activates "Show approval" for a card currently collapsed in the tray
- **THEN** the app expands the tray, closes any narrow modal right drawer blocking it, and scrolls to and focuses the approval card

### Requirement: Approval command preview and context
Pending approval cards across the tray, Task panel, and Board rail SHALL display origin, optional agent purpose when distinct from the command, optional checkout-touch warning, optional tool-kind badge, and the redacted command. Commands exceeding two visual lines SHALL start collapsed behind a two-line preview with a Show/Hide toggle without disabling the option buttons.

#### Scenario: Long approval command toggled
- **WHEN** a pending or resolved approval command spans more than two visual lines
- **THEN** the card starts collapsed with a hidden-lines count and toggles between the preview and full command when the person clicks Show/Hide full command

### Requirement: Approval option ordering and confirmation
Approval options SHALL place one-time options before always options, localize generic option wording while preserving specific scope text, and require an inline confirmation step displaying the complete option text before sending a shortened `allow_always` option.

#### Scenario: Shortened always-allow option clicked
- **WHEN** the person clicks an `allow_always` option whose label was shortened with an ellipsis
- **THEN** the card displays an inline confirmation showing the complete option text and sends the approval only after the person confirms

### Requirement: Composer submission and leading Task routing chip
The composer SHALL send on Enter (unless Shift is held or IME composition is active) or Send click. When the draft starts with a leading `#n` Task address, a destination chip above the input SHALL name that Task (with a reset warning for Ready or Reviewing Tasks or a not-found note) and offer a toggle to send to the coordinator instead.

#### Scenario: Leading Task address on a Ready Task
- **WHEN** the person types `#2 adjust copy` while Task #2 is Ready
- **THEN** the destination chip shows `→ #2 · <title>` with a warning that messaging it resets Ready, plus a button to switch the destination to Coordinator

### Requirement: Composer closed-Task fallback and affirmative approval guard
Submitting a leading `#n` address for a closed or unavailable Task (locally or on HTTP 409) SHALL keep the draft and offer sending verbatim to the coordinator or continuing to edit. Submitting a short affirmative reply while an approval is pending SHALL nudge the person to the approval card with options to jump to the card, send as text anyway, or dismiss.

#### Scenario: Addressing a closed Task
- **WHEN** the person submits `#1 follow up` for a merged, failed, cancelled, or discarded Task
- **THEN** the composer displays a banner offering "Send to Coordinator instead" and "Keep editing" without discarding the draft

#### Scenario: Typing "yes" while an approval is pending
- **WHEN** an approval card is unresolved and the person submits `yes` without choosing Coordinator override
- **THEN** the composer shows a nudge banner pointing to the pending approval card with buttons to jump to the card, send as text anyway, or dismiss
