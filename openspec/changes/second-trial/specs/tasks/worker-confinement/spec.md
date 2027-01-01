# Spec Delta

## ADDED Requirements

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
