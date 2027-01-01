# agents/settings Specification

## Purpose

Covers launch profiles and secrets, login and model checks, and the coordinator and worker choices available to each project.

## Requirements

### Requirement: Default profiles
Every available agent SHALL have a read-only default profile with no profile environment overrides. Unavailable agents SHALL have no generated default.

#### Scenario: Delete a default
- **WHEN** a client tries to delete an available agent's default profile
- **THEN** the server answers 409

### Requirement: Custom profiles
The person SHALL be able to create, list, read, edit and delete named profiles for a registered agent. Names SHALL be nonblank and environment keys unique, nonempty and free of equals signs and null characters. Values SHALL exclude null characters.

#### Scenario: Duplicate key
- **WHEN** two entries in a new profile use the same key
- **THEN** the server answers 400 without saving the profile

### Requirement: Secret values
Profile reads and save responses SHALL mask secret values and indicate whether a value is stored. Retaining a secret key with a masked or omitted value SHALL preserve it for launch. Removing the entry or profile SHALL remove the stored value.

#### Scenario: Edit another setting
- **WHEN** the person saves the returned mask while changing the profile name
- **THEN** the next launch still receives the original secret

### Requirement: Private secret storage
The server SHALL store profile secrets separately from public profile data with owner-only read and write permissions. It SHALL reject a symbolic link in place of the secrets file.

#### Scenario: Overly broad access
- **WHEN** startup finds an existing regular secrets file readable by other users
- **THEN** the server restricts it to its owner

### Requirement: Redacted agent output
The server SHALL mask the session's known secret values in session transcript prompts, streamed agent text, plan entries, tool output and permission descriptions. It SHALL handle a secret split across consecutive chunks of one reply.

#### Scenario: Split value
- **WHEN** an agent echoes a profile token in two consecutive chunks of one message
- **THEN** the transcript contains a mask in place of the token

### Requirement: Default permission mode
A fresh free agent session SHALL try the profile's default permission mode before accepting prompts and report an unavailable or rejected default without failing startup for that reason. Loading existing context SHALL retain the agent's reported mode. Saving an empty default SHALL clear it.

#### Scenario: Reload
- **WHEN** the saved agent session reports a mode different from the profile default
- **THEN** the server keeps the reported mode

### Requirement: App defaults
Until a project saves a coordinator or first activates one for a message, settings and conversation reads SHALL reflect current app defaults. Activation SHALL copy the defaults with the user turn. Later app edits SHALL leave configured projects and their confirmed providers intact.

#### Scenario: Change the defaults
- **WHEN** the person changes app defaults after sending the first message in one of two previously unconfigured projects
- **THEN** only the project still awaiting configuration follows the new defaults

### Requirement: Passive selection
Registering or reading a project SHALL NOT launch a coordinator. Saving project agent settings SHALL require one coordinator and defer a changed selection's launch until a person sends a message, including after restart. A message requiring a coordinator when none is configured SHALL receive 409.

#### Scenario: New model
- **WHEN** the person saves a different explicit coordinator model on the same profile while idle
- **THEN** the old session is retired and the new choice has no live session until a message arrives

### Requirement: Coordinator capability
Coordinator selection SHALL require evidence of HTTP or stdio MCP support. For Claude and Codex the server SHALL presume support when the check is missing or failed. Coordinator startup SHALL verify support before sending any prompt.

#### Scenario: Unknown adapter
- **WHEN** an available adapter other than Claude or Codex is selected with no check and no model override
- **THEN** the server answers 409 and requests a check

### Requirement: Worker choices
A project SHALL allow several models of one worker profile. The coordinator SHALL be able to list configured profile and model choices without their environment. An omitted pool SHALL impose no pool restriction and an empty pool SHALL allow no workers.

#### Scenario: Coordinator only
- **WHEN** the person saves an empty pool
- **THEN** the list is empty and worker creation is refused

### Requirement: Worker selection
The server SHALL reject ambiguous or out-of-pool worker requests and store the resolved choice with the Task. It SHALL recheck the pool at confirmation and dispatch, without substituting another allowed model.

#### Scenario: Two models
- **WHEN** a request names only a profile with two pool entries
- **THEN** the server asks for a model

#### Scenario: Choice removed
- **WHEN** the pool drops the chosen model while a third Task awaits confirmation
- **THEN** confirmation fails with 409

### Requirement: Autonomous eligibility
The registry and coordinator's worker list SHALL identify which agents are eligible for autonomous work. Only Claude, Codex and Antigravity SHALL be eligible. Other agents can be dispatched in any project and ask the person before acting.

#### Scenario: Ineligible worker
- **WHEN** a request selects a Gemini CLI worker while autonomy is enabled
- **THEN** the Task is created and its worker asks

### Requirement: Model precedence
An explicit model SHALL take precedence over the profile model, followed by the agent default. Selecting a model SHALL leave the profile intact. The session SHALL record the requested model when one is specified.

#### Scenario: One profile, two models
- **WHEN** a person chooses a different model for the coordinator than the profile specifies
- **THEN** the session requests the chosen model and the profile keeps its original model

