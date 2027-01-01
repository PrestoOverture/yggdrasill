# web/settings Specification

## Purpose

Defines what the person sees and can configure in the Settings dialog: Orchestration agent and model choices with login checks, project instructions and worker/acceptance settings, advanced profiles, paired browser sessions, and read-only session history.

## Requirements

### Requirement: Settings dialog tabs
The Settings dialog SHALL present five tabs: `Agents`, `Project`, `Profiles`, `Browsers`, and `History`.

#### Scenario: Switching Settings tabs
- **WHEN** the person opens Settings and selects a different tab
- **THEN** the dialog displays that tab's settings panel

### Requirement: Unsaved-changes confirmation on close
Closing Settings via Escape, backdrop click, or the close button SHALL close immediately when no edits are pending, and SHALL show an inline discard-changes confirmation when either the Agents or Project tab has unsaved changes.

#### Scenario: Closing Settings with unsaved edits
- **WHEN** the person edits project instructions without saving and presses Escape or clicks the close button
- **THEN** an inline confirmation asks whether to discard changes or keep editing, and pressing Escape again dismisses the confirmation without closing Settings

### Requirement: Agent settings scopes
In Settings → Agents, the person SHALL be able to configure agents in two scopes: `App defaults` (for new setups) and `This project` (disabled when no project is selected). Saving `App defaults` while viewing a project with no coordinator configured SHALL refresh that project so the defaults take effect immediately.

#### Scenario: Saving App defaults updates an unconfigured open project
- **WHEN** the person saves `App defaults` while viewing a project that has no coordinator configured yet
- **THEN** the app refreshes that project's settings and conversation so the defaults take effect immediately

### Requirement: Coordinator and worker pool selection
Each scope in Settings → Agents SHALL allow choosing one tool-capable coordinator (profile and optional model) and zero or more worker pool entries (allowing multiple models of one profile, or an empty pool showing "Coordinator only"). In an Autonomous project, workers that don't qualify SHALL be selectable and show "Asks before acting".

#### Scenario: Empty worker pool
- **WHEN** the person leaves the worker pool empty in a scope
- **THEN** the worker pool displays "Coordinator only"

#### Scenario: Agent that doesn't qualify
- **WHEN** the project is Autonomous and the person adds an agent that doesn't qualify
- **THEN** it can be saved and its entry says that it asks before acting

### Requirement: Confirming a coordinator provider switch
When saving a project coordinator change switches to a different provider and the server requests confirmation, Settings → Agents SHALL display an inline provider-change confirmation showing the previous and target profiles (and model), applying the switch and any pending worker-pool changes only after confirmation.

#### Scenario: Switching coordinator provider asks first
- **WHEN** the person saves a project coordinator change that switches to a different provider and the server requests confirmation
- **THEN** Settings → Agents displays an inline provider-change confirmation showing the previous and target profiles (and model), applying the switch and any pending worker-pool changes only after confirmation

### Requirement: Automatic agent login checks
Opening Settings → Agents SHALL load cached checks, automatically run checks (at most four at a time) for installed profiles without a fresh result, keep profiles unselectable while checking, and offer Recheck and Recheck all controls.

#### Scenario: Opening Agents triggers missing checks
- **WHEN** the person opens Settings → Agents and installed profiles lack fresh check results
- **THEN** checks start automatically while keeping those profiles unselectable until finished

### Requirement: Agent status badges and collapsed groups
In Settings → Agents, signed-in or no-login-needed profiles SHALL show "Logged in", while profiles whose login could not be verified (timeout, incomplete check, or no login status) SHALL show "Unverified" with a localized reason and stay selectable. Profiles needing login SHALL stay unselectable inside a collapsed "Needs login (N)" section with a copyable hint and Recheck, and uninstalled agents SHALL collapse under "Unavailable (N)".

#### Scenario: Unauthenticated agent appears under Needs login
- **WHEN** a profile check reports that login is needed with a login hint
- **THEN** that profile cannot be picked as coordinator or worker and appears inside the collapsed "Needs login (N)" section with a Copy button for the hint and a Recheck button

#### Scenario: Unverified agent stays selectable with reason
- **WHEN** a profile check finishes without a confirmed login state because of a timeout, incomplete check, or unsupported status
- **THEN** the profile stays selectable and displays an Unverified badge with the matching localized reason

### Requirement: Model combobox selection and display names
Coordinator and worker model inputs in Settings → Agents SHALL provide a searchable combobox starting with "Agent default" followed by discovered models (plus free-text entry), displaying known human-readable model names from current or locally cached checks with raw model IDs in tooltips.

#### Scenario: Selecting a discovered model
- **WHEN** the person opens the model combobox for a checked profile
- **THEN** "Agent default" appears first followed by unique discovered models, and picking one shows its display name while keeping the raw model ID for saving and tooltip inspection

