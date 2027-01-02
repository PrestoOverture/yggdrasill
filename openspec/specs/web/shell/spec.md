# web/shell Specification

## Purpose

Defines the web app's outer shell: startup sign-in screens, three-pane responsive layout, project switching and adding, sidebar Task navigation, workspace header, languages, and reconnect feedback.

## Requirements

### Requirement: Startup session check
Before showing the workspace, the app SHALL check whether the browser is signed in and show checking progress while waiting.

#### Scenario: Checking sign-in on load
- **WHEN** the person opens the app in a browser
- **THEN** the app displays a checking-session screen until the session check finishes

### Requirement: Pairing screen
When opened with a `/pair` link, the app SHALL show pairing progress while exchanging the link, or display the failure reason, any wait time, and guidance to open a fresh pairing link if pairing fails.

#### Scenario: Pairing link fails
- **WHEN** the person opens a `/pair` link that is missing, invalid, used, expired, or rate-limited
- **THEN** the app shows the failure reason, any wait time, and guidance to open a fresh pairing link

### Requirement: Server unreachable screen
When the local server cannot be reached at startup, the app SHALL show a server-unreachable screen with a Retry button and retry automatically.

#### Scenario: Server is unreachable at startup
- **WHEN** the startup check cannot reach the local server
- **THEN** the app shows a server-unreachable screen with a Retry button and retries automatically

### Requirement: Signed-out screen
When the browser is not signed in, the app SHALL show a signed-out screen telling the person to open a pairing link and offering a button to open the demo preview.

#### Scenario: Browser is not signed in
- **WHEN** the startup check finds that the browser is not signed in
- **THEN** the app shows the signed-out screen with instructions to open a pairing link and a button to open the demo preview

### Requirement: Left sidebar collapse and icon rail
The app SHALL show a left sidebar with projects, Tasks, collapsed Files, and Settings. The sidebar SHALL collapse to an icon rail below 1100 px in Conversation view, below 1440 px in Board view, or when collapsed manually at 1100 px or wider in Conversation view.

#### Scenario: Narrow Board window
- **WHEN** the person opens Board view in a window narrower than 1440 px
- **THEN** the sidebar collapses to the icon rail showing counts for Needs you, Working, and Ready

#### Scenario: Manual collapse in wide Conversation view
- **WHEN** the person collapses the sidebar in Conversation view at 1100 px or wider
- **THEN** the sidebar switches to the icon rail

### Requirement: Sidebar drawer
When the sidebar is collapsed to the icon rail, opening it SHALL display the full sidebar as a dismissible overlay drawer that closes on Escape, backdrop click, or selecting a project, Task, or Settings.

#### Scenario: Closing the sidebar drawer
- **WHEN** the sidebar drawer is open over the icon rail and the person presses Escape, clicks the backdrop, or selects a project, Task, or Settings
- **THEN** the sidebar drawer closes

### Requirement: Conversation inspector panel
In Conversation view, the right inspector panel SHALL stay closed by default and open side-by-side beside the conversation when a Task or file is selected at window widths above 760 px.

#### Scenario: Selecting a Task on a wide window
- **WHEN** the viewport is wider than 760 px in Conversation view and the person selects a Task
- **THEN** the right panel opens side-by-side without covering the conversation

### Requirement: Narrow-window inspector drawer
At window widths of 760 px or narrower in Conversation view, the right panel SHALL open as a modal overlay drawer that traps Tab focus, closes on backdrop click or topmost Escape, and returns focus to its opener when closed.

#### Scenario: Opening a Task on a narrow window
- **WHEN** the viewport is 760 px wide in Conversation view and the person opens a Task
- **THEN** the Task panel opens as a modal drawer over the dimmed conversation and closes when Escape is pressed with no dialog above it

### Requirement: Task panel docking on the Board
In Board view, opening a Task SHALL replace the docked Board rail in place without shifting the Board map's position or scale.

#### Scenario: Docking on the Board
- **WHEN** the person opens a Task while in Board view
- **THEN** the Task panel replaces the docked Board rail in place without shifting the Board map's position or scale

