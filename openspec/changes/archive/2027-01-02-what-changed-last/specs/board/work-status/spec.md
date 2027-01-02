## ADDED Requirements

### Requirement: Own features of a Task
A Task that names features on the Board SHALL count in Working and Merged only for those, and in Merged also for a feature whose completion names its candidate. Other features it touches are listed with it as also touched and count in no filter because of it; while it runs, they aren't shown as being worked on. A Task that names none is linked by what it touches.

#### Scenario: Shared file
- **WHEN** a running #1 changes a file that also belongs to a feature only the waiting #2 names
- **THEN** that feature is in Planned and not in Working, and #1 lists it as also touched

#### Scenario: Comments beside sign in
- **WHEN** a merged Task that names "comments" also changed a file of "sign in"
- **THEN** "sign in" doesn't list it among the Tasks that built it

### Requirement: Time of a Merge
The scene SHALL give each merged Task the time of its Merge, if known.

#### Scenario: Five merged Tasks
- **WHEN** five Tasks have merged
- **THEN** the scene tells which one was the last
