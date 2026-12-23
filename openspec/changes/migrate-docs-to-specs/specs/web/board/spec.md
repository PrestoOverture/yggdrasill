# Spec Delta

## Purpose

Defines how the web app displays and interacts with the Board: empty and drafting states, header controls and work-status filters, Tree and Relation Graph views, L0–L2 inspector rails, inline decision and Merge actions, and live scene refreshes.

## ADDED Requirements

### Requirement: Board loading, empty, error, and draft states
The Board SHALL display distinct loading, no-board, no-features, and error (with Retry) states. When no Board or no features exist, it SHALL offer "Draft the board", opening a profile picker for available agents and showing an inline draft-session status bar with an "Open in Chat →" link while drafting runs.

#### Scenario: Project has no Board file
- **WHEN** the person opens Board view for a project whose Board scene returns 404
- **THEN** the Board displays a no-board card explaining `.yggdrasill/board.json` with "Draft the board" and "Refresh" buttons

#### Scenario: Starting a Board draft
- **WHEN** the person chooses an available profile in the Draft board dialog and submits
- **THEN** the dialog closes, a live draft status banner appears with an "Open in Chat →" action, and the Board refreshes as the draft progresses

### Requirement: Board header, breadcrumbs, views, lenses, and actions
The Board header SHALL show navigation breadcrumbs (`Board › Branch › Feature › Sample`) with an `Esc ↑` hint when zoomed in, a Tree ⇄ Graph view toggle, an All ⇄ Attention lens toggle, HUD action buttons (`Run tests`, `Mark as read`, `Draft board`) disabled with localized reasons when unavailable, HEAD short SHA, and last-run or active test/verify status. Switching between Tree and Graph SHALL preserve selection, lens, and rail level.

#### Scenario: Zooming out with Escape
- **WHEN** the person is viewing L2 (sample), L1 (feature), or a branch with no dialog or input focused and presses Escape
- **THEN** the Board zooms out one level (`L2 → L1 → branch → L0`)

#### Scenario: Actions disabled while verification runs
- **WHEN** a Board test run or sample verification is active
- **THEN** the header indicates the active run and disables `Run tests` with a localized reason

### Requirement: Work-status filter pills and More menu
The Board header SHALL display five primary single-select filter pills (`Working`, `Planned`, `Merged`, `Problems`, `Verified`) with counts and a `More` menu containing `Failed`, `Stale`, `Untested`, `Changed`, `Unmapped`, plus a `Show all` option to clear an active filter. Selecting a filter SHALL dim non-matching features across Tree and Graph without changing any node position; clicking the active pill again SHALL clear the filter.

#### Scenario: Filtering to Working features
- **WHEN** the person clicks the `Working` filter pill
- **THEN** only features with active working Tasks keep full prominence while non-matching features dim in place without shifting layout

#### Scenario: Clearing a More filter
- **WHEN** the person selects `Stale` from the `More` menu and later opens `More` and clicks `Show all`
- **THEN** all features return to normal unfiltered prominence

### Requirement: Tree map layout stability and bounded node marks
In Tree view, the Board SHALL draw the trunk sentence above the map, trunk, branch, and feature nodes connected by weighted cubic curves, and keep the right rail docked at constant width across L0, branch, L1, and L2 so map coordinates and scale never move when changing level or lens. Each feature node SHALL display at most two lines plus one evidence mark, at most one work-status mark (pulsing only while executing and connected), and one needs-you glyph when a decision is pending.

#### Scenario: Opening L1 or L2 does not shift map coordinates
- **WHEN** the person selects a branch, feature, or sample in Tree view
- **THEN** only the right rail content changes and all trunk, branch, feature, and sample coordinates remain unchanged

### Requirement: Progressive sample reveal on Tree nodes
Per-sample twigs and sample dots in Tree view SHALL stay hidden passively and reveal on feature hover, focus, or selection. Revealed dots SHALL use distinct shapes per status and display a tooltip with sample text, status, and reason when hovered or focused.

#### Scenario: Hovering or selecting a feature reveals its samples
- **WHEN** the person hovers, focuses, or selects a feature node in Tree view
- **THEN** that feature's twigs and sample dots appear with status-specific shapes, and hovering or focusing a dot shows its sample text, status, and reason

### Requirement: Tree keyboard navigation and moving features
The Tree SHALL expose one roving Tab stop with Arrow, Home, and End keys moving across trunk, branches, features, and samples, and Enter or Space activating the focused node. Features SHALL be movable to empty gaps, next places, or swapped with occupied features by drag-and-drop or through the Move dialog (via the Move button or `M` shortcut). On a revision conflict, the Board SHALL refresh the scene and show a conflict notice.

#### Scenario: Moving a feature via keyboard dialog
- **WHEN** the person presses `M` on a focused feature, navigates to an open gap or another feature with arrow keys, and presses Enter
- **THEN** the Board submits the move against the displayed Board revision and updates feature placement