### Requirement: Project instructions, concurrency, and falsification settings
In Settings → Project, the person SHALL be able to toggle automatic revert falsification (default off), edit max concurrent Tasks, edit Markdown instructions and decisions, and save changes with validation feedback.

#### Scenario: Invalid concurrency input
- **WHEN** the person submits a non-positive max concurrent Tasks value
- **THEN** the form displays a validation error and does not save

### Requirement: Hidden acceptance defaults in Project settings
In Settings → Project, the person SHALL be able to configure hidden acceptance defaults—default image, setup network (`Bridge` or `None`), setup commands, and read-only cache mounts—with validation feedback before saving.

#### Scenario: Invalid acceptance input
- **WHEN** the person submits an invalid acceptance image or cache mount path
- **THEN** the form displays a validation error and does not save

### Requirement: Exporting project settings
In Settings → Project, the person SHALL be able to export the project's settings as a JSON file.

#### Scenario: Exporting project settings as JSON
- **WHEN** the person clicks Export JSON in Settings → Project
- **THEN** the app downloads the project's settings as a JSON file

### Requirement: Immediate Task worker autonomy setting
In Settings → Project, choosing `Ask` or `Autonomous` under Task worker permission SHALL save immediately with inline saving, saved, or error feedback and revert to the previous choice on failure, without submitting other unsaved project draft fields.

#### Scenario: Toggling worker autonomy saves immediately
- **WHEN** the person selects `Autonomous` while also having unsaved edits in instructions
- **THEN** only the worker autonomy setting is saved immediately, showing a saved status while preserving the unsaved instructions draft; if the request fails, the radio reverts to the previous value with an error alert

### Requirement: Managing custom agent profiles
In Settings → Profiles, the person SHALL be able to inspect read-only default profiles and create, edit, or delete custom profiles (name, agent with unavailable agents disabled and explained, optional model, optional default permission mode, and environment rows with a Secret toggle). Saving or deleting a profile SHALL clear its cached check result.

#### Scenario: Unavailable agent in profile form
- **WHEN** an agent executable is unavailable on the machine
- **THEN** it appears disabled with an explanation in the custom profile form

### Requirement: Write-only profile secrets
Stored secret environment variables in Settings → Profiles SHALL display only as a `••••` mask and SHALL be preserved unchanged if left blank on save.

#### Scenario: Editing a profile with a stored secret
- **WHEN** the person opens a custom profile that has a stored secret environment variable and saves a name change without retyping the secret
- **THEN** the secret input stays masked and blank, and saving preserves the stored secret

### Requirement: Anthropic-compatible profile template
Settings → Profiles SHALL offer an Anthropic-compatible endpoint template that selects the Claude agent and pre-fills `ANTHROPIC_BASE_URL` (with example provider URL chips) and a write-only secret `ANTHROPIC_AUTH_TOKEN` row with no hard-coded token.

#### Scenario: Applying the Anthropic-compatible template
- **WHEN** the person clicks the Anthropic-compatible endpoint template in Settings → Profiles
- **THEN** the form selects the Claude agent and pre-fills `ANTHROPIC_BASE_URL` (with example provider URL chips) and a write-only secret `ANTHROPIC_AUTH_TOKEN` row with no hard-coded token

### Requirement: Listing paired browsers
In Settings → Browsers, the person SHALL see all paired browser sessions sorted with the current browser first (browser and OS summary, "This browser" badge, last used, created, and expiry timestamps), along with a Refresh button.

#### Scenario: Current browser appears first
- **WHEN** multiple browsers are paired and the person opens Settings → Browsers
- **THEN** the current browser appears first with a "This browser" badge and its session timestamps

### Requirement: Creating a pairing link in Settings
In Settings → Browsers, the person SHALL be able to create a one-time pairing link, displayed once with its expiration timestamp and a Copy button.

#### Scenario: Creating a pairing link for another browser
- **WHEN** the person clicks "Create pairing link" in Settings → Browsers
- **THEN** the panel displays the generated link once with its expiration timestamp and a Copy button

### Requirement: Signing out or revoking a browser session
In Settings → Browsers, the person SHALL be able to sign out of the current browser or revoke any listed browser session. Signing out or revoking the current browser SHALL stop the live connection, close Settings, and return to the signed-out screen.

#### Scenario: Revoking the current browser session
- **WHEN** the person clicks Revoke on the row marked "This browser"
- **THEN** the app signs out, stops the live connection, closes Settings, and shows the signed-out screen

### Requirement: Read-only History lists
In Settings → History, the person SHALL be able to browse read-only lists of managed sessions (coordinator and Task workers when present, with role labels and coordinator turn kinds), legacy free sessions, and legacy preset runs, showing empty-state notes for empty sections and no action to start new legacy sessions or runs.

