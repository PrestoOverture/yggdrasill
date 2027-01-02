# board/editing Specification

## Purpose

Defines who can change the live Board, how concurrent edits are handled and when a Git branch receives a snapshot.

## Requirements

### Requirement: Live Board per Git branch
The server SHALL keep edits in local Git history for the registered checkout’s branch. Ordinary Board reads use that history when present and the checkout file otherwise. Saving an edit SHALL leave the branch tip, index and checkout alone.

#### Scenario: Switch back after a restart
- **WHEN** a person returns to a branch with unpublished edits
- **THEN** the edits are still live on that branch and absent from other clones of the branch

### Requirement: Starting a Board
The first edit SHALL start from the committed Board if tracked, otherwise from the checkout draft if present, otherwise from an empty Board at revision zero.

#### Scenario: Staged Board changes
- **WHEN** a person has staged edits to a tracked Board before the first agent write
- **THEN** the write starts from the committed version and leaves those staged changes intact

### Requirement: Revision conflicts
Each ordinary edit SHALL require the expected revision and advance it once. A revision mismatch SHALL return a conflict with the current revision and relevant Board data. A concurrent change to the Git branch tip or local Board tip during the write SHALL prevent that write from replacing it.

#### Scenario: Concurrent edits
- **WHEN** two agents edit the same revision in one server
- **THEN** one succeeds and the other receives the new revision

### Requirement: Whole edits and history
A saved edit SHALL appear as one complete new revision or not at all, even if the server stops during the save. The local history SHALL keep the earlier revisions.

#### Scenario: Restart during a save
- **WHEN** the server stops while an edit is being saved and then restarts
- **THEN** the branch reads either the previous revision or the complete new one

### Requirement: Unsafe checkout
The server SHALL refuse edits on a detached checkout, during a merge or rebase, with an unresolved Board conflict or through a symlinked Board path.

#### Scenario: Rebase in progress
- **WHEN** an agent tries to save during a rebase
- **THEN** the Board stays at its previous revision

### Requirement: Agent access
Board tools SHALL allow reads in read-only sessions and withhold editing tools from Task workers and read-only participants. A coordinator write SHALL require the selected session and the same active turn through authorization of the save.

#### Scenario: Stop during a write
- **WHEN** the coordinator turn ends before the final save authorization
- **THEN** the edit is rejected

### Requirement: Focused reads
Agents SHALL be able to read the Board or select one feature or a nonempty list of unique features. Combining selectors is invalid. An unknown feature SHALL cause a 404 error. For a list, the error identifies every missing feature.

#### Scenario: Focus on one feature
- **WHEN** an agent requests one feature
- **THEN** the reply limits features to that selection and retains the Board revision, settings, branches and project-wide coverage gap

### Requirement: Summary and detail
A summary SHALL give behaviour totals, sample counts by status, nonpassing samples with reasons and configured report and timeout overrides. Default detail SHALL give the behaviours and individual samples with their bindings and statuses.

#### Scenario: Mixed passes
- **WHEN** one sample is verified, one passed without proof and one is stale
- **THEN** only the stale sample appears in the attention list

### Requirement: Draft request
Drafting SHALL be a message to the project's coordinator that carries an intent. The conversation shows one line, and the server adds the instructions: inspect the project and the existing Board, reuse identities, map user-visible features, cite relations, bind existing tests in groups and set the test command, with a report where the runner can write one. The request counts as the go-ahead for writing the Board. Adding a project doesn't start it.

#### Scenario: No reporter
- **WHEN** the project's runner can't write a report the server reads
- **THEN** the draft instructions ask the agent to set the plain command, whose exit code counts

#### Scenario: Stop
- **WHEN** the person presses Stop while the Board is drafted
- **THEN** the turn ends like any other, and the button can be used again

### Requirement: Board description
Agents SHALL be able to update the trunk sentence, content language and coverage exclusions independently. The default language is English.

#### Scenario: Change the language
- **WHEN** an agent changes just the language
- **THEN** the existing trunk and excluded paths remain

### Requirement: Board branches
Agents SHALL be able to append, rename and describe branches, and remove only empty ones. Unsorted is reserved. Assigning a feature to an unknown branch SHALL fail.

#### Scenario: Occupied branch
- **WHEN** an agent requests removal while features remain
- **THEN** the server refuses and keeps the branch and its features

### Requirement: Immediate edits
Agent edits SHALL take effect immediately. Updating a feature merges behaviours and samples by identity, preserving omitted items and existing bindings. Legacy approval flags SHALL have no effect and disappear on the next edit.

#### Scenario: Rewrite a sample
- **WHEN** an agent changes a sample’s text
- **THEN** the same sample keeps its test and needs no approval

