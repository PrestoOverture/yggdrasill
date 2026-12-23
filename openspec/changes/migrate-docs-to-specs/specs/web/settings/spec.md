# Spec Delta

## Purpose

Defines what the person sees and can configure in the Settings dialog: Orchestration agent and model choices with login checks, project instructions and worker/acceptance settings, advanced profiles, paired browser sessions, and read-only session history.

## ADDED Requirements

### Requirement: Settings tabs and unsaved-changes confirmation
The Settings dialog SHALL present five tabs (`Agents`, `Project`, `Profiles`, `Browsers`, `History`). Closing via Escape, backdrop click, or the close button SHALL close immediately when no edits are pending, and SHALL show an inline discard-changes confirmation when either the Agents or Project tab has unsaved changes.

#### Scenario: Closing Settings with unsaved edits
- **WHEN** the person edits project instructions without saving and presses Escape or clicks the close button
- **THEN** an inline confirmation asks whether to discard changes or keep editing, and pressing Escape again dismisses the confirmation without closing Settings

### Requirement: Orchestration agent settings and scopes
In Settings → Agents, the person SHALL be able to configure Orchestration agents in two scopes: `App defaults` (for new setups) and `This project` (disabled when no project is selected). Each scope SHALL allow choosing one MCP-capable coordinator (`profile` + optional `model`) and zero or more worker pool entries (allowing multiple models of one profile, or an empty pool showing "Coordinator only"). Non-autonomous-eligible workers under autonomous project settings SHALL show "Requires Ask mode".

#### Scenario: Saving App defaults updates an unconfigured open project
- **WHEN** the person saves `App defaults` while viewing a project that has no coordinator configured yet
- **THEN** the app refreshes that project's settings and conversation so the projected defaults take effect immediately

#### Scenario: Switching coordinator provider asks first
- **WHEN** the person saves a project coordinator change that switches to a different provider and the server requests confirmation
- **THEN** Settings → Agents displays an inline provider-change confirmation showing the previous and target profiles (and model), applying the switch and any pending worker-pool changes only after confirmation

### Requirement: Automatic profile login checks and collapsed status groups
Opening Settings → Agents SHALL load cached checks, automatically run bounded checks (at most four in flight) for installed profiles without a fresh check, and offer Recheck and Recheck all. Checking profiles SHALL stay unselectable; `authenticated` and `not_required` show Logged in; `unknown` shows Unverified with a localized reason and stays selectable; `unauthenticated` collapses under "Needs login (N)" with a copyable hint and Recheck; uninstalled entries collapse under "Unavailable (N)".

#### Scenario: Unauthenticated agent appears under Needs login
- **WHEN** a profile check reports `unauthenticated` with a login hint
- **THEN** that profile cannot be picked as coordinator or worker and appears inside the collapsed "Needs login (N)" section with a Copy button for the hint and a Recheck button

#### Scenario: Unverified agent stays selectable with reason
- **WHEN** a profile check finishes with `auth: "unknown"` (timeout, incomplete check, or no login status)
- **THEN** the profile stays selectable and displays an Unverified badge with the matching localized reason

### Requirement: Model combobox selection and display names
Coordinator and worker model inputs in Settings → Agents SHALL provide a searchable combobox starting with "Agent default" followed by discovered models (plus free-text entry), displaying known human-readable model names from current or locally cached checks with raw model IDs in tooltips.

#### Scenario: Selecting a discovered model
- **WHEN** the person opens the model combobox for a checked profile
- **THEN** "Agent default" appears first followed by deduplicated discovered models, and picking one shows its display name while keeping the raw model ID for saving and tooltip inspection

### Requirement: Project settings form and JSON export
In Settings → Project, the person SHALL be able to toggle automatic revert falsification (default off), edit max concurrent Tasks, edit Markdown instructions and decisions, configure hidden acceptance defaults (default image, setup network `bridge` or `none`, setup commands, and read-only cache mounts), save changes with validation feedback, and export project settings as JSON.

#### Scenario: Invalid acceptance or concurrency input
- **WHEN** the person submits a non-positive max concurrent Tasks value or an invalid acceptance image or cache mount
- **THEN** the form displays a validation error and does not save

### Requirement: Immediate Task worker autonomy setting
In Settings → Project, choosing `Ask` or `Autonomous` under Task worker permission SHALL save immediately with inline saving, saved, or error feedback and revert to the previous choice on failure, without submitting other unsaved project draft fields.

#### Scenario: Toggling worker autonomy saves immediately
- **WHEN** the person selects `Autonomous` while also having unsaved edits in instructions
- **THEN** only the worker autonomy setting is saved immediately, showing a saved status while preserving the unsaved instructions draft; if the request fails, the radio reverts to the previous value with an error alert

### Requirement: Advanced Profiles management and write-only secrets
In Settings → Profiles, the person SHALL be able to inspect read-only default profiles and create, edit, or delete custom profiles (name, agent with unavailable agents disabled and explained, optional model, optional default permission mode, and environment rows with a Secret toggle). Stored secrets SHALL display only as a `••••` mask and be preserved if left blank on save, and saving or deleting a profile SHALL clear its cached check result.

#### Scenario: Editing a profile with a stored secret
- **WHEN** the person opens a custom profile that has a stored secret environment variable and saves a name change without retyping the secret
- **THEN** the secret input stays masked and blank, and the update request omits the secret value so the server keeps the stored secret

#### Scenario: Applying the Anthropic-compatible template
- **WHEN** the person clicks the Anthropic-compatible endpoint template in Settings → Profiles
- **THEN** the form selects the Claude agent and pre-fills `ANTHROPIC_BASE_URL` (with example provider URL chips) and a write-only secret `ANTHROPIC_AUTH_TOKEN` row with no hard-coded token

### Requirement: Paired browser sessions management
In Settings → Browsers, the person SHALL see all paired browser sessions sorted with the current browser first (browser/OS summary, "This browser" badge, last used, created, and expiry timestamps), along with buttons to Refresh, create a one-time pairing link (displayed once with its expiry time and a Copy button), sign out of the current browser, or revoke any listed browser session. Signing out or revoking the current browser SHALL close the dialog and return to the sign-in screen.

#### Scenario: Creating a pairing link for another browser
- **WHEN** the person clicks "Create pairing link" in Settings → Browsers
- **THEN** the panel displays the generated link once with its expiration timestamp and a Copy button

#### Scenario: Revoking the current browser session
- **WHEN** the person clicks Revoke on the row marked "This browser"
- **THEN** the app signs out, stops the WebSocket connection, closes Settings, and shows the signed-out screen

### Requirement: Read-only session and run History
In Settings → History, the person SHALL be able to browse read-only managed sessions (coordinator and Task workers, when present, with role labels and tagged coordinator turn kinds), legacy free sessions, and legacy preset runs, viewing the event timeline and any quota error hints for the selected session without any action to start new legacy sessions or runs.

#### Scenario: Inspecting a session in History
- **WHEN** the person opens Settings → History and selects a managed or legacy session from the list
- **THEN** its recorded timeline events appear in the detail pane alongside its status badge, and empty sections show an empty-state note
