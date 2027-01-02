# tasks/lifecycle Specification

## Purpose

Covers how a project assigns work, routes messages, handles waits and recovers worker turns. Review and Merge govern the checked candidate.

## Requirements

### Requirement: Task identity
The server SHALL assign increasing project-local Task numbers, record the registered checkout's branch at creation and pin that branch's tip at dispatch. A detached checkout cannot create Tasks. Each dispatched Task gets its own managed branch, worktree and worker session.

#### Scenario: Queued work
- **WHEN** the target advances before ordinary dispatch
- **THEN** the worker starts from the newer tip

### Requirement: Worker selection
The server SHALL reject ambiguous or disallowed worker choices and recheck the resolved profile and model at confirmation, dispatch and delivery. A pool with no entries forbids workers. Legacy projects without a pool can use profiles outside a list. The worker must verify a selected model before receiving work.

#### Scenario: Pool changes
- **WHEN** a pending Task confirmation would use a removed choice
- **THEN** the confirmation cannot dispatch a different worker

### Requirement: Feature overlap
The server SHALL reject unknown Board features and allow unscoped work. It SHALL flag overlap with other open, non-landing Tasks when scoped paths match a common file, coincide or include one another as literal paths. Both Tasks get the warning and creation can proceed.

#### Scenario: Shared path
- **WHEN** two Tasks name features mapped to the same file
- **THEN** the server records the overlap and posts a creation card

### Requirement: Additional Tasks
In a turn the person started, the coordinator SHALL create Tasks without a confirmation. In a wake, after two Tasks in any contributing request chain, the server asks before creating another. A repeated identical proposal under the same primary request reuses its open confirmation. Acceptance creates the Task after revalidation. Declining creates none. Both decisions queue the result for the coordinator.

#### Scenario: Agreed plan
- **WHEN** the person answers a plan of four Tasks with "go"
- **THEN** all four are created and nothing more is asked

#### Scenario: No decision
- **WHEN** the person answers the confirmation with unrecognized text
- **THEN** the server rejects the answer and leaves the question open

### Requirement: Capacity
The server SHALL default to two occupied worker slots per project. Active worker turns and approval waits occupy capacity. Dependency waits, questions after a turn ends and integration do not. Lowering the limit below occupancy returns 409.

#### Scenario: Approval pending
- **WHEN** one worker awaits approval at a limit of one
- **THEN** another queued worker waits

### Requirement: Prerequisites
A Task SHALL wait until each of its prerequisites in the project has merged or can be built on. A failed, cancelled, discarded or integration-blocked prerequisite makes the wait coordinator-owned and queues a wake naming the blocker and cause. Continuing a parked prerequisite restores the ordinary dependency wait when its turn starts.

#### Scenario: Failed retry
- **WHEN** a prerequisite pauses after an unsuccessful automatic repair
- **THEN** its dependent stays waiting and reports that prerequisite as failed

#### Scenario: Prerequisite is Ready
- **WHEN** the only prerequisite is Ready with passed checks and an approved review
- **THEN** the dependent starts without a Merge

### Requirement: Composer destination
Only a leading # followed by decimal digits, a colon or whitespace, and nonblank text SHALL route automatically after trimming for recognition. A missing Task returns 404 and an unavailable Task returns 409 without recording or rerouting. Explicit coordinator sends bypass address parsing and permission hints and preserve text and Board anchors.

#### Scenario: Address or mention
- **WHEN** the person sends “#2: fix this” and then “please check #2”
- **THEN** only the first goes straight to Task 2

### Requirement: Task delivery
Direct, routed and coordinator messages SHALL queue durably behind current work. Only acceptance of the prompt by the server marks delivery. The server rechecks the destination and queue before acceptance. Landing, terminal, stopping, host-checking and recovery-blocked Tasks refuse messages. An ordinary coordinator user turn steering a Task links its route to the originating message.

#### Scenario: Worker busy
- **WHEN** a person sends a follow-up during a worker turn
- **THEN** it stays queued until accepted for a later turn

### Requirement: Reassignment
Only a queued route SHALL move. Moving it to another eligible Task retains the message identities and records the previous destination. Redirecting a person's route to the coordinator cancels worker delivery and queues the original text and anchors once. Coordinator-authored routes cannot return to the coordinator.

#### Scenario: Already delivered
- **WHEN** the person reassigns a settled route
- **THEN** the server returns 409

