## ADDED Requirements

### Requirement: Tree in a narrow window
When the map area is too narrow for three readable columns, the Tree SHALL become one column: each branch followed by its features in place order, with names on up to two lines, the same marks, selection, filters and keyboard use, and no sideways scrolling. Features are moved through the Move dialog there. Wider map areas keep the three columns.

#### Scenario: Phone width
- **WHEN** the person opens the Board in a window 400 px wide
- **THEN** every branch and feature name is readable and none overlaps another

#### Scenario: Window grows
- **WHEN** the window becomes wide again while a feature is selected
- **THEN** the three columns return and the feature is still selected