### Requirement: Empty workspace prompt
When no projects are registered in the workspace, the main area SHALL show an empty-workspace prompt with an Add project button.

#### Scenario: No projects registered
- **WHEN** no projects exist in the workspace
- **THEN** the main area shows an empty-workspace prompt with an Add project button

### Requirement: Adding a project
Adding a local Git repository SHALL open the native folder picker first and fall back to a manual absolute-path dialog when the picker is unsupported, showing busy and dismissible error states.

#### Scenario: Folder picker unsupported
- **WHEN** the person clicks Add project and the native folder picker is unsupported
- **THEN** the app opens a manual path dialog where the person can submit an absolute repository path

### Requirement: Switching projects
The sidebar SHALL list registered projects and let the person switch between them. Switching projects SHALL close the right panel and restore that project's saved Conversation or Board mode and Tree or Graph view.

#### Scenario: Remembering view per project
- **WHEN** the person switches Project A to Board view and selects Project B
- **THEN** Project B opens in its own saved view, and returning to Project A restores Board view

### Requirement: Sidebar Task groups
The sidebar SHALL group the selected project's Tasks into Needs you (approvals, questions, and failed, interrupted or blocked Tasks the coordinator isn't handling), Working (also those the coordinator handles), Up next (queued or waiting for another Task) and Ready, plus collapsed Done (merged) and Closed (cancelled, discarded). Empty groups aren't shown. A running Task shows what it does. Clicking any Task SHALL open its panel and highlight the row.

#### Scenario: Clicking a Task in the sidebar
- **WHEN** the person clicks a Task row in the sidebar
- **THEN** the right panel opens to that Task's Thread tab and highlights the row as selected

#### Scenario: Chain of Tasks
- **WHEN** one Task is Ready and two wait for it to merge
- **THEN** the two are under Up next and nothing is counted as working

#### Scenario: Two cancelled, none merged
- **WHEN** the coordinator cancelled two Tasks and nothing has merged
- **THEN** no group says that anything is done

#### Scenario: Coordinator repairs
- **WHEN** a Task's checks couldn't run and the coordinator handles it
- **THEN** it stays under Working, says so, and offers no Continue

### Requirement: Icon rail Task shortcuts
In icon rail mode, clicking the Needs you, Working, or Ready icon SHALL open the first Task in that group, or open the sidebar drawer if that group is empty.

#### Scenario: Using icon rail quick counts
- **WHEN** the sidebar is in icon rail mode and the person clicks the Needs you, Working, or Ready icon
- **THEN** the app opens the first Task in that group, or opens the sidebar drawer if the group is empty

### Requirement: Workspace header navigation
The top header SHALL show the selected project's name, a Conversation ⇄ Board mode switch, and a toggle button in Conversation view to open or close the Task panel when the project has Tasks.

#### Scenario: Toggling the Task panel from the header
- **WHEN** the selected project has Tasks in Conversation view and the person clicks the Task panel toggle
- **THEN** the Task panel opens or closes

### Requirement: Coordinator status pill
The top header SHALL show a clickable coordinator status pill displaying the effective coordinator and model (or a "No coordinator" badge when unset) that opens Settings → Agents. When the coordinator session is closed or interrupted, the pill SHALL show a localized "not running" indicator with a tooltip explaining that the next message starts it. In an error it shows a localized error label, not only a colour, with the reason in the tooltip.

#### Scenario: Clicking the coordinator pill
- **WHEN** the person clicks the coordinator pill in the header
- **THEN** the Settings dialog opens on the Agents tab for the current project

#### Scenario: Coordinator is inactive after restart
- **WHEN** the coordinator session is closed or interrupted
- **THEN** the header pill displays a localized "not running" status indicator and tooltip explaining that the next message starts it

#### Scenario: Coordinator failed to start
- **WHEN** the coordinator is in an error
- **THEN** the pill says so in words

### Requirement: Reconnecting feedback and recovery
The sidebar SHALL show live connection status. When the live connection drops temporarily, the app SHALL display a Reconnecting top alert banner, stop live animations, label in-flight Tasks as disconnected with their last known state, retry automatically with growing delays, and refresh project state once reconnected.