### Requirement: Candidate preemption
A queued follow-up SHALL supersede review immediately. A Ready candidate stays current until the worker accepts delivery. Queued follow-ups block Merge, retest and host checks. Prior Ready cards retain their evidence.

#### Scenario: Route moved away
- **WHEN** a queued follow-up leaves a Ready Task before delivery
- **THEN** the original candidate remains eligible for Merge

### Requirement: Worker questions
A worker SHALL be able to ask the person a question only during an active Task turn. A linked answer settles the card once and queues a worker message. Answers precede ordinary follow-ups, preserving submission order within each group. The ledger retains original submission order.

#### Scenario: Earlier follow-up
- **WHEN** a routed message is waiting when the person answers a worker question
- **THEN** the worker receives the answer first

### Requirement: Approval decisions
The server SHALL share one managed approval across conversation, Task where applicable and session. A person's decision must select an offered option on the pending request. An unknown option returns 400 and a settled card returns 409. Recognized typed permission replies in ordinary conversation point to pending cards without granting permission or starting a coordinator turn.

#### Scenario: Typed consent
- **WHEN** the person types “yes” with permissions pending
- **THEN** the requests remain open

### Requirement: Wait ownership
Each wait SHALL identify its reason, owner, start and next check. Approval and input waits belong to the person, with approval taking priority. An ordinary dependency wait names the prerequisite. The server resumes scheduling when the blocking decisions settle.

#### Scenario: Two open decisions
- **WHEN** a worker awaits both a permission and an answer
- **THEN** settling only the permission leaves an input wait

### Requirement: Watchdog
The server SHALL post one open alert per reason after three minutes without worker activity, five minutes awaiting approval or input, or thirty minutes Ready. A silent worker also triggers a coordinator wake. Dependency waits and integration do not trigger worker inactivity alerts. The watchdog uses recorded activity without asking the worker.

#### Scenario: Activity resumes
- **WHEN** a stalled worker reports a tool call
- **THEN** the inactivity alert clears

### Requirement: Worker completion
The server SHALL direct workers to leave edits unstaged, check worktree and base, reject detected worker changes to the Board file and commit remaining work on the managed branch. When ready for integration it posts the worker base, tip and diff summary and releases worker capacity. The Task remains working through integration.

#### Scenario: Worker finishes
- **WHEN** the worker ends normally with edits and no pending follow-up
- **THEN** the server records its committed tip before checking the candidate

### Requirement: Worker failure
A terminal worker failure SHALL mark queued deliveries failed, close open questions, post the diagnostic, notify the coordinator and close the worker. The failed Task retains its history.

#### Scenario: Unverified mode
- **WHEN** required mode verification fails at launch
- **THEN** no brief is delivered and the Task records why it failed

### Requirement: Cancellation and discard
Cancel SHALL stop queued, working, waiting, reviewing or interrupted Tasks and retain the worktree. Discard SHALL remove the managed worktree for stopped queued, Ready, failed, interrupted or cancelled Tasks. Both cancel outstanding deliveries, retain history and return the existing result on a repeat. Other states are refused.

#### Scenario: Keep work
- **WHEN** the person cancels a working Task and later discards it
- **THEN** the checkout remains until discard and committed evidence survives

### Requirement: Restart verification
On restart the server SHALL check recorded worktree identity, base ancestry and completed branch tips before continuing open work. Unverifiable work is interrupted and blocked pending repair and restart. An accepted worker turn interrupted by restart stays in History. Queued deliveries retain their identities and can continue after resumption or a new message.

#### Scenario: Changed branch
- **WHEN** a completed worker branch moved while the server was down
- **THEN** the server refuses further messages until recovery

### Requirement: Task evidence
Task detail SHALL provide messages in submission order, cards in conversation order and, when available, a patch from dispatch base to worker tip or tested target to candidate. The server redacts known launch and stored profile credentials from both patches and keeps committed tips available after discard.

#### Scenario: Historical work
- **WHEN** a committed Task is discarded
- **THEN** its patch can still be read

### Requirement: Task notices
The server SHALL post Task facts into the project conversation itself, without prompting the coordinator to report them: creation, routed messages, worker completion, Ready, failure, stall, base behind, rebuild after a moved target and Merge. Approval and question cards go directly to the person.

#### Scenario: No coordinator
- **WHEN** a Task reaches Ready while no coordinator is connected
- **THEN** the conversation still shows its Ready card

