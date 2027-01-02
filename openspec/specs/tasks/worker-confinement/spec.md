# tasks/worker-confinement Specification

## Purpose

Defines the limits on Task workers and their descendants, including permissions, adapter state, credentials and network access.

## Requirements

### Requirement: Verified worktree
Both Ask and Autonomous workers SHALL require macOS Seatbelt and a canonical managed worktree listed by Git, distinct from the registered checkout. The scratch root must be outside the protected repository and server data paths. Startup fails closed when these checks fail. Approving a command does not relax the filesystem rules.

#### Scenario: Unmanaged directory
- **WHEN** the proposed worker directory is an ordinary checkout
- **THEN** the server refuses the launch

### Requirement: Write boundary
Worker writes SHALL be denied by default. Exceptions are the worker's own worktree, private scratch, specified adapter state and caches, terminals and /dev/null. The common Git directory outside the worktree, other listed checkouts, nested listed checkouts, root .git and .yggdrasill, server data, scratch ownership marker, server hooks and launcher remain protected. Removing protected ancestors and setting setuid or setgid bits are denied.

#### Scenario: Approved command
- **WHEN** a person permits a command that tries to modify the registered checkout
- **THEN** the write still fails

### Requirement: Home protection
The worker SHALL be denied file contents, writes and removal under .ssh, .aws, .gnupg, .config/gh, .kube, .netrc, .npmrc, .pypirc, .docker/config.json and .local/share/uv/credentials in the account and launch homes. It cannot write .zshrc, .bashrc, .profile, .zprofile, .gitconfig or Library/LaunchAgents. Protection includes canonical targets at launch. The worker policy does not block Keychain access generally.

#### Scenario: Credential alias
- **WHEN** a listed credential path points elsewhere at launch
- **THEN** reading its resolved contents is also denied

### Requirement: Private data
The worker SHALL be denied both contents and metadata for server data, private acceptance storage, coordinator scratch and protected registry, secret and database files, including resolved aliases at launch. Legacy Claude scratch roots are also protected unless they contain a repository path.

#### Scenario: Private file
- **WHEN** a worker requests metadata for a coordinator scratch file
- **THEN** the request fails before returning metadata

### Requirement: Network and Docker
Workers SHALL retain general outbound network access in either mode. The worker policy MUST deny reading, inspecting or connecting to container engine Unix sockets known at launch, including resolved aliases: the system Docker socket and the default sockets of Docker Desktop, Colima, OrbStack, Rancher Desktop and Podman in the homes and the temporary directory. Default locations are denied even if the engine starts later.

#### Scenario: Socket alias
- **WHEN** a configured Docker Unix socket is a symlink at launch
- **THEN** the worker cannot connect to its target

#### Scenario: Another engine
- **WHEN** the person runs containers with Colima or OrbStack
- **THEN** the worker cannot connect to that engine's socket

### Requirement: Browser helpers
Managed coordinators, workers and confined checks SHALL disable browser opening in the environment and deny execution of /usr/bin/open and /usr/bin/osascript, LaunchServices open requests and sending Apple events throughout the process tree.

#### Scenario: Child process
- **WHEN** a worker subprocess invokes the system browser opener
- **THEN** execution is denied

### Requirement: Git safeguards
The server SHALL direct workers to avoid staging, committing and pushing. The supplied Git environment disables terminal prompts, clears credential helpers, redirects pushes to a disabled transport and installs a protected failing pre-push hook. These safeguards depend on using that environment. Server Git operations retain their ordinary environment.

#### Scenario: Ordinary push
- **WHEN** a worker pushes to the configured remote with the supplied environment
- **THEN** the push fails and the remote stays unchanged

### Requirement: Worker tools
A worker with MCP support SHALL receive project Board read access and the Task question tool. Worker scope excludes Board writes, Task steering, review decisions, hidden acceptance tools, host checks and Merge.

#### Scenario: Board mutation
- **WHEN** a worker lists its Yggdrasill tools
- **THEN** no Board mutation tool is available

