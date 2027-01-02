# web/board Specification

## Purpose

Defines how the web app displays and interacts with the Board: empty and drafting states, header controls and work-status filters, Tree and Relation Graph views, L0–L2 inspector rails, inline decision and Merge actions, and live scene refreshes.

## Requirements

### Requirement: Board loading, empty, and error states
The Board SHALL display distinct states while loading, when no Board file exists (explaining `.yggdrasill/board.json` with "Draft the board" and "Refresh"), when the Board has no features (offering "Draft the board"), and when loading fails (with Retry).

#### Scenario: Project has no Board file
- **WHEN** the person opens Board view for a project that has no Board file
- **THEN** the Board displays a no-board card explaining `.yggdrasill/board.json` with "Draft the board" and "Refresh" buttons

### Requirement: Drafting the Board
Clicking "Draft the board" SHALL send one line to the coordinator, without a dialog, and keep the person on the Board, which shows the coordinator's activity with Stop and fills as drafting progresses. Without a coordinator it SHALL open Settings → Agents instead. While the request waits or runs, the button says so.

#### Scenario: Starting a Board draft
- **WHEN** the person clicks "Draft the board" in a project with a coordinator
- **THEN** the conversation has one line that asks for it, and the Board shows the progress

#### Scenario: No coordinator
- **WHEN** the person clicks "Draft the board" in a project without a coordinator
- **THEN** Settings → Agents opens and no draft starts

### Requirement: Board breadcrumbs and Escape zoom-out
The Board header SHALL show navigation breadcrumbs (`Board › Branch › Feature › Sample`) with an `Esc ↑` hint when zoomed in. Pressing Escape with no dialog or input focused SHALL zoom out one level (`L2 → L1 → branch → L0`).

#### Scenario: Zooming out with Escape
- **WHEN** the person is viewing L2 (sample), L1 (feature), or a branch with no dialog or input focused and presses Escape
- **THEN** the Board zooms out one level (`L2 → L1 → branch → L0`)

### Requirement: Board view and lens toggles
The Board header SHALL provide a Tree ⇄ Graph view toggle and an All ⇄ Attention lens toggle. Switching between Tree and Graph SHALL preserve selection, lens, and rail level.

#### Scenario: Switching between Tree and Graph
- **WHEN** the person has a feature selected under the Attention lens and switches from Tree to Graph
- **THEN** the same feature selection, lens, and rail level remain active

### Requirement: Board header actions
The Board header SHALL display `Run tests` and `Mark as read`, and keep drafting the Board again in the More menu once there are features, disabling any unavailable action with a localized reason.

#### Scenario: Actions disabled while verification runs
- **WHEN** a Board test run or sample verification is active
- **THEN** the header indicates the active run and disables `Run tests` with a localized reason

### Requirement: Board header status summary
The Board header SHALL show the repository's short HEAD revision alongside the last test run summary or active test/verification status.

#### Scenario: Viewing active run status in the header
- **WHEN** a Board test run is in progress
- **THEN** the header displays the short HEAD revision and the active test run status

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

### Requirement: Tree map layout stability
In Tree view, the Board SHALL draw the trunk sentence above the map, connect trunk, branch, and feature nodes with weighted cubic curves, and keep the right rail docked at constant width across L0, branch, L1, and L2 so map coordinates and scale never move when changing level or lens.

#### Scenario: Opening L1 or L2 does not shift map coordinates
- **WHEN** the person selects a branch, feature, or sample in Tree view
- **THEN** only the right rail content changes and all trunk, branch, feature, and sample coordinates remain unchanged

### Requirement: Bounded feature node marks
Each feature node in Tree view SHALL display at most two lines of text plus one evidence mark, at most one work-status mark (pulsing only while executing and connected), and one needs-you glyph when a decision is pending.

#### Scenario: Feature node while working and disconnected
- **WHEN** a feature has an executing Task and the live connection drops
- **THEN** the feature node keeps its work-status mark without pulsing

