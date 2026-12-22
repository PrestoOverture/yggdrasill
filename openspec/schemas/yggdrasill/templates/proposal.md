# Proposal

## Goal

<!-- One or two sentences: what is true when this is done, and why. The outcome, not the steps. -->

## Constraints

- **Owner:** <!-- Codex / Gemini, and which part -->
- **In scope:** <!-- directories or files that may change -->
- **Out of scope:** <!-- what must not change -->
- **Follow:** <!-- specs, docs/architecture.md sections, rules specific to this change -->

## Success Conditions

1. <!-- Checkable: a command and its result, a test that must pass, or an observable behaviour -->

## Capabilities

### New Capabilities
<!-- Capabilities being introduced. Name each capability for a cohesive system
     behavior that can own related requirements as the system evolves. Do not name
     implementation tasks or proposal sections. Avoid broad catch-all names. Use
     kebab-case for path segments you introduce (e.g., user-auth or identity/user-auth)
     that follow the project's existing spec organization. Each creates
     specs/<capability-path>/spec.md. -->
- `<capability-path>`: <brief description of what this capability covers>

### Modified Capabilities
<!-- Existing capabilities whose REQUIREMENTS are changing (not just implementation).
     Only list here if spec-level behavior changes. Each needs a delta spec file.
     Use the exact existing path under openspec/specs/. Leave empty if no requirement
     changes. A change with no capabilities at all (pure refactor, tooling, docs)
     must set `skip_specs: true` in its .openspec.yaml - openspec validate rejects
     a zero-delta change without that marker. Do not invent a requirement just to
     satisfy validation. -->
- `<existing-capability-path>`: <what requirement is changing>