#### Scenario: Concurrent edit during move
- **WHEN** moving a feature fails with a revision conflict
- **THEN** the Board displays a conflict notice and refreshes to the latest scene

### Requirement: Relation Graph canvas and edge inspection
In Graph view, the Board SHALL render every live feature on its stable five-column lattice with orthogonal rounded edges and arrows pointing from `reliesOn` to the feature to check, dashed lines for unverified relations, an overview count summary, and edge-text tooltips on hover or keyboard focus (`R` cycles incident edges; Arrow/Home/End move node focus; Escape returns from an edge to its node).

#### Scenario: Inspecting relations by keyboard in Graph view
- **WHEN** the person focuses a feature node in Graph view and presses `R`
- **THEN** keyboard focus moves onto an incident edge and displays that relation's explanatory sentence, with Left/Right arrows cycling edges and Escape returning to the node

### Requirement: Relation Graph empty state and Re-arrange action
When a Board has no relations, Graph view SHALL still render all features, show an empty-relations notice with `Draft board`, and disable `Re-arrange`. When relations exist, `Re-arrange` SHALL ask for confirmation before rearranging and prompt again on an HTTP 409 revision conflict.

#### Scenario: Graph has no relations
- **WHEN** the Board contains features but zero relations and the person switches to Graph view
- **THEN** all features still render on the lattice, the toolbar notes that no relations exist and offers `Draft board`, and `Re-arrange` is disabled

### Requirement: L0 attention rail and Ready-to-merge group
At L0, the Board rail SHALL list attention items in priority order (failed samples, forced-Merge concerns, pending decisions rendered inline and deduplicated by card ID with project-wide chips for unscoped cards, active features, and changed features), followed by a separate calm "Ready to merge" group listing each Ready Task once alongside any active Merge-rebuilding Tasks. When no attention items or Ready Tasks exist, the rail SHALL show its empty message and last-run summary.

#### Scenario: Multi-feature pending decision in L0
- **WHEN** a single pending approval or question affects two features
- **THEN** it appears once in the L0 rail with links to both features

#### Scenario: Ready Tasks separated from attention items
- **WHEN** a project has a Ready Task and no failures or pending decisions
- **THEN** the Ready Task appears under "Ready to merge" rather than as an urgent attention item

### Requirement: Branch and L1 feature inspector rails
The Branch rail SHALL list branch metadata and its features in place order. The L1 feature rail SHALL show header metadata, `Ask an agent` (opening Conversation with a structured anchor chip), `Run tests`, "Waiting for you", "Coming up", "Since you last looked", "Working now" (declared vs observed scope and "Show approval" links), "Merged tasks", relations (`Check next` / `Depends on` with collapsible evidence), behaviours and samples (8 visible each), and collapsed paths.

#### Scenario: Asking an agent from L1
- **WHEN** the person clicks "Ask an agent" on a feature in the L1 rail
- **THEN** the app switches to Conversation view with a structured anchor chip for that feature attached to the composer

#### Scenario: Layer labels on behaviours and samples
- **WHEN** an L1 feature displays behaviours or samples of different knowledge layers
- **THEN** `fact`, `hypothesis`, and `verdict` items show their layer labels while `inference` items show no layer label

### Requirement: L2 sample inspector rail and Verify control
The L2 sample rail SHALL display a back link to the feature, `Ask an agent`, `Verify` (with running "Verifying @head against @base…" status and error feedback), example I/O, all stale/untested reasons, verification provenance (hidden acceptance with version/isolation/structure proof, or reference-only revert evidence), failure kind and message, test source with file, line range, and commit (or "Source not found"), and up to five history runs.

#### Scenario: Triggering Verify from L2
- **WHEN** the person clicks `Verify` on an eligible L2 sample
- **THEN** the button enters a verifying state, displays "Verifying @head against @base…" while running, and shows an inline error if starting verification fails

### Requirement: Inline Board decisions and Ready Merge
From L0 and L1 rails, the person SHALL be able to resolve pending approvals by option click, answer pending questions inline, open a Task or its Diff tab, and Merge a Ready Task once every required inline confirmation checkbox is checked (handling any additional server confirmation inline).

#### Scenario: Merging a Ready Task with required confirmations on the Board
- **WHEN** a Ready Task in the L0 or L1 rail requires partial-check or failed-acceptance confirmation
- **THEN** its Merge button stays disabled until the person checks every inline confirmation checkbox, and clicking Merge submits those flags for that candidate SHA

### Requirement: Live Board scene and work-status refresh
When Board data changes on the server, the Board SHALL debounce a full scene refresh. When only Tasks or pending decisions change, or after reconnecting, the Board SHALL request a lightweight work-status scene refresh and discard any response whose base sequence or work-status revision is older than the scene already displayed.

#### Scenario: Stale work-status refresh arrives out of order
- **WHEN** an older work-status scene refresh arrives after a newer base sequence or work-status revision has already been applied
- **THEN** the Board ignores the stale response and keeps the newer scene