### Requirement: Progressive sample reveal on Tree nodes
Per-sample twigs and sample dots in Tree view SHALL stay hidden passively and reveal on feature hover, focus, or selection. Revealed dots SHALL use distinct shapes per status and display a tooltip with sample text, status, and reason when hovered or focused.

#### Scenario: Hovering or selecting a feature reveals its samples
- **WHEN** the person hovers, focuses, or selects a feature node in Tree view
- **THEN** that feature's twigs and sample dots appear with status-specific shapes, and hovering or focusing a dot shows its sample text, status, and reason

### Requirement: Tree keyboard navigation
The Tree SHALL expose one roving Tab stop where Arrow, Home, and End keys move focus across the trunk, branches, features, and samples, and Enter or Space activates the focused node.

#### Scenario: Navigating the Tree by keyboard
- **WHEN** the person focuses the Tree and uses Arrow keys and Enter
- **THEN** focus moves across Tree nodes and Enter opens the focused node in the inspector rail

### Requirement: Moving features in Tree view
Features in Tree view SHALL be movable to empty gaps, next places, or swapped with occupied features by drag-and-drop or through the Move dialog (via the Move button or `M` shortcut). On a revision conflict, the Board SHALL show a conflict notice and refresh to the latest scene.

#### Scenario: Moving a feature via keyboard dialog
- **WHEN** the person presses `M` on a focused feature, navigates to an open gap or another feature with arrow keys, and presses Enter
- **THEN** the Board submits the move against the displayed Board revision and updates feature placement

#### Scenario: Concurrent edit during move
- **WHEN** moving a feature fails because the Board changed concurrently
- **THEN** the Board displays a conflict notice and refreshes to the latest scene

### Requirement: Relation Graph layout and edges
In Graph view, the Board SHALL render every live feature on its stable five-column lattice with an overview count summary and orthogonal rounded arrows pointing from each depended-on feature to the feature to check, using dashed lines for unverified relations.

#### Scenario: Unverified relation edge
- **WHEN** a Board includes an unverified relation between two features
- **THEN** Graph view draws a dashed directed arrow pointing toward the feature to check

### Requirement: Relation Graph edge inspection and keyboard navigation
In Graph view, Arrow, Home, and End keys SHALL move focus across feature nodes, and hovering an edge or pressing `R` on a focused node SHALL display that relation's explanatory sentence, with Left and Right arrows cycling incident edges and Escape returning focus to the node.

#### Scenario: Inspecting relations by keyboard in Graph view
- **WHEN** the person focuses a feature node in Graph view and presses `R`
- **THEN** keyboard focus moves onto an incident edge and displays that relation's explanatory sentence, with Left/Right arrows cycling edges and Escape returning to the node

### Requirement: Relation Graph empty-relations state
When a Board has features but no relations, Graph view SHALL still render all features on the lattice, show an empty-relations notice with `Draft board`, and disable `Re-arrange`.

#### Scenario: Graph has no relations
- **WHEN** the Board contains features but zero relations and the person switches to Graph view
- **THEN** all features still render on the lattice, the toolbar notes that no relations exist and offers `Draft board`, and `Re-arrange` is disabled

### Requirement: Re-arranging the Relation Graph
When relations exist in Graph view, clicking `Re-arrange` SHALL ask for confirmation before rearranging and SHALL prompt again if the Board changed concurrently.

#### Scenario: Confirming Graph re-arrange
- **WHEN** relations exist and the person clicks `Re-arrange`
- **THEN** the Board asks for confirmation before rearranging the Graph

### Requirement: L0 attention rail
At L0, the Board rail SHALL list attention items in priority order—failed samples, forced-Merge concerns, pending decisions rendered inline (each shown once even when affecting multiple features, with project-wide chips for unscoped decisions), active features, and changed features. When no approval, question or Ready Task waits, the rail SHALL say "No decisions pending" followed by the server's facts, and show the last-run summary.

