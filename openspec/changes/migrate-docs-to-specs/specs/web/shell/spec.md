# Spec Delta

## Purpose

Defines the web app's outer shell: startup sign-in screens, three-pane responsive layout, project switching and adding, sidebar Task navigation, workspace header, languages, and reconnect feedback.

## ADDED Requirements

### Requirement: Startup access screens
Before showing the workspace, the app SHALL check the current browser session and display the matching access screen: checking progress, pairing progress or failure with next-step guidance, server unreachable with a Retry action and automatic retry, or a signed-out screen telling the person to open a pairing link (with an option to open the demo preview).

#### Scenario: Pairing link fails
- **WHEN** the person opens a `/pair` link that is missing, invalid, used, expired, or rate-limited
- **THEN** the app shows the failure reason, any wait time, and guidance to open a fresh pairing link

#### Scenario: Server is unreachable at startup
- **WHEN** the startup session check cannot reach the local server
- **THEN** the app shows a server-unreachable screen with a Retry button and retries automatically

#### Scenario: Browser is not signed in
- **WHEN** the startup session check is unauthorized and no legacy bearer token is present
- **THEN** the app shows the signed-out screen with instructions to open the pairing link and a button to open the demo preview

### Requirement: Responsive sidebar and icon rail
The app SHALL show a left sidebar with projects, Tasks, collapsed Files, and Settings. On Conversation view below 1100 px width, on Board view below 1440 px width, or when collapsed manually in Conversation view at 1100 px or wider, the sidebar SHALL collapse to an icon rail that opens the full sidebar as a dismissible drawer.

#### Scenario: Narrow Board window
- **WHEN** the person opens Board view in a window narrower than 1440 px
- **THEN** the sidebar collapses to the icon rail showing counts for Needs you, Working, and Ready

#### Scenario: Closing the sidebar drawer
- **WHEN** the sidebar drawer is open over the icon rail and the person presses Escape, clicks the backdrop, or selects a project, Task, or Settings
- **THEN** the sidebar drawer closes

### Requirement: Right inspector panel and narrow-window drawer
In Conversation view, the right inspector panel SHALL stay closed by default and open side-by-side when a Task or file is selected at widths above 760 px. At 760 px or narrower, the right panel SHALL open as a modal overlay drawer that traps Tab focus, closes on backdrop click or topmost Escape, and returns focus to its opener when closed.

#### Scenario: Opening a Task on a narrow window
- **WHEN** the viewport is 760 px wide in Conversation view and the person opens a Task
- **THEN** the Task panel opens as a modal drawer over the dimmed conversation and closes when Escape is pressed with no dialog above it

#### Scenario: Docking on the Board
- **WHEN** the person opens a Task while in Board view
- **THEN** the Task panel replaces the docked Board rail in place without shifting the Board map's position or scale

### Requirement: Adding and switching projects
The sidebar SHALL list registered projects and let the person switch projects or add a local Git repository. Adding a project SHALL invoke the native folder picker first and fall back to a manual absolute-path dialog when the picker is unsupported, showing busy and dismissible error states. Switching projects SHALL close the right panel and restore that project's saved Conversation/Board mode and Tree/Graph view.

#### Scenario: Folder picker unsupported
- **WHEN** the person clicks Add project and the server reports that the native folder picker is unsupported
- **THEN** the app opens a manual path dialog where the person can submit an absolute repository path

#### Scenario: No projects registered
- **WHEN** no projects exist in the workspace
- **THEN** the main area shows an empty-workspace prompt with an Add project button

#### Scenario: Remembering view per project
- **WHEN** the person switches Project A to Board view and selects Project B
- **THEN** Project B opens in its own saved view, and returning to Project A restores Board view

### Requirement: Sidebar Task grouping and Files placeholder
The sidebar SHALL group the selected project's Tasks into Needs you (approvals, questions, failed, interrupted, and blocked dependencies), Working (merging, reviewing, working, queued, and unblocked dependency waits), and Ready, plus collapsed Done (merged, cancelled) and Discarded sections. Clicking any Task SHALL open its Task panel. The sidebar SHALL also include a collapsed Files section showing a read-only placeholder notice in live mode.

#### Scenario: Clicking a Task in the sidebar
- **WHEN** the person clicks a Task row in the sidebar
- **THEN** the right panel opens to that Task's Thread tab and highlights the row as selected

#### Scenario: Using icon rail quick counts
- **WHEN** the sidebar is in icon rail mode and the person clicks the Needs you, Working, or Ready icon
- **THEN** the app opens the first Task in that group, or opens the sidebar drawer if the group is empty

### Requirement: Workspace header and mode switcher
The top header SHALL display the selected project's name, a clickable coordinator status pill showing the effective coordinator and model (or a "No coordinator" badge when unset) that opens Settings → Agents, a Conversation ⇄ Board mode switch, and a Conversation toggle button to open or close the Task panel when Tasks exist.

#### Scenario: Clicking the coordinator pill
- **WHEN** the person clicks the coordinator pill in the header
- **THEN** the Settings dialog opens on the Agents tab for the current project

#### Scenario: Coordinator is inactive after restart
- **WHEN** the coordinator session is closed or interrupted
- **THEN** the header pill displays a localized "not running" status indicator and tooltip explaining that the next message starts it

### Requirement: Connection status and disconnected feedback
The app SHALL show live connection status in the sidebar and display a top alert banner when Reconnecting, when the server Restarted, or when Unauthorized. While disconnected, the app SHALL stop live animations, label in-flight Tasks as disconnected with their last known state, and re-sync project state automatically when the connection recovers.

#### Scenario: Server connection drops temporarily
- **WHEN** the WebSocket closes while the server is still reachable or restarting with the same session
- **THEN** the app shows the Reconnecting banner, stops live motion, retries with exponential backoff, and refreshes project snapshots after reconnecting

#### Scenario: Session rejected after restart or revocation
- **WHEN** a request or reconnect probe receives HTTP 401
- **THEN** the app stops retrying, displays the Restarted or Unauthorized banner, and tells the person to open a fresh pairing link

### Requirement: Conversation loading and error recovery states
When the selected project's conversation is loading, fails to load, or its backend is unavailable, the main pane SHALL show a clear state with recovery actions instead of a blank screen.

#### Scenario: Conversation snapshot fails to load
- **WHEN** fetching the selected project's initial conversation fails
- **THEN** the main pane displays the error message and a Retry button that re-fetches the project state

#### Scenario: Conversation backend unavailable
- **WHEN** the server reports that the conversation endpoints are not implemented
- **THEN** the main pane explains that the backend is unavailable and offers buttons to open Demo preview or Settings → History

### Requirement: Interface languages and localized timestamps
The web interface SHALL render in English by default and in Chinese when opened with `?lang=zh` or a `?lang=zh-*` query parameter. Visible timestamps and tooltips SHALL format in the active interface language and local time without showing raw ISO timestamps.

#### Scenario: Opening the app in Chinese
- **WHEN** the person opens the app with `?lang=zh`
- **THEN** shell labels, status badges, banners, and date tooltips render in Chinese while Board content retains the Board's own language