### Requirement: Ask mode
In Ask, Claude and Antigravity default to default mode and Codex to workspace-write. Manual overrides are read-only or workspace-write for Codex, default or plan for Antigravity, and default, plan or read-only for others. Other adapters require an explicit manual mode. Apart from scoped tools and eligible local edits, requests SHALL go to the person with the offered options. Adapters can perform actions without requesting permission.

#### Scenario: Command permission
- **WHEN** an Ask worker requests permission to run a shell command
- **THEN** the person receives the adapter's choices

### Requirement: Local edit approval
An edit request SHALL qualify for automatic local approval only with an offered allow-once and explicit locations on the request or associated call. All locations must resolve inside the worktree, excluding its root, parent traversal, Git and Board metadata, symlinks and hard-linked files. Missing files use the nearest existing ancestor. A failed check in Ask leaves a decision for the person.

#### Scenario: Mixed locations
- **WHEN** one proposed edit names a hard-linked file and another an ordinary file
- **THEN** the local shortcut does not apply

### Requirement: Autonomous workers
Only Claude in bypassPermissions, Codex in agent-full-access and Antigravity with its own prompts and sandbox off SHALL run Autonomous, independent of profile mode. For them the server selects an offered allow-once for remaining requests automatically and records that decision. Requests without it still require a person. In an Autonomous project a worker of any other agent runs in Ask.

#### Scenario: Only persistent grant offered
- **WHEN** an Autonomous worker requests permission with no allow-once option
- **THEN** the request remains pending

#### Scenario: Agent that doesn't qualify
- **WHEN** an Autonomous project starts a worker of another agent
- **THEN** the worker starts and its requests go to the person

### Requirement: Live changes
Switching an eligible worker to Autonomous SHALL apply to pending and new requests immediately. Switching back to Ask restores normal handling for the next request. For a launch-only bypass the server SHALL stop the process on return to Ask and report an interrupted turn if one was active. A refused or slow adapter mode change does not delay this policy. Other projects, ineligible live workers and coordinators keep their own rules.

#### Scenario: Pending approval
- **WHEN** the person enables Autonomous while an eligible request offers allow-once
- **THEN** the server resolves it once and records the choice

#### Scenario: Antigravity bypass
- **WHEN** the person switches an Autonomous Antigravity worker to Ask
- **THEN** the bypass process stops and the next turn starts with approvals

### Requirement: Verified mode
The server SHALL verify the required worker mode before the first prompt, on reload and before prompting after a policy change. An unavailable, unconfirmed or mismatched mode prevents prompting. Unexpected mode drift ends the connection. Managed modes cannot be set through ordinary session controls. Task history records the last verified mode and label.

#### Scenario: Missing report
- **WHEN** an adapter acknowledges a mode request without confirming the required mode
- **THEN** the Task records the failure without sending the brief

### Requirement: Claude configuration
Claude workers SHALL use project settings and only the MCP servers supplied at launch. User instructions and settings, ancestor instructions, project and personal MCP discovery, plugin MCP discovery, Claude account connectors and cloud plugin and skill sync are excluded. Temporary shell files use session scratch.

#### Scenario: Project MCP file
- **WHEN** the worktree declares a separate MCP server
- **THEN** Claude's strict launch excludes it

### Requirement: Codex configuration
Codex workers SHALL disable Apps, connectors, plugins, hooks, notification commands, skill MCP installation, login shells, shell snapshots and shell profile loading. Servers named in user configuration are disabled even on a project name collision. Other project declarations remain possible. Worktree trust is temporary. Unreadable or invalid user configuration blocks startup without exposing its contents.

#### Scenario: Shared name
- **WHEN** a project MCP entry shares a name with a personal entry
- **THEN** that server stays disabled

### Requirement: Writable state
Only the worker's own adapter SHALL receive state exceptions. Shared cache exceptions cover npm _cacache and _logs and the Bun cache in Library/Caches. Named writable entries that resolve elsewhere are excluded. Adapter configuration, credentials and instruction files remain protected.