#### Scenario: Empty legacy sections in History
- **WHEN** a project has no legacy free sessions or preset runs
- **THEN** Settings → History displays empty-state notes and offers no control to start new legacy sessions or runs

### Requirement: Inspecting a session timeline in History
Selecting a managed or legacy session in Settings → History SHALL show its status badge, recorded event timeline, and any quota error hints in the detail pane. It SHALL open at the newest event, with the system briefing collapsed. A status event that has a text, such as the reason of an error, SHALL show it.

#### Scenario: Inspecting a session in History
- **WHEN** the person opens Settings → History and selects a managed or legacy session from the list
- **THEN** its recorded timeline events appear in the detail pane alongside its status badge and any quota error hints

#### Scenario: Failed session
- **WHEN** the person opens a session that ended in an error
- **THEN** the error is visible without scrolling and the system briefing is one collapsed line

### Requirement: Turning on notifications
Settings SHALL offer notifications for this browser, off by default. Turning them on asks for the browser's permission. If it is refused or unavailable, the setting stays off and says what to change. No other place asks for the permission.

#### Scenario: Permission refused
- **WHEN** the person turns notifications on and the browser refuses
- **THEN** the setting is off and explains how to allow them

### Requirement: Agents whose check failed
In Settings → Agents, Claude Code and Codex SHALL stay selectable as coordinator when their check failed, shown as "Unverified" with the reason. Every other installed agent whose check failed or returned nothing, and which therefore can't be the coordinator, SHALL be listed under "Couldn't be checked (N)" with the reason and Recheck. That section starts collapsed unless the project or the defaults use one of them.

#### Scenario: Failed check of Claude Code
- **WHEN** the check of Claude Code ends with an error
- **THEN** it can be chosen as coordinator, with an "Unverified" badge and the reason

#### Scenario: Failed check of another agent
- **WHEN** the check request of another installed agent fails
- **THEN** the agent is listed with the reason, and Recheck starts a new check

#### Scenario: Agents the person doesn't use
- **WHEN** five installed agents can't be checked and the person uses only Claude Code
- **THEN** the section is one collapsed line with the number

### Requirement: Name of the agent default
Where the check of a profile reported the agent's current model, Settings → Agents SHALL name it next to "Agent default".

#### Scenario: Known default
- **WHEN** the check reports that the agent's current model is Opus 5.6
- **THEN** the first choice reads "Agent default (Opus 5.6)"

### Requirement: Focus after closing Settings
When Settings closes, the focus SHALL return to the control that opened it, or to the coordinator status pill if that control is gone.

#### Scenario: Notice gone after a save
- **WHEN** the person opens Settings from the error notice, saves another model and closes Settings
- **THEN** the focus is on the coordinator status pill

### Requirement: Choosing the interface language
Settings SHALL offer the interface language for this browser as English or 中文, each in its own language, and apply the choice at once without losing a half-written message or unsaved settings. The control is visible without opening a project.

#### Scenario: Switch to Chinese
- **WHEN** the person chooses 中文 in Settings
- **THEN** the interface is in Chinese at once and after a reload

### Requirement: First worker before saving
When a coordinator is chosen and the worker pool is empty, Settings → Agents SHALL say before saving that this agent also becomes the first worker, where that is what saving does.

#### Scenario: First setup
- **WHEN** the person picks their first coordinator and hasn't saved yet
- **THEN** the pool names the same agent and model as the first worker after saving

### Requirement: Antigravity accounts in Settings
Settings SHALL list each Antigravity account as its own entry with its name and whether it is signed in, and offer to add another. The built-in entry SHALL say that it uses the sign-in on this computer. An entry with its own sign-in SHALL offer **Sign in** or **Sign out**, whichever applies, and stay out of the collapsed "Needs login" section. A signed-in account can be chosen as coordinator or worker like any other agent.

#### Scenario: Add an account
- **WHEN** the person adds an Antigravity account and gives it a name
- **THEN** it appears as not signed in, with **Sign in** as the next step

### Requirement: Sign-in steps
**Sign in** SHALL show a link that opens Google's page in a new tab, a field for the code that page shows, and Cancel. The result SHALL appear in the same place: signed in with its models, or what went wrong and a way to try again. The code SHALL be cleared after sending. A sign-in in progress SHALL still be shown after closing and reopening Settings.

#### Scenario: Link expired
- **WHEN** the person returns after the sign-in has expired
- **THEN** the entry says so and offers **Sign in** again

#### Scenario: Sign out while working
- **WHEN** the person signs out of an account that a Task is using
- **THEN** the entry says that it is in use, and the account stays signed in

### Requirement: Escape without focus
Escape SHALL close Settings under the same rules wherever the focus is.

#### Scenario: Opened by mistake
- **WHEN** the person opens Settings from the header and presses Escape without touching anything in it
- **THEN** Settings closes