### Requirement: Model identifiers
A model identifier SHALL contain 1 to 200 ASCII letters, digits or characters from `._:/@+-`. The server SHALL allow a syntactically valid model to be supplied directly for an agent with a model argument or environment mapping.

#### Scenario: Invalid choice
- **WHEN** a proposed model contains spaces or a newline
- **THEN** the server rejects the choice with 400

### Requirement: Model verification
When an agent offers an ACP model selector, the server SHALL set a requested model and require a matching response before prompting on creation or reload. With no selector or launch mapping the server SHALL refuse a model override.

#### Scenario: Different response
- **WHEN** an adapter reports a different model after selection
- **THEN** startup fails and the agent does not receive the prompt

### Requirement: Isolated profile check
A profile check SHALL run in a disposable directory with Task worker isolation, without a prompt or persistent project session. Claude checks SHALL disable hooks and personal connectors. If isolation cannot be established the server SHALL return a failed check.

#### Scenario: No sandbox
- **WHEN** the host cannot provide the required filesystem sandbox
- **THEN** the check reports an error without launching an unconfined agent

### Requirement: Check scheduling
A requested check SHALL refresh the result or join a pending check of the same profile. At most four checks SHALL run at once. The default 20-second deadline SHALL include time spent waiting for a slot.

#### Scenario: Timeout
- **WHEN** a check runs out of time waiting for an adapter
- **THEN** the result reports a timeout and unknown login state

### Requirement: Login state
The server SHALL ask the adapter for login status without initiating ACP authentication. Missing status support SHALL yield unknown, except for Antigravity, where an isolated session/new confirms sign-in or reports authentication required. An initial unknown reply SHALL allow up to six seconds for a definitive update within the overall deadline.

#### Scenario: Late response
- **WHEN** an adapter reports unknown and then authenticated two seconds later during the check
- **THEN** the result reports authenticated

#### Scenario: Antigravity lacks auth/status
- **WHEN** the isolated Antigravity session starts successfully
- **THEN** the check reports authenticated and uses that session's models without sending a prompt

### Requirement: Login and selection
A signed-out result SHALL stop model discovery and provide a filtered login hint without account fields. Saving that profile as an agent choice SHALL be blocked until the result changes or is invalidated. Authenticated, login unnecessary and unknown states SHALL pass the login condition.

#### Scenario: Signed out
- **WHEN** a person selects an otherwise eligible agent with a current signed-out result
- **THEN** the server answers 409 and requests sign-in and a recheck

### Requirement: Model discovery
Profile checks SHALL prefer the adapter's session options and otherwise look for a model selector in a new isolated session, subject to the Gemini login exception. The result SHALL filter unsafe labels and invalid model identifiers.

#### Scenario: Adapter offers options
- **WHEN** a signed-in adapter provides model choices without a session
- **THEN** the check returns the safe choices without opening a new session

### Requirement: Gemini login isolation
A Gemini profile check SHALL use a disposable Gemini home and skip the new-session fallback when the adapter cannot report login status. A normal free session SHALL retain its configured Gemini home.

#### Scenario: Older Gemini adapter
- **WHEN** the adapter offers neither login status nor session options
- **THEN** the check returns unknown without starting a session to retry login

### Requirement: Check invalidation
Cached reads SHALL return only the latest matching result per profile for this server launch. Editing or deleting the profile or completing a normal turn without output SHALL invalidate the result and prevent a pending check from repopulating it.

#### Scenario: No output
- **WHEN** a checked profile produces an empty normal turn
- **THEN** its check disappears without inferring sign-out or triggering a new check

### Requirement: Prompt diagnostics
For a failed agent prompt the server SHALL prefer a specific ACP diagnostic, then the last agent reply, then recent standard error. It SHALL redact known secrets before shortening the prompt error to at most 500 characters.

#### Scenario: Long diagnostic
- **WHEN** the adapter returns a long reason that includes a session secret
- **THEN** the recorded error fits the limit and hides the secret

### Requirement: Quota failures
When a prompt failure indicates a quota, rate, credit or spend limit, by its error code or its text, the server SHALL identify it as such, report the chosen model or agent default and suggest choosing another model in the profile. It includes when the limit resets if the adapter reports a plausible time.

#### Scenario: Credits depleted
- **WHEN** the adapter reports exhausted usage credits
- **THEN** the error includes model guidance

#### Scenario: Ordinary failure
- **WHEN** the adapter reports an unrelated prompt error
- **THEN** the error omits quota guidance

#### Scenario: Known reset
- **WHEN** the adapter reports a usage limit that resets in two hours
- **THEN** the error includes that time

#### Scenario: Spend limit
- **WHEN** the adapter reports error code -32003 with a text that names only a monthly spend limit
- **THEN** the error includes model guidance

### Requirement: First worker
When the person chooses a project's first coordinator and no worker choice was ever saved for it or in the defaults, the server SHALL also save that profile and model as the project's worker, if it can be one. The first coordinator chosen in the defaults SHALL become the default worker by the same rule.

