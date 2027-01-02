## ADDED Requirements

### Requirement: Agreeing with one click
A question that carries a short answer SHALL show it as one button beside the reply field. A click sends it as the answer. With text in the field, only that text is sent.

#### Scenario: Recommended plan
- **WHEN** the person clicks the button
- **THEN** the card closes with that answer, as if it had been typed

### Requirement: Height of a question card
A question card SHALL grow with its text as far as the window allows, leaving the newest message, the reply field and the composer in view, before its text scrolls.

#### Scenario: Plan of sixteen lines
- **WHEN** a plan of sixteen lines arrives in a 1440×900 window
- **THEN** all of it is readable without scrolling inside the card