#### Scenario: Multi-feature pending decision in L0
- **WHEN** a single pending approval or question affects two features
- **THEN** it appears once in the L0 rail with links to both features

#### Scenario: Problems without decisions
- **WHEN** one Task failed and nothing waits for the person
- **THEN** the rail says "No decisions pending" with the failed Task in the facts and does not say that nothing needs attention

### Requirement: L0 Ready-to-merge group
Below the attention list at L0, the Board rail SHALL display a separate calm "Ready to merge" group listing each Ready Task once alongside any Tasks currently rebuilding after a target-branch move.

#### Scenario: Ready Tasks separated from attention items
- **WHEN** a project has a Ready Task and no failures or pending decisions
- **THEN** the Ready Task appears under "Ready to merge" rather than as an urgent attention item

### Requirement: Branch inspector rail
Selecting a branch SHALL open the Branch rail showing branch metadata and its features in place order.

#### Scenario: Inspecting a branch
- **WHEN** the person selects a branch on the Tree map
- **THEN** the right rail displays that branch's metadata and lists its features in place order

### Requirement: L1 feature actions and Ask an agent
Selecting a feature SHALL open the L1 rail displaying its header metadata, `Run tests`, and `Ask an agent`, which attaches a structured anchor chip for that feature to the Board's composer and puts the focus there.

#### Scenario: Asking an agent from L1
- **WHEN** the person clicks "Ask an agent" on a feature in the L1 rail
- **THEN** the Board stays open and its composer has the focus and an anchor chip for that feature

### Requirement: L1 feature work-status sections
The L1 feature rail SHALL display work status across "Waiting for you", "Coming up", "Since you last looked", "Working now" (showing declared versus observed scope and "Show approval" links), and "Merged tasks".

#### Scenario: Inspecting active work on a feature
- **WHEN** a feature has an active working Task and a pending decision
- **THEN** the L1 rail displays the decision under "Waiting for you" and the Task under "Working now"

### Requirement: L1 relations, behaviours, samples, and paths
The L1 feature rail SHALL show relations (`Check next` and `Depends on` with collapsible evidence), expected behaviours and samples (up to 8 visible each), and collapsed file paths. Non-default knowledge layers SHALL show their labels (`fact`, `unverified`, `decided by human`), while inferred items SHALL show no layer label.

#### Scenario: Layer labels on behaviours and samples
- **WHEN** an L1 feature displays behaviours or samples from different knowledge layers
- **THEN** `fact`, `unverified`, and `decided by human` items show their layer labels while inferred items show no layer label

### Requirement: L2 sample inspector details
Selecting a sample SHALL open the L2 rail showing a back link to the feature, `Ask an agent`, example input and output, all stale or untested reasons, verification provenance (hidden acceptance with version, isolation, and structure proof, or reference-only revert evidence), failure kind and message, test source with file, line range, and commit (or "Source not found"), and up to five history runs.

#### Scenario: Inspecting a failed sample in L2
- **WHEN** the person selects a failed sample with a bound test
- **THEN** the L2 rail shows its failure kind and message, test source location, provenance, and up to five recent runs

### Requirement: Verifying a sample from L2
The L2 sample rail SHALL provide a `Verify` button for eligible samples that enters a verifying state, displays "Verifying @head against @base…" while running, and shows an inline error if starting verification fails.

#### Scenario: Triggering Verify from L2
- **WHEN** the person clicks `Verify` on an eligible L2 sample
- **THEN** the button enters a verifying state, displays "Verifying @head against @base…" while running, and shows an inline error if starting verification fails

### Requirement: Inline decisions and Task links on the Board
From L0 and L1 rails, the person SHALL be able to resolve pending approvals by option click, answer pending questions inline, and open a Task or its Diff tab.

