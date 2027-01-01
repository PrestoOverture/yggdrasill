# Spec Delta

## ADDED Requirements

### Requirement: Failed Board draft
When drafting the Board fails, the Board SHALL show the reason in plain words with the agent and model, and offer to draft again. When another agent, model or sign-in is needed, it also offers a button that opens Settings → Agents.

#### Scenario: Usage limit
- **WHEN** the drafting agent reaches its usage limit
- **THEN** the Board says which agent and model reached the limit, when it resets if known, and offers the agent settings and another try

## MODIFIED Requirements

### Requirement: Drafting the Board
Clicking "Draft the board" SHALL start the draft with the project's coordinator agent and model, without a dialog, and name both. Without a coordinator it SHALL open Settings → Agents instead. While drafting runs, the Board shows a status bar with an "Open in History →" link and refreshes as drafting progresses.

#### Scenario: Starting a Board draft
- **WHEN** the person clicks "Draft the board" in a project whose coordinator is Codex
- **THEN** a status bar names Codex and its model, and the Board refreshes as the draft progresses

#### Scenario: No coordinator
- **WHEN** the person clicks "Draft the board" in a project without a coordinator
- **THEN** Settings → Agents opens and no draft starts
