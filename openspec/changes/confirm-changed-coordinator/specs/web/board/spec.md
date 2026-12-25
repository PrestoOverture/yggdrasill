# Spec Delta

## ADDED Requirements

### Requirement: Confirming from a request button
When a request from the Board is refused because the coordinator's configuration changed, the button's failure SHALL say so and offer "Confirm and send". Confirming sends that request once and the Board stays open at the same place.

#### Scenario: Ask to configure
- **WHEN** the person clicks "Ask coordinator to configure" after the profile changed, then confirms
- **THEN** the request appears once in the conversation and the button says that it was sent