#### Scenario: Answering a pending question on the Board
- **WHEN** a pending question appears in the L0 or L1 rail and the person submits an answer
- **THEN** the answer is sent directly from the Board rail

### Requirement: Inline Ready Merge on the Board
Ready Tasks in L0 and L1 rails SHALL offer an inline Merge button that stays disabled until every required confirmation checkbox is checked, submits those confirmations for that candidate, and handles any additional server confirmation inline.

#### Scenario: Merging a Ready Task with required confirmations on the Board
- **WHEN** a Ready Task in the L0 or L1 rail requires partial-check or failed-acceptance confirmation
- **THEN** its Merge button stays disabled until the person checks every inline confirmation checkbox, and clicking Merge submits those confirmations for that candidate

### Requirement: Live Board refresh
When Board data changes on the server, the Board SHALL coalesce rapid updates and refresh the scene. When only Tasks or pending decisions change, or after reconnecting, the Board SHALL refresh work status without replacing unrelated Board state.

#### Scenario: Board refreshes after live work-status change
- **WHEN** a Task becomes Ready while the person is viewing the Board
- **THEN** the Board refreshes work status so the Ready Task appears in the rail

### Requirement: Ignoring out-of-order Board updates
When an older work-status refresh arrives after a newer Board or work-status update has already been displayed, the Board SHALL ignore the stale response and keep the newer view.

#### Scenario: Stale work-status refresh arrives out of order
- **WHEN** an older work-status refresh arrives after a newer update has already been applied
- **THEN** the Board ignores the stale response and keeps the newer view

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
If the branch has a Board file and there are unpublished edits, the header SHALL show a quiet badge offering "Commit to <branch>". One click publishes once, and the action is disabled while it runs. A refusal shows the reason and the blocking path and keeps the edits pending. A published Board shows no badge. Without a Board file there is no badge: sharing the Board is an item in a menu that says the Board is only on this computer.

#### Scenario: Double click
- **WHEN** the person double-clicks "Commit to main"
- **THEN** one commit is made and the badge disappears

#### Scenario: Local file in the way
- **WHEN** the tracked Board file has uncommitted local changes
- **THEN** the refusal names that file and the badge stays

#### Scenario: Board never shared
- **WHEN** a new project's Board has edits and the branch has no Board file
- **THEN** the header shows no badge, and the menu offers to share the Board in the repository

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
A passing sample without independent acceptance proof SHALL read "Passed", with a one-line explanation of the missing proof in its detail. The interface does not use "unfalsified". When the Verified count is zero, its pill gives the server's reason.

#### Scenario: Zero verified
- **WHEN** acceptance is unavailable and the person points at or focuses the Verified pill
- **THEN** the reason is shown

### Requirement: Older binding on a sample
When the server reports that a sample was checked with an older binding, the L2 sample rail and the Ready entry in the Board rail SHALL say "Checked with frozen binding (rev N)".

#### Scenario: Binding changed after the freeze
- **WHEN** a sample's binding changed after its acceptance package was frozen at revision 4
- **THEN** both places name revision 4

### Requirement: Coordinator trouble on the Board
At L0 the Board rail SHALL show the conversation's notice while the coordinator is in an error or a message waits for a coordinator that isn't running, with the same actions. While the coordinator starts, the rail says so. A request button whose message still waits says that it is waiting for the coordinator, not only that it was sent.

#### Scenario: Request to a coordinator that can't start
- **WHEN** the person clicks "Ask coordinator to configure" and the coordinator fails to start
- **THEN** the Board shows that it isn't running and why, and the button says that the request is waiting

### Requirement: Confirming from a request button
When a request from the Board is refused because the coordinator's configuration changed, the button's failure SHALL say so and offer "Confirm and send". Confirming sends that request once and the Board stays open at the same place.

#### Scenario: Ask to configure
- **WHEN** the person clicks "Ask coordinator to configure" after the profile changed, then confirms
- **THEN** the request appears once in the conversation and the button says that it was sent

