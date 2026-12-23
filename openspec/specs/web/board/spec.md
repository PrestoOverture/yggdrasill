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
Clicking "Draft the board" SHALL open a profile picker listing available agents. Submitting a profile SHALL close the dialog, show an inline draft-session status bar with an "Open in Chat →" link while drafting runs, and refresh the Board as drafting progresses.

#### Scenario: Starting a Board draft
- **WHEN** the person chooses an available profile in the Draft board dialog and submits
- **THEN** the dialog closes, a live draft status banner appears with an "Open in Chat →" action, and the Board refreshes as the draft progresses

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
The Board header SHALL display `Run tests`, `Mark as read`, and `Draft board` buttons, disabling any unavailable action with a localized reason.

#### Scenario: Actions disabled while verification runs
- **WHEN** a Board test run or sample verification is active
- **THEN** the header indicates the active run and disables `Run tests` with a localized reason

### Requirement: Board header status summary
The Board header SHALL show the repository's short HEAD revision alongside the last test run summary or active test/verification status.

#### Scenario: Viewing active run status in the header
- **WHEN** a Board test run is in progress
- **THEN** the header displays the short HEAD revision and the active test run status

### Requirement: Work-status filter pills and More menu
The Board header SHALL display five primary single-select filter pills (`Working`, `Planned`, `Merged`, `Problems`, `Verified`) with counts and a `More` menu containing `Failed`, `Stale`, `Untested`, `Changed`, `Unmapped`, plus a `Show all` option to clear an active filter. Selecting a filter SHALL dim non-matching features across Tree and Graph without changing any node position; clicking the active pill again SHALL clear the filter.

#### Scenario: Filtering to Working features
- **WHEN** the person clicks the `Working` filter pill
- **THEN** only features with active working Tasks keep full prominence while non-matching features dim in place without shifting layout

#### Scenario: Clearing a More filter
- **WHEN** the person selects `Stale` from the `More` menu and later opens `More` and clicks `Show all`
- **THEN** all features return to normal unfiltered prominence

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
At L0, the Board rail SHALL list attention items in priority order—failed samples, forced-Merge concerns, pending decisions rendered inline (each shown once even when affecting multiple features, with project-wide chips for unscoped decisions), active features, and changed features. When no attention items or Ready Tasks exist, the rail SHALL show its empty message and last-run summary.

#### Scenario: Multi-feature pending decision in L0
- **WHEN** a single pending approval or question affects two features
- **THEN** it appears once in the L0 rail with links to both features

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
Selecting a feature SHALL open the L1 rail displaying its header metadata, `Run tests`, and `Ask an agent`, which switches to Conversation view with a structured anchor chip for that feature attached to the composer.

#### Scenario: Asking an agent from L1
- **WHEN** the person clicks "Ask an agent" on a feature in the L1 rail
- **THEN** the app switches to Conversation view with a structured anchor chip for that feature attached to the composer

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