### Requirement: Protected entries
Agents SHALL be able to write and switch between intent, inference and hypothesis. They SHALL NOT create, edit, rebind or remove facts or human verdicts, or delete a feature containing either.

#### Scenario: Protected sample
- **WHEN** an agent tries to replace a verdict with an inference in a batch
- **THEN** the entire edit is rejected

### Requirement: Item removal
The server SHALL reject a missing or ambiguous removal target. When a behaviour and sample share an identity, an agent must specify which kind to remove.

#### Scenario: Shared identity
- **WHEN** the kind is omitted for a shared identity
- **THEN** the error names both kinds and neither item is removed

### Requirement: Feature mappings
The server SHALL replace a feature’s path patterns together. Mappings, coverage exclusions, bound test files and configured test and report locations must be repository-relative and remain inside the repository after resolving links.

#### Scenario: Escaping path
- **WHEN** a report would be created under a directory linked outside the repository
- **THEN** the setting is refused

### Requirement: Test binding
The server SHALL require an editable sample, existing file and full test name. Fully recognized JS and TS tests require exact suite and template names. A mismatch SHALL suggest up to three nearby names. Incomplete or unsupported source analysis permits an unverified binding.

#### Scenario: Dynamic title
- **WHEN** a test title cannot be resolved statically
- **THEN** the agent can save the binding without confirmation of the name

### Requirement: Saving test settings
Saving a test command SHALL NOT run it. The command must be one nonblank line of at most 500 characters. The working directory must exist. Timeout is 10–3600 whole seconds, default 900. Replacing the command clears omitted overrides.

#### Scenario: No report destination
- **WHEN** a standalone or batched save sets neither a report path nor a reference to $YGG_JUNIT_PATH
- **THEN** the server saves the command with a warning

### Requirement: Atomic batches
Agents SHALL be able to combine one or more edits to features, items, mappings, bindings, settings, branches, metadata and relations in order at one revision. Invalid operations abort the batch. A batch confirms its bindings only if every binding was verified.

#### Scenario: Create then bind
- **WHEN** the last operation binds a newly added sample to a missing file
- **THEN** the error identifies the operation and no part of the batch is saved

### Requirement: Acknowledging a feature
An agent SHALL be able to acknowledge an existing feature without changing its contents.

#### Scenario: No semantic change
- **WHEN** an agent acknowledges a feature at the current revision
- **THEN** the revision advances once and the feature stays intact

### Requirement: Moving a feature
A person SHALL be able to move a feature to an allocated place or the next place in an existing branch. Occupied targets swap the two features. A stale revision SHALL return 409 with the current view.

#### Scenario: Cross-branch swap
- **WHEN** a person moves a feature onto a feature in another branch
- **THEN** the displaced feature takes the original branch and place of the moving feature

### Requirement: Publication state
The Board SHALL report whether the branch has a Board file. If it does, it reports agreement for identical snapshots, counts local revisions still awaiting publication and reports divergence, with the available revisions, for independent, conflicting branch edits.

#### Scenario: Equal revision numbers
- **WHEN** a hand commit gives the tracked Board different content at the same revision as the local Board
- **THEN** the scene still reports divergence

#### Scenario: Never shared
- **WHEN** a project's branch never had a Board file
- **THEN** the scene reports a local Board and no divergence

### Requirement: Publication safeguards
Publication and divergence resolution SHALL require the branch, branch tip, local Board tip and revision the person inspected. A stale choice SHALL fail with a conflict.

#### Scenario: Another edit before confirmation
- **WHEN** the person tries to publish a snapshot after another edit
- **THEN** the server rejects the request and preserves the newer edit

### Requirement: Explicit publication
A person SHALL be able to publish pending edits in one Board-only commit under their own Git identity for the repository. The server SHALL refuse an unsafe checkout update and identify overlapping local changes. Unrelated staged changes stay staged.

#### Scenario: Unpublished work overlaps
- **WHEN** the person has uncommitted edits to the tracked Board
- **THEN** publication reports the blocking path and leaves the local Board pending

#### Scenario: Author of the publication
- **WHEN** the repository has a Git user name and email and the person shares the Board
- **THEN** the commit names that person as author and committer

### Requirement: Resolving divergence
For diverged versions the server SHALL offer keeping local edits pending or adopting the branch version. Both choices retain both histories and leave the Git branch unchanged. Divergence blocks direct publication and new integration.

#### Scenario: Keep local edits
- **WHEN** the person chooses the local Board
- **THEN** the next scene offers publication against the current branch tip

### Requirement: Edit summaries
Agent writes SHALL accept an optional nonblank single-line summary of at most 120 characters for local history. The server derives a default from the operation or batch and applies session redaction to the subject.

#### Scenario: Unnamed batch
- **WHEN** an agent updates a feature and the Board description without supplying a summary
- **THEN** the history subject names both operations

