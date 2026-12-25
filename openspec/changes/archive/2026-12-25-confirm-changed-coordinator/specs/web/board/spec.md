# Spec Delta

## ADDED Requirements

### Requirement: Confirming from a request button
When a request from the Board is refused because the coordinator's configuration changed, the button's failure SHALL say so and offer "Confirm and send". Confirming sends that request once and the Board stays open at the same place.

#### Scenario: Ask to configure
- **WHEN** the person clicks "Ask coordinator to configure" after the profile changed, then confirms
- **THEN** the request appears once in the conversation and the button says that it was sent

### Requirement: Double clicks
The second click of a double click in the Board's rail, and in the same way in the conversation and a Task's panel, SHALL NOT act on anything that moved under the pointer after the first click. A later, separate click works as usual.

#### Scenario: A card moves up
- **WHEN** the person double clicks "Confirm and send" and an approval card moves to that place
- **THEN** the request is sent once and the approval stays open
