## MODIFIED Requirements

### Requirement: Unverified passes of a branch
A branch's status line SHALL give the number of its samples that passed, proven or not, and name proven ones on their own when there are any. That a pass has no independent proof is told where a feature or a sample is opened.

#### Scenario: Nothing verified
- **WHEN** a branch has three passing samples and none is verified
- **THEN** its line says that three passed

## ADDED Requirements

### Requirement: Menu over the map
A click on the map while the More menu is open SHALL close the menu and do what it would have done without it.

#### Scenario: Node under the open menu's side
- **WHEN** the menu is open and the person clicks a visible feature
- **THEN** the menu closes and the feature opens