#### Scenario: Linked cache
- **WHEN** a named writable cache is a symlink to a different location
- **THEN** the exception does not grant writes there

### Requirement: Claude state
Under the configured Claude home or its default the worker SHALL be allowed to write projects, session-env, todos, shell-snapshots and statsig, the sibling lock, OAuth refresh and storage write locks and owner markers. The Claude CLI Node cache is also writable. Settings, hooks, agents, commands, skills, plugins and MCP configuration stay protected.

#### Scenario: Settings change
- **WHEN** a Claude worker tries to persist a local setting in its user configuration
- **THEN** the write fails

### Requirement: Codex state
Under the configured Codex home or its default the worker SHALL be allowed to write sessions, tmp, cache, log, logs-prefixed entries, thread-writer-locks, session index and lock, model cache, installation identifier and top-level SQLite state. User config, rules, instructions and authentication stay protected.

#### Scenario: Session persistence
- **WHEN** Codex needs a thread lock and a session record
- **THEN** both can be written without granting writes to user config

### Requirement: Pinned adapters
Worker npx launches SHALL require an exact package version. The server installs without lifecycle scripts and verifies the manifest name, version and executable inside the install before sharing it read-only by package, platform and architecture. It rejects a relative, symlinked, foreign-owned, group- or world-writable cache root or one overlapping protected repository or server paths.

#### Scenario: Unsafe override
- **WHEN** the shared adapter directory resolves through a symlink
- **THEN** the launch is refused

### Requirement: Scratch cleanup
The server SHALL release worker and confined check scratch after use and sweep after startup reconciliation and hourly. It checks ownership and real directories directly under the temporary root, preserves live use and unfinished local work, and can reclaim marked orphans after five minutes and unregistered legacy orphans after 24 hours.

#### Scenario: Another live server
- **WHEN** a marked directory belongs to a live server with existing data
- **THEN** the orphan sweep leaves it alone

### Requirement: Worker probe
The manual probe SHALL distinguish adapter mode and a completed local command without permission requests from server-driven checks of HTTPS, protected writes and reads, Git push, Docker and private scratch. It checks MCP status separately. The optional write report compares metadata in watched locations and reports incomplete scans or edits.

#### Scenario: Adapter declines
- **WHEN** the agent refuses its local command
- **THEN** the probe can still report the earlier sandbox checks

### Requirement: Credential probe
The probe SHALL skip its GitHub credential check if gh is absent. Otherwise it requires failed CLI and Git lookups, no returned Git password or credential and no matching GitHub CLI Keychain item. It reports the outcome without credential contents or changing logins.

#### Scenario: Inactive account
- **WHEN** a matching Keychain item remains although the CLI lookup fails
- **THEN** the check fails

### Requirement: Configured container endpoints
The worker policy MUST also deny Unix and TCP endpoints named by the server or launch DOCKER_HOST or saved in the Docker CLI's contexts at launch. A TCP endpoint is denied by port. Remote endpoints on ports 80 and 443 are excepted. Unreadable context data does not block the launch.

#### Scenario: Saved context
- **WHEN** a Docker CLI context names a socket outside the default locations
- **THEN** the worker cannot connect to it

#### Scenario: Local TCP daemon
- **WHEN** DOCKER_HOST names a TCP port on this host
- **THEN** the worker cannot connect to that port and other ports still work

### Requirement: Signals
Coordinators, workers, confined checks and the coordinator's reading commands SHALL be able to signal only processes inside their own sandbox.

#### Scenario: Someone else's server
- **WHEN** a worker runs a kill by name that matches a server the person started
- **THEN** the worker's own processes stop and the person's server keeps running

### Requirement: Other processes
Every confined role SHALL be denied the environment, memory and process details of processes outside its own sandbox, and SHALL still manage its own. Another process's command line can stay visible to the system's process search.

#### Scenario: Key in another process
- **WHEN** a worker asks for the environment of the person's server
- **THEN** it is denied, and the same request for the worker's own child works

### Requirement: Shell temporary files
A worker's shell SHALL have writable locations for its here-documents and for the test report that the Board's test command writes.