### Requirement: Double clicks
The second click of a double click in the Board's rail, and in the same way in the conversation and a Task's panel, SHALL NOT act on anything that moved under the pointer after the first click. A later, separate click works as usual.

#### Scenario: A card moves up
- **WHEN** the person double clicks "Confirm and send" and an approval card moves to that place
- **THEN** the request is sent once and the approval stays open

### Requirement: Work without a feature in the rail
The L0 rail SHALL list running and waiting Tasks that name no feature next to the active features, each opening its Task.

#### Scenario: Only README work runs
- **WHEN** two Tasks without a feature are running and nothing waits for the person
- **THEN** the rail says "No decisions pending" and lists both Tasks as running

### Requirement: Verified filter
The Board header SHALL offer the Verified filter only while the project has independent proof or a hidden acceptance package.

#### Scenario: Project without hidden acceptance
- **WHEN** ten features pass and nobody set up hidden acceptance
- **THEN** no "Verified 0" stands beside them

### Requirement: Unmapped files
The `Unmapped` entry of the More menu SHALL be named as a number of files. Choosing it dims no feature and lists the files that belong to no feature in the rail, with the number of those not shown.

#### Scenario: One unmapped file
- **WHEN** one tracked file belongs to no feature and the person chooses the entry
- **THEN** the rail names that file and every feature keeps its full prominence

### Requirement: Unverified passes of a branch
A branch's status line SHALL give the number of its samples that passed, proven or not, and name proven ones on their own when there are any. That a pass has no independent proof is told where a feature or a sample is opened.

#### Scenario: Nothing verified
- **WHEN** a branch has three passing samples and none is verified
- **THEN** its line says that three passed

### Requirement: Tree in a narrow window
When the map area is too narrow for three readable columns, the Tree SHALL become one column: each branch followed by its features in place order, with names on up to two lines, the same marks, selection, filters and keyboard use, and no sideways scrolling. Features are moved through the Move dialog there. Wider map areas keep the three columns.

#### Scenario: Phone width
- **WHEN** the person opens the Board in a window 400 px wide
- **THEN** every branch and feature name is readable and none overlaps another

#### Scenario: Window grows
- **WHEN** the window becomes wide again while a feature is selected
- **THEN** the three columns return and the feature is still selected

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

### Requirement: Coordinator's reply on the Board
After the person sent a message from the Board, the Board SHALL show the beginning of the coordinator's latest reply at the composer, with a way to the whole text in the conversation. Opening the conversation or sending the next message clears it.

#### Scenario: Reply without a Task
- **WHEN** the coordinator answers a message from the Board with text only
- **THEN** the person can read its beginning without leaving the Board

### Requirement: Running and Ready Tasks on the Board
A running Task on the Board SHALL say what its worker does now. A Ready card SHALL show the subject of its commit.

#### Scenario: Ready card
- **WHEN** a Task is Ready on the Board
- **THEN** its card shows the commit subject and Merge still takes one click

### Requirement: Menu over the map
A click on the map while the More menu is open SHALL close the menu and do what it would have done without it.

#### Scenario: Node under the open menu's side
- **WHEN** the menu is open and the person clicks a visible feature
- **THEN** the menu closes and the feature opens

### Requirement: Newest merged Task first
The Board's overview SHALL name the Task that merged last with its time, and list the others below it from newest to oldest, each with its time.

#### Scenario: What changed last
- **WHEN** the person opens the Board after five Merges
- **THEN** the last merged Task and when it merged are visible without a click

### Requirement: Entries of Tasks on the Board
The Board's entries of running and merged Tasks SHALL name only the Task's own features, not others whose files it touched.

#### Scenario: Files shared by all features
- **WHEN** four merged Tasks changed the same script
- **THEN** no entry lists the other three features

### Requirement: Sample that stands for many tests
A sample that covers a group SHALL show its text with the numbers of its tests, and on a failure the first failing test. Its detail lists failed and skipped tests first and the passed ones on demand.