#### Scenario: New project
- **WHEN** the person picks Claude Code as the coordinator of a new project and nothing else
- **THEN** the coordinator can dispatch Tasks to Claude Code

#### Scenario: Chosen in the defaults
- **WHEN** the person picks the first default coordinator and no worker list was ever saved in the defaults
- **THEN** a new project can dispatch Tasks to that agent

#### Scenario: Coordinator only on purpose
- **WHEN** the person saved an empty worker list before
- **THEN** it stays empty

### Requirement: Readable failure reason
The reason that the conversation gives for a failed turn SHALL leave out the server's own prefix, a leading "Internal error" and trailing JSON data, unless nothing else is left. The session's History keeps the full redacted text.

#### Scenario: Provider error with data
- **WHEN** a turn fails with "Internal error: API Error: 400 rejected" followed by JSON data
- **THEN** the conversation gives the reason "API Error: 400 rejected"

### Requirement: Clearing a profile's model
An empty model in a profile SHALL mean no model. Saving a custom profile with an empty model removes the earlier one, and the profile uses the agent's default.

#### Scenario: Model removed
- **WHEN** the person empties the model field of a profile that had a model and saves
- **THEN** the profile is saved without a model

### Requirement: Antigravity accounts
The person SHALL be able to add several named Antigravity profiles, each with its own Google sign-in, next to the built-in profile that uses the sign-in `agy` has on this computer. Each such profile SHALL have a private folder in the server data where the unmodified `agy` keeps its sign-in. The server SHALL NOT switch a session to another account by itself.

#### Scenario: Two accounts
- **WHEN** the coordinator uses one Antigravity account and a worker another
- **THEN** both run at the same time, each on its own account

#### Scenario: An account in a saved pool is signed out
- **WHEN** the coordinator lists or chooses workers
- **THEN** the account is omitted and a request naming it is refused with sign-in guidance before creating a Task or checkout

#### Scenario: Quota used up
- **WHEN** the account of a worker has no quota left
- **THEN** the Task reports it, and the person chooses what comes next

### Requirement: Signing in to an account
On request the server SHALL start `agy`'s own sign-in for the profile, return its link only if it is Google's sign-in page with the expected return address, and pass the person's code to it. A sign-in ends by success, failure, cancellation, 15 minutes or a server restart, and SHALL leave no process. Link and code SHALL NOT be logged or stored. Success SHALL require a check that confirms authentication. Only the attempt may use its folder until confirmation.

#### Scenario: Inconclusive verification
- **WHEN** the first check times out or otherwise cannot confirm or deny authentication
- **THEN** the server tries once more and reports a readable failure if still unconfirmed.

#### Scenario: Sign-in interrupted after the agent saves its result
- **WHEN** the attempt is cancelled, expires, fails verification or loses its server before confirmation
- **THEN** ordinary checks still report signed out and the attempt's folder is removed, at startup after a crash

#### Scenario: Successful sign-in
- **WHEN** the person enters the code that Google's page shows
- **THEN** the profile is signed in and its models are listed

#### Scenario: Wrong code
- **WHEN** `agy` refuses the code
- **THEN** the sign-in fails with a readable reason and can be started again

### Requirement: Antigravity conversations
An Antigravity session SHALL keep its conversation across a new connection and a server restart until it is closed. Sessions SHALL NOT share conversation state, including sessions of one account. The server SHALL remove a closed session's state, and any sign-in file a connection left in it.

#### Scenario: Restart
- **WHEN** the server restarts and a Task on Antigravity continues
- **THEN** the agent knows the earlier turns

#### Scenario: Probe on the server's data
- **WHEN** the manual worker probe runs on a data folder with existing sessions
- **THEN** it leaves those sessions untouched and removes its own state even if startup failed

#### Scenario: Load fails with the state folder still present
- **WHEN** the agent cannot start or cannot load a conversation, and the server cannot confirm that the conversation is gone
- **THEN** the session reports the failure and keeps its ID, and a Task waits interrupted with its undelivered messages for a retry

#### Scenario: State folder gone
- **WHEN** a session's state folder is missing and the first new start fails
- **THEN** the next start begins a new conversation and says that the context is lost

#### Scenario: Check loses authentication
- **WHEN** a check reports an account unauthenticated
- **THEN** even a live session refuses prompts and the next sign-in starts without the previous processes or conversations

#### Scenario: Check fails without an authentication result
- **WHEN** an account's ordinary check times out or fails
- **THEN** it preserves the signed-in state and conversations

#### Scenario: Signed out in between
- **WHEN** the person signed out of the session's account and in again
- **THEN** the session starts a new conversation and says that the context is lost

### Requirement: Signing out of an account
Signing out SHALL remove the profile's sign-in and leave every other account, and the sign-in `agy` has on this computer, as they are. It SHALL be refused with 409 while a session of the profile is working. Deleting the profile SHALL do the same and remove its folder. The built-in profile has no sign-out.

#### Scenario: Task is running
- **WHEN** the person signs out of an account on which a Task is running
- **THEN** the server answers 409 and the Task goes on
