# projects Specification

## Purpose

Defines how a checkout becomes a project, how linked checkouts share History, and how clients read settings and follow project updates.

## Requirements

### Requirement: Choosing a folder
On macOS the server SHALL open a native directory chooser using fixed instructions independent of request data and return an absolute path or report cancellation. It SHALL answer 501 on unsupported platforms and 500 on picker failure.

#### Scenario: Cancel the dialog
- **WHEN** the person dismisses the chooser without selecting a folder
- **THEN** the request succeeds with a cancellation and no project is added

#### Scenario: Concurrent picks
- **WHEN** another request arrives while the chooser is open
- **THEN** the server answers 409 and permits a retry after the chooser closes

### Requirement: Registering a Git root
The server SHALL accept only an absolute path to an existing Git checkout root, resolve symbolic links and register the real path. A new registration SHALL return 201.

#### Scenario: Subdirectory
- **WHEN** the path names a directory inside a checkout but below its root
- **THEN** the server answers 400

#### Scenario: Symbolic link
- **WHEN** a link points at a new checkout root
- **THEN** the project lists the target directory

### Requirement: Linked checkouts
The server SHALL group registrations by their resolved Git common directory. Adding a linked checkout SHALL return the existing project with 200 and keep its registered checkout.

#### Scenario: Add a second branch checkout
- **WHEN** the person registers a linked worktree for another branch
- **THEN** the project list still has one entry for the repository with the original path

### Requirement: Earlier registrations
When consolidating old registrations the server SHALL use the earliest registration, breaking ties by the lowest project ID. All other IDs in the group SHALL remain usable as aliases. A missing checkout with unknown identity SHALL retain its history for later reconciliation.

#### Scenario: Older checkout returns during use
- **WHEN** a previously missing registration would displace a project with a coordinator or conversation history during use
- **THEN** the server defers the change of project ID until restart

#### Scenario: Checkout returns
- **WHEN** a previously unavailable older checkout is recognized at startup as part of a known repository
- **THEN** settings and conversation reads through either ID identify the earlier project and retain the existing conversation

### Requirement: History across aliases
Project History SHALL include sessions and preset runs from the project's aliases without rewriting their original project IDs.

#### Scenario: Older session
- **WHEN** the client lists sessions for a project after consolidation
- **THEN** it can read the old checkout's session and replay its events under the original session ID

### Requirement: Local project settings
The server SHALL let the person read and export project settings as JSON and edit instructions and decisions independently as Markdown. Both texts SHALL start empty and persist locally across restarts. Worker autonomy SHALL start as Autonomous in a new project. A project that already has a setting keeps it.

#### Scenario: Partial update
- **WHEN** the person changes decisions alone and restarts the server
- **THEN** the new decisions and the previous instructions and autonomy setting are returned

#### Scenario: Project from before
- **WHEN** a project was registered while Ask was the default
- **THEN** it stays Ask

### Requirement: Concurrent Task limit
A project SHALL start with two concurrent Task slots. The server SHALL accept only positive integer limits and refuse to lower the limit below the occupied slot count.

#### Scenario: Both slots occupied
- **WHEN** the person requests a limit of one while two slots are occupied
- **THEN** the server answers 409 and preserves the existing limit

### Requirement: Request size
The server SHALL reject authenticated application API and HTTP MCP request bodies over 8 MiB with 413 and a JSON error, whether declared up front or detected while reading. Browser session management has separate request handling.

#### Scenario: Streamed request
- **WHEN** a request without a declared size crosses the limit
- **THEN** the server rejects it before carrying out the operation

### Requirement: Message validation
Conversation messages, Task messages and answers to questions SHALL contain nonblank text of at most 65,536 UTF-16 code units. For invalid project settings or message bodies the server SHALL return 400 with the affected field paths and validation messages.

#### Scenario: Long answer
- **WHEN** an answer exceeds the text limit but fits within the body limit
- **THEN** the response identifies the text as invalid and the question stays unanswered

### Requirement: Project subscription
Clients opting into project updates SHALL receive a readiness signal after the session snapshot and replay. The server SHALL make the current project state available through separate reads on reconnect. The session cursor SHALL NOT replay project changes.

#### Scenario: Reconnect after a settings edit
- **WHEN** a client reconnects with its last session position and subscribes to project updates
- **THEN** after readiness it can read the changed settings and receive subsequent changes live

### Requirement: Project revisions
The server SHALL persist project edits before publishing them. Each edit SHALL advance that project's revision. All settings, conversation and Task updates from the edit SHALL carry the same revision as a read immediately afterward.

#### Scenario: Several updates together
- **WHEN** a change to the coordinator updates both project settings and conversation state
- **THEN** subscribers receive both changes with the same revision

### Requirement: What waits per project
The project list SHALL give each project the number of open approvals, open questions and Ready Tasks that wait for the person, by kind, and send changes live to every signed-in page, whichever project it shows. It carries no commands or message text.

#### Scenario: Another project
- **WHEN** a worker in project A asks for an approval while the page shows project B
- **THEN** the page learns that project A has one item waiting

#### Scenario: Settled elsewhere
- **WHEN** the approval is answered in another tab
- **THEN** the number drops on every page

### Requirement: Folder without a repository
The server SHALL refuse to add a folder that isn't in a Git repository, or a repository without commits, with a code that tells the two apart, and change nothing. With the person's consent it SHALL create what is missing, a repository on `main` and one empty commit, and register the project. Files in the folder stay as they are and aren't committed.

#### Scenario: Plain folder
- **WHEN** the person adds a folder with files that is in no Git repository
- **THEN** the server refuses with the code for a missing repository and the folder is unchanged

#### Scenario: Consent
- **WHEN** the same request comes with the person's consent
- **THEN** the project is added, its `main` branch has one empty commit, and the files are untracked

#### Scenario: Staged files before a first commit
- **WHEN** the person consents to a first commit in a repository that has staged files
- **THEN** the commit is empty and the files are still staged

### Requirement: Folders that never become a repository
The server SHALL refuse to create a repository in the home folder, in a folder above it, in a folder inside another repository, and in a folder that doesn't exist, also with consent.

#### Scenario: Home folder
- **WHEN** the person adds the home folder with consent
- **THEN** the server refuses and creates nothing

### Requirement: Identity of the first commit
The empty first commit that the server creates with the person's consent SHALL carry the person's Git identity for that folder. Without one it uses Yggdrasill's own.

#### Scenario: Configured name
- **WHEN** the person has a Git name and email and consents to a first commit
- **THEN** the commit names them as author and committer

### Requirement: Folder that doesn't exist yet
When the path names a folder that doesn't exist in a folder that does, the server SHALL say so, and create it with a repository only after the person confirmed. It creates one level and nothing when the path exists as something else.

#### Scenario: New project by path
- **WHEN** the person enters a new name inside an existing folder and confirms
- **THEN** the folder and its repository are created and the project opens

#### Scenario: Parent missing
- **WHEN** the folder above doesn't exist either
- **THEN** nothing is created and the message names the missing folder