### Requirement: Outcome history
The server SHALL append project outcomes in order for failed attempts, Ready, landing completion, cancellation and discard, identifying attempts and causes when available. Automatic repair retains the preceding rejection. Host results and Merge refusals on Ready Tasks leave that log unchanged.

#### Scenario: Repair succeeds
- **WHEN** a failed candidate is replaced by a Ready candidate
- **THEN** the earlier failure remains visible

### Requirement: Messages before the first turn
A worker's first prompt SHALL contain the brief and every message waiting for the Task, in order, and state that the messages override the brief where they differ. In later turns all waiting messages SHALL also arrive together, answers to the worker's questions first, with their sender and time.

#### Scenario: Change of mind before the start
- **WHEN** a Task waits for another and gets a message that changes a requirement
- **THEN** its worker starts with the brief and the change, and builds the changed version first

#### Scenario: Restart
- **WHEN** the server stops after the prompt was accepted
- **THEN** none of its messages is delivered again

### Requirement: Worker writes the commit message
The server SHALL give the worker a tool to set the subject and body of the Task's commit, and direct it to describe the whole change so far, including the person's later instructions, in the language and style of the repository: its contribution guide, then recent subjects, else English. A later turn replaces the message.

#### Scenario: Instruction in a later turn
- **WHEN** the person adds a requirement with `#n` and the worker finishes another turn
- **THEN** the message covers the change as a whole and not only the last turn

### Requirement: Place of worker checkouts
The server SHALL create checkouts for workers and integration outside the project folder and outside any `.git` folder, so that the project's tools treat them like an ordinary clone. Checkouts that exist from earlier versions SHALL keep working until their Task ends. Cleanup and recovery cover both places.

#### Scenario: Tool that refuses files under .git
- **WHEN** a worker runs the tests of a project whose tools refuse to read below `.git`
- **THEN** they run without a change to the project

#### Scenario: Task from before
- **WHEN** the server is updated while a Task has a checkout in the earlier place
- **THEN** the Task continues there, can be merged, and its checkout is removed afterwards

### Requirement: Integration checkout after Merge
Once a Task has merged, the server SHALL remove its idle, Git-listed integration checkout and installed packages. It SHALL log a failure without delaying the Merge and retry at startup in both checkout locations. If Git lists more than one checkout with the requested ID in those locations, the server SHALL report the ambiguity and remove none.

#### Scenario: Checkout in use
- **WHEN** a session still uses the checkout at Merge and has ended by the next start
- **THEN** startup removes the checkout and the Board results, Task diff and ability to revert the commit remain available

### Requirement: Activity of a running Task
While a worker's turn runs, its Task SHALL say whether the worker is thinking or which kind of tool it uses, which kind of step it finished last and when, when the last sign of any kind arrived from it, and how many files its checkout has changed. The activity ends with the turn. It SHALL NOT contain commands, paths or any other content.

#### Scenario: Long first turn
- **WHEN** a worker runs commands for several minutes
- **THEN** the Task reports the kind of its current tool, and nothing after the turn ended

#### Scenario: Silent minute
- **WHEN** a worker edited four files and then nothing arrives from it for a minute
- **THEN** the Task reports thinking, an edit as the last step with its time, a last sign a minute ago, and four changed files

#### Scenario: Three minutes of thoughts
- **WHEN** a worker uses no tool for three minutes but sends thoughts
- **THEN** the time of its last sign stays a few seconds old

### Requirement: Building on unmerged work
A Task SHALL build on an unmerged prerequisite only when that one is Ready with a clean confined check, an approved review and, if attached, passed acceptance, and has no waiting message, running host check or open decision. The worker then starts on exactly that candidate.

#### Scenario: No checks configured
- **WHEN** the prerequisite is Ready with unavailable checks
- **THEN** its dependent waits for the Merge

#### Scenario: Skips known from the target
- **WHEN** the prerequisite is Ready and skips only what the target skips
- **THEN** its dependent starts

#### Scenario: Message to the prerequisite
- **WHEN** a message waits for a Ready prerequisite
- **THEN** nothing new starts on it

### Requirement: One line of unmerged work
A Task with several unmerged prerequisites SHALL start only when one of their candidates contains all the others. It then builds on that one.

#### Scenario: Two prerequisites side by side
- **WHEN** a Task needs #2 and #3, both are Ready and neither builds on the other
- **THEN** it waits until one of them has merged and the other was rebuilt on it

