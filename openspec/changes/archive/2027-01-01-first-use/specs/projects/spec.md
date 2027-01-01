# Spec Delta

## ADDED Requirements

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