#### Scenario: Passed with skips
- **WHEN** 38 of 42 tests pass and 4 are skipped
- **THEN** the sample says that 38 passed and 4 were skipped

### Requirement: Missing proof said once
That a feature has no independent proof SHALL stand once in its detail and not beside its name, in the tree or in the overview.

#### Scenario: No Docker
- **WHEN** nothing can be verified on this computer
- **THEN** a feature whose tests pass reads "passed"

### Requirement: The moment after a Merge
From a completed Merge until the Board of the new commit is loaded, the Board SHALL mark what it shows as being updated.

#### Scenario: Merge on the Board
- **WHEN** a Merge has completed and the new Board takes a second to load
- **THEN** the header says that the Board is being updated, and then shows the new numbers

### Requirement: Numbers of a run add up
Where the Board shows the numbers of a run, they SHALL add up without an explanation: the tests of the run, and of these the ones not linked to a feature. A count of merged features says "features", and it doesn't stand where a count of merged Tasks is expected.

#### Scenario: Tests without a feature
- **WHEN** a run has 250 passing tests of which 27 aren't linked
- **THEN** the Board says 250 passed and 27 not linked, and no other total stands beside them

### Requirement: Coordinator's activity once on the Board
While the bar above the Board's composer shows what the coordinator does, the rail SHALL NOT repeat it.

#### Scenario: Board being drafted
- **WHEN** the coordinator drafts the Board
- **THEN** its activity and Stop stand in the bar, and the rail shows only what needs attention

### Requirement: Not run yet
While the project has no recorded run, a feature or sample that has tests SHALL say that they haven't run yet, and not that it is untested. The same holds for the counts in branches, the overview and the rail.

#### Scenario: Board just drafted
- **WHEN** a draft has linked tests to nine features and nothing has run
- **THEN** no feature reads "not tested", and the Board says that the tests haven't run yet

### Requirement: Waiting for a draft
While the coordinator drafts a Board, the Board SHALL say what comes: first the outline, then each branch with its tests. It doesn't ask for a test command in this time and calls no feature without samples "not tested".

#### Scenario: Nothing there yet
- **WHEN** the person has clicked "Draft the Board" and no feature exists
- **THEN** the page says that the outline comes after about a minute

### Requirement: Number of features
The Board's header SHALL show how many features the Board has.

#### Scenario: Existing project
- **WHEN** nine features are drafted and no Task exists
- **THEN** the header says nine features beside the counts of work, which are zero

### Requirement: Not tested in the menu
"Not tested" in the More menu SHALL count and highlight exactly the features whose state is not tested.

#### Scenario: Passed with skips
- **WHEN** a feature passed and one of its samples has only skipped tests
- **THEN** it isn't among the features that are not tested

### Requirement: Examples over several lines
Behaviours and samples SHALL keep their line breaks and spaces, in a fixed-width font when they have more than one line.

#### Scenario: Agreed table
- **WHEN** a behaviour holds the sample output of a table
- **THEN** its lines stand below each other as they were agreed

### Requirement: Feature beside an open Task
A click on a feature SHALL show that feature in the rail, also while a Task is open there.

#### Scenario: Task panel open
- **WHEN** a Task is open beside the Board and the person clicks a feature
- **THEN** the rail shows the feature

### Requirement: Why the tests didn't run
When the last run has no results, the rail SHALL show its reason once, with the request to the coordinator to repair it.

#### Scenario: Package manager refused
- **WHEN** the run ended because the package manager refused the project
- **THEN** the rail shows that line of the output

### Requirement: No requests during a draft
While the coordinator drafts the Board, the Board SHALL NOT offer to run or bind tests and SHALL NOT list features as not run or not tested.

#### Scenario: First branch written
- **WHEN** three of ten features have their samples and the draft goes on
- **THEN** the rail says that the draft goes on and names nothing to do
