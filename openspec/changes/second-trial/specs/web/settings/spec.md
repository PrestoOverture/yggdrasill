# Spec Delta

## ADDED Requirements

### Requirement: First worker before saving
When a coordinator is chosen and the worker pool is empty, Settings → Agents SHALL say before saving that this agent also becomes the first worker, where that is what saving does.

#### Scenario: First setup
- **WHEN** the person picks their first coordinator and hasn't saved yet
- **THEN** the pool names the same agent and model as the first worker after saving