#### Scenario: Server connection drops temporarily
- **WHEN** the live connection closes while the server is still reachable or restarting with the same session
- **THEN** the app shows the Reconnecting banner, stops live motion, retries automatically, and refreshes project state after reconnecting

### Requirement: Expired or rejected session banner
When the server rejects the browser's session after a restart or revocation, the app SHALL stop retrying, display a Restarted or Unauthorized top alert banner, and tell the person to open a fresh pairing link.

#### Scenario: Session rejected after restart or revocation
- **WHEN** a request or reconnect check is rejected as unauthorized
- **THEN** the app stops retrying, displays the Restarted or Unauthorized banner, and tells the person to open a fresh pairing link

### Requirement: Conversation loading and error recovery
While the selected project's conversation is loading, the main pane SHALL show a loading state instead of a blank screen. If loading fails, it SHALL show the error message and a Retry button to fetch the project state again.

#### Scenario: Conversation fails to load
- **WHEN** loading the selected project's initial conversation fails
- **THEN** the main pane displays the error message and a Retry button that re-fetches the project state

### Requirement: Unavailable conversation backend state
When the server reports that the conversation backend is unavailable, the main pane SHALL explain the unavailable state and offer buttons to open Demo preview or Settings → History.

#### Scenario: Conversation backend unavailable
- **WHEN** the server reports that conversation support is unavailable
- **THEN** the main pane explains that the backend is unavailable and offers buttons to open Demo preview or Settings → History

### Requirement: Interface language selection
The web interface SHALL use the language chosen in Settings in this browser, or else the browser's own language: Chinese for any Chinese variant, English otherwise. A `?lang=` query parameter SHALL win over both for that page. Board content keeps the Board's own language.

#### Scenario: Chinese browser
- **WHEN** a person whose browser prefers Chinese opens the app for the first time
- **THEN** the interface is in Chinese while Board content keeps its own language

#### Scenario: Opening the app in Chinese
- **WHEN** the person opens the app with `?lang=zh`
- **THEN** shell labels, status badges, and banners render in Chinese while Board content retains the Board's own language

#### Scenario: Chosen language
- **WHEN** the person chooses English in Settings in a Chinese browser and reloads
- **THEN** the interface is in English

### Requirement: Localized timestamps
Visible timestamps and date tooltips SHALL format in the active interface language and local time without showing raw ISO timestamps.

#### Scenario: Viewing timestamps in Chinese
- **WHEN** the app is open with `?lang=zh` and a message or Task displays a timestamp
- **THEN** the timestamp and its tooltip render in localized Chinese local time rather than an ISO string

### Requirement: Waiting count in the tab
The browser tab's title SHALL start with the number of things that wait for the person across all projects, and show no number at zero or while the number is unknown.

#### Scenario: Working elsewhere
- **WHEN** two approvals and one Ready Task wait while the person is in another tab
- **THEN** the title reads "(3) Yggdrasill"

### Requirement: Waiting projects
The project list and its icon rail SHALL mark every project that has something waiting, with the number and an accessible name that says what it means.

#### Scenario: Second project open
- **WHEN** the person looks at project B while project A waits for an approval
- **THEN** project A's entry shows the mark

### Requirement: Notifications
When the person has turned notifications on and the page is hidden, a new waiting item SHALL bring one system notification that names the project and the kind of item, without commands or message text. Clicking it opens that project. Several items within a few seconds share one, and several open tabs show it once.

#### Scenario: Hidden page
- **WHEN** a worker asks for an approval while the page is hidden
- **THEN** one notification appears, and none appears while the page is visible

### Requirement: Names and reasons in the coordinator pill
The coordinator status pill SHALL show a model's display name whenever this browser has seen it for that profile and model, also before a check has finished after a reload. In an error its tooltip gives the same reason as the notice in the conversation.

#### Scenario: Reload
- **WHEN** the person reloads a page whose header showed "Opus 5.6"
- **THEN** the header shows "Opus 5.6" and never the raw model ID