#### Scenario: Here-document
- **WHEN** a worker writes a file with a here-document in zsh
- **THEN** the command works without a workaround

### Requirement: Processes left behind
When a worker's session, a confined check or the coordinator's session ends, the server SHALL stop the processes still running in its sandbox, also those that left its process group. After a restart it does the same for sessions that ended with the server. It stops only processes it can attribute to that sandbox and logs what it stopped.

#### Scenario: Test server survives its test
- **WHEN** a worker's test starts a web server that keeps running and the Task is merged
- **THEN** the web server is stopped and its port is free

#### Scenario: The person runs the same program
- **WHEN** the person runs the project's server from their own terminal at that time
- **THEN** it keeps running

### Requirement: Other checkouts
A Task worker and a confined check SHALL NOT change or read any checkout that the server made except their own: every one in the checkout folder, of any project and also made after their launch, and the earlier ones of their project. They can list the folders above their own. A coordinator SHALL NOT change a checkout in the checkout folder.

#### Scenario: Another project's checkout
- **WHEN** a worker reads or writes a file in another project's checkout
- **THEN** the system denies it

### Requirement: Checkouts and profile checks
A check of an agent profile has no checkout of its own. It SHALL NOT change or read any, in the checkout folder or in any project's earlier place, also when its home folder lies in one.

#### Scenario: Home inside a checkout
- **WHEN** a profile check runs with its home folder inside a checkout and writes a cache there
- **THEN** the system denies it

### Requirement: Own checkout of a resumed Task
A Task worker SHALL get only the checkout of its own Task, also when it resumes and the path saved for it leads elsewhere.

#### Scenario: A link where the checkout was
- **WHEN** a Task's checkout was moved, a link to another Task's checkout lies in its old place and the Task continues
- **THEN** the worker runs in the moved checkout and can't write the other one

### Requirement: Antigravity sessions
Yggdrasill SHALL start the unmodified Antigravity CLI and SHALL NOT read, copy or pass on its sign-in. Its coordinators and workers SHALL start without the person's own MCP servers, hooks and rules, and leave the person's Antigravity settings unchanged.

#### Scenario: Free session on an account
- **WHEN** a free session on a separate Antigravity account tries to write personal Antigravity settings
- **THEN** the system denies the write and the built-in entry's free sessions keep their existing permissions

#### Scenario: Settings file that is a link
- **WHEN** the person's MCP or hooks file of Antigravity is a link to a file elsewhere and a session on an account writes through it
- **THEN** the system denies the write

#### Scenario: Person has own MCP servers
- **WHEN** the person configured MCP servers in Antigravity and a worker starts
- **THEN** the worker has only the tools Yggdrasill gives it

### Requirement: Account folders
Only sessions and checks of an Antigravity profile SHALL be able to read that profile's account folder, and a session only its sign-in. Workers of other profiles and other agents, coordinators of other profiles and the inspect tool SHALL be denied its contents and metadata, and every session the state of every other session. Nothing of a profile with its own sign-in SHALL reach the Keychain.

#### Scenario: Another worker looks
- **WHEN** a Codex worker or a worker on another Antigravity account lists the folder
- **THEN** the request fails

#### Scenario: Two sessions of one account
- **WHEN** a worker looks for the coordinator's conversation on the same account
- **THEN** the request fails

### Requirement: Package stores of a worker
Package managers that a worker starts SHALL keep their stores and caches in its scratch folder, never in the checkout, and accept the installed version as checks do.

#### Scenario: Install in the checkout
- **WHEN** a worker installs the packages of a project with pnpm
- **THEN** the Task's count of changed files doesn't grow by the store's files

### Requirement: Python environment of a worker
A worker SHALL be able to install a project's locked Python packages in its checkout, with the cache in its scratch folder. The environment folder is never counted as a change or part of a candidate.

#### Scenario: Not ignored
- **WHEN** a worker runs `uv sync` in a project whose `.gitignore` doesn't name `.venv`
- **THEN** the count of changed files and the candidate don't contain it