### Requirement: Draft guidance
The draft instructions SHALL request 5–12 user-visible features in 3–6 branches, each with a few samples in plain words that together cover the existing tests, content in the Board language, an outline of all branches and features with the test command as the first write, then a run of the tests, then one write per branch that binds the tests by the groups of that run. They ask for obsolete entries to be removed and unrelated files to be excluded from coverage.

#### Scenario: Gaps in tooling
- **WHEN** unmapped files support development only
- **THEN** the draft instructions direct the agent to exclude them from coverage

#### Scenario: First minute
- **WHEN** the coordinator has seen the README and the list of tests of a project without a Board
- **THEN** the instructions ask for the outline now, before the details of any branch

#### Scenario: No run
- **WHEN** the tests can't run or write no report
- **THEN** the instructions ask for the groups to be taken from the test files

### Requirement: Interrupted publication
After a restart the server SHALL finish or reverse an explicit publication that was cut short, before it accepts new Board edits or Merges for that project. If the branch advanced, the publication counts as done once. Otherwise the checkout returns to its previous state and the edits stay pending. Unrelated local changes are preserved.

#### Scenario: Stopped before the branch moved
- **WHEN** the server is killed after updating the checkout and before advancing the branch, and then restarts
- **THEN** the index and the Board file match the branch and the Board edits are still pending

#### Scenario: Stopped after the branch moved
- **WHEN** the server is killed right after advancing the branch and then restarts
- **THEN** the Board reads as published with one publication commit

### Requirement: Unsafe publication recovery
When the interrupted update is still in the checkout, and local changes since then overlap the Board file or the branch has moved elsewhere, recovery SHALL leave the checkout as it is. The next publication attempt is refused with the path in the way and what to do. The same applies while a Git lock left by the interruption prevents recovery.

#### Scenario: Edit before restart
- **WHEN** a person edits the Board file after the server was killed and before it restarts
- **THEN** their edit is intact and publishing names the Board file as needing review

#### Scenario: Git stopped as well
- **WHEN** the server and its Git commands are killed together and Git leaves its lock files behind
- **THEN** publishing asks the person to delete the lock files, and once they are gone the next attempt recovers or names the Board file

### Requirement: Changes made outside the app
While a browser is connected, the server SHALL notice within a few seconds when the checked-out branch or its tip changed outside the app, and tell connected clients that the Board changed. It starts no process while nothing changes and does not look while no browser is connected.

#### Scenario: Commit in a terminal
- **WHEN** the person commits in a terminal while the Board is open
- **THEN** the open Board receives a notice and shows the state of the new commit without a reload

#### Scenario: Nothing changes
- **WHEN** a browser stays connected and the branch doesn't move
- **THEN** no notice is sent and no Git process is started for this purpose

### Requirement: Board file deleted from the branch
When the branch no longer has the Board file, the Board SHALL count as local: its edits stay, nothing is diverged, and Merges work. The file returns only when the person commits it again.

#### Scenario: Removed by hand
- **WHEN** the person deletes the tracked Board file in a commit of their own
- **THEN** the Board shows the local edits and the next Merge works and doesn't bring the file back

### Requirement: Groups of tests
A sample SHALL be able to cover a group instead of one test: a file, a suite or class in it, or the tests of a file or suite whose names start with a prefix that ends at a separator. A write returns how many tests each group caught. A prefix that ends inside a word or catches nothing is refused with the nearest groups.

#### Scenario: File without classes
- **WHEN** an agent covers the tests of `test/test_output.py` that start with `test_grid_`
- **THEN** the sample stands for all of them, and the write says how many there are

#### Scenario: Older Board
- **WHEN** a Board without groups is read
- **THEN** its bindings work as before

### Requirement: Unbound tests as groups
For agents the server SHALL list unbound tests as files, suites and common prefixes with their counts, instead of one by one.

#### Scenario: Hundreds of tests
- **WHEN** 549 tests in nine files are unbound
- **THEN** the agent sees groups with counts that together hold all of them

### Requirement: Overview without a Board
Reading the Board of a project that has none SHALL return revision zero and an overview of the repository in at most 9,000 bytes: the start of its README, its tracked files, its test files and the test script or runner that the build configuration names.

#### Scenario: Large repository
- **WHEN** a project without a Board has 20,000 tracked files
- **THEN** the overview names folders with counts and stays within its limit

#### Scenario: Untracked file
- **WHEN** the checkout holds a file that Git doesn't track
- **THEN** the overview doesn't name it

### Requirement: Replies to Board writes
The reply to a Board write SHALL give the revision, what was applied, the identities the server created and what the agent has to act on, without repeating the texts it was sent.

#### Scenario: Whole branch
- **WHEN** an agent writes nine features with sixty samples in one call
- **THEN** the reply stays under 9,000 bytes and has the counts of each group