#### Scenario: Profile changed after an error
- **WHEN** a turn failed and the coordinator's profile has changed since
- **THEN** the tooltip and the notice both say that the profile changed

### Requirement: Known server messages in Chinese
With the Chinese interface, a server message that the web app knows SHALL be shown in Chinese. An unknown message is shown as the server wrote it.

#### Scenario: Missing base commit
- **WHEN** a sample check is refused because the feature has no base commit and the interface is Chinese
- **THEN** the reason is shown in Chinese

### Requirement: Offer to create the repository
When the server refuses a folder because it has no Git repository or no commit, the app SHALL say so and offer to create what is missing, after the folder window and in the path dialog alike. It says that files in the folder aren't changed or committed. Declining adds nothing.

#### Scenario: Empty folder
- **WHEN** the person adds an empty folder and accepts the offer
- **THEN** the project is added and its conversation opens, without a terminal

#### Scenario: Declined
- **WHEN** the person declines the offer
- **THEN** no project is added and the folder is unchanged

### Requirement: Unread replies
In Board mode the Conversation switch SHALL show a mark when the coordinator has replied since this browser last showed the project's conversation. The mark has an accessible name. It isn't part of the count of things that wait for the person.

#### Scenario: Reply while on the Board
- **WHEN** the coordinator replies while the person is on the Board
- **THEN** the switch is marked until the person opens the conversation

### Requirement: Coordinator activity in the header
While the coordinator is starting or working, the header pill SHALL say so in words in both modes.

#### Scenario: Thinking
- **WHEN** the coordinator works on a message and the person is on the Board
- **THEN** the pill reads that it is thinking

### Requirement: Adding a folder that doesn't exist yet
When the entered path doesn't exist but its parent folder does, the dialog SHALL offer to create the folder and its repository instead of only refusing it.

#### Scenario: New folder
- **WHEN** the person enters a new path inside an existing folder and confirms the offer
- **THEN** the project opens without a step outside the app

### Requirement: Requests of the coordinator in the sidebar
Open questions and approvals of the coordinator itself SHALL have an entry under Needs you that leads to them, so that each count there equals what is listed.

#### Scenario: One Task and one question
- **WHEN** a Task has failed and the coordinator asks a question
- **THEN** Needs you counts two and lists two entries

### Requirement: Steady header
The switch between Conversation and Board SHALL keep its place when the view changes or the Task panel opens or closes.

#### Scenario: Board with an open panel
- **WHEN** the person switches to the Board while a Task's panel is open
- **THEN** the switch stays where it was

### Requirement: Projects with the same name
Projects that share a name SHALL show their parent folder beside it in the sidebar.

#### Scenario: Two folders named money
- **WHEN** the projects `o/money` and `p/money` are open
- **THEN** the sidebar tells them apart by their parent folder

### Requirement: Open project of the same name
When projects share a name, the header SHALL show the parent folder of the open one too.

#### Scenario: Sidebar closed
- **WHEN** `ledger` in `r/` is open beside another `ledger` and the sidebar is collapsed
- **THEN** the header still tells which one it is

### Requirement: Focus in dialogs
While a dialog is open, Tab and Shift+Tab SHALL move the focus only inside it. When it closes, the focus returns to the element that opened it, if that still exists.

#### Scenario: Tab at the last control
- **WHEN** the focus is on the last control of the settings and the person presses Tab
- **THEN** the first control of the settings gets the focus

### Requirement: Header before the data
Before a project's data has arrived, the header SHALL NOT claim that the project has no coordinator.

#### Scenario: Reload
- **WHEN** the person reloads the page of a project with a coordinator
- **THEN** "No coordinator" never appears

### Requirement: Tasks below many projects
The sidebar's Tasks SHALL stay visible and clickable however many projects there are. The projects scroll by themselves, and the open project is scrolled into view.

#### Scenario: Twenty-five projects
- **WHEN** 25 projects are listed and the window is 813 pixels high
- **THEN** the Tasks of the open project can be clicked without scrolling the projects
