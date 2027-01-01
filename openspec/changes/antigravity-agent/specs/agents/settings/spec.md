# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Autonomous eligibility
The registry and coordinator's worker list SHALL identify which agents are eligible for autonomous work. Only Claude, Codex and Antigravity SHALL be eligible. Other agents can be dispatched in any project and ask the person before acting.

#### Scenario: Ineligible worker
- **WHEN** a request selects a Gemini CLI worker while autonomy is enabled
- **THEN** the Task is created and its worker asks

### Requirement: Login state
The server SHALL ask the adapter for login status without initiating ACP authentication. Missing status support SHALL yield unknown, except for Antigravity, where an isolated session/new confirms sign-in or reports authentication required. An initial unknown reply SHALL allow up to six seconds for a definitive update within the overall deadline.

#### Scenario: Late response
- **WHEN** an adapter reports unknown and then authenticated two seconds later during the check
- **THEN** the result reports authenticated

#### Scenario: Antigravity lacks auth/status
- **WHEN** the isolated Antigravity session starts successfully
- **THEN** the check reports authenticated and uses that session's models without sending a prompt