### Requirement: Limits of unmerged work
At most five unmerged Tasks SHALL form a line, and at most six Tasks of a project build on unmerged work at a time. Queued work that builds on nothing unmerged goes first when slots are short. A Task held back by a limit says which one.

#### Scenario: Sixth in line
- **WHEN** a Task depends on the fifth unmerged Task of a line
- **THEN** it waits for a Merge and says that the line is full

### Requirement: Change below a Task
When a Task is reworked, gets a message or is rebuilt, each Task built on its earlier candidate SHALL leave Ready at once, drop its running checks and review, and wait for it. A worker that runs there finishes its turn, and one cut short is finished on the same checkout first. Results for an older base are dropped, also after a restart.

#### Scenario: Rework at the bottom
- **WHEN** the lowest of four Ready Tasks gets a message
- **THEN** the other three wait for it and none of them can be merged

#### Scenario: Message withdrawn
- **WHEN** the waiting message is taken back before the worker got it
- **THEN** the Tasks above are Ready again without a rebuild

### Requirement: Moving onto the changed work
Once the changed Task can be built on again, the server SHALL rebuild each Task above it in order from that Task's own changes alone, without a worker turn. The Task's checkout moves with it and its earlier commits are kept. Work that was removed below doesn't return, also after a failed rebuild or a restart. A conflict goes to the ordinary repair.

#### Scenario: File dropped below
- **WHEN** a rework of #2 removes a file it had added and #3 never touched it
- **THEN** the new candidate of #3 doesn't contain the file

### Requirement: End of a prerequisite that was built on
When a Task that others build on is discarded, cancelled or fails, those others SHALL keep their work, and the coordinator is woken once for the whole line. A worker that runs there finishes its turn first; the update says which Tasks still run and which wait. The coordinator can move a Task's own work to the branch, with fresh checks and review, or discard it.

#### Scenario: Lowest Task discarded
- **WHEN** the person discards #2 and three Tasks build on it
- **THEN** the coordinator gets one wake naming the three, and nothing of them is lost or merged

#### Scenario: Next one is running
- **WHEN** #4 is discarded while #5 works on top of it and #6 waits
- **THEN** the update says that #5 still works and #6 waits

### Requirement: Diff of a running Task
While a Task has no candidate, its diff SHALL show what its checkout holds at that moment against its base, including uncommitted and new files, and say that it isn't finished. Reading it doesn't change the checkout.

#### Scenario: Worker still writing
- **WHEN** the worker has written three new files and committed nothing
- **THEN** the Task's diff lists the three files and is marked as unfinished

### Requirement: Interrupted Task in the coordinator's hands
An interrupted or failed Task SHALL say that the coordinator handles it while the wake about it waits for the coordinator or the coordinator works on it. Otherwise it needs the person.

#### Scenario: Coordinator repairs the test command
- **WHEN** a Task's checks can't run and the coordinator is woken to look at it
- **THEN** the Task doesn't count as needing the person

#### Scenario: Coordinator does nothing
- **WHEN** the coordinator's turn ends and the Task is still interrupted
- **THEN** it needs the person

### Requirement: Time a Task has been worked on
A Task SHALL say when its first worker turn started. Time it waited for a slot or another Task before isn't part of it.

#### Scenario: Second in a line
- **WHEN** #3 was created with #2, waited seven minutes for it and has been working for one minute
- **THEN** it is shown as working for one minute

### Requirement: Move that outlasts a repair
Once the coordinator has moved a Task's own work to the branch, the server SHALL carry it out also when a repair, a check or a restart comes in between. The Task's candidate then holds its own changes only, never those of an ended Task below.

#### Scenario: Discard during a conflict repair
- **WHEN** #2 is being repaired after a conflict with #1, and #1 is discarded and #2 moved to the branch
- **THEN** #2's next candidate is built on the branch and doesn't contain what #1 added

### Requirement: Waiting for a Task that has ended
When a Task ends that others build on, the coordinator SHALL be woken for them also if they were already blocked for another reason.

#### Scenario: Paused and then discarded
- **WHEN** #2 waits because #1's repair is used up, and the person discards #1
- **THEN** the coordinator is asked what happens to #2

### Requirement: Work after waiting for the person
The time a worker has worked SHALL start anew when a Task that was Ready goes back to work.

#### Scenario: Conflict an hour later
- **WHEN** a Task was Ready for an hour and the person's Merge meets a conflict
- **THEN** the repair shows seconds, not an hour
