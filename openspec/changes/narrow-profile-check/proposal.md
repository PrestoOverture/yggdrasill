# Proposal

## Goal

A restart asks to confirm the coordinator's profile only when something changed that the agent uses to reach its provider: its command, its own settings, or an inherited variable that selects an account, a key or a service address. Today any inherited variable that looks like a credential counts, so a token that a terminal makes for each session stops reviews and Board updates until the person confirms.

## Constraints

- **Owner:** Codex. In this session a Claude worker (Opus 5.6) covers the seat, as the person asked.
- **Decided by the person on 2026-12-26:** only keys and service addresses that the agent actually uses require a confirmation. A change in another inherited secret no longer does.
- **In scope:** `apps/server`, mainly `launch` and `fingerprint` in `src/sessions/manager.ts`, `src/agents/registry.ts`, and tests.
- **Out of scope:** the web app, `packages/protocol`, how a confirmation is given, which variables a session receives, and what is redacted. Redaction keeps covering every inherited value that looks like a credential.
- **Follow:** the specs `coordinator` and `agents/settings`, and `design.md`.
- When in doubt, ask: an agent without a known list, or one whose command was changed in `agents.json`, keeps today's broad check.
- Tests use made-up environments, never the person's.

## Success Conditions

1. A test with a Claude and one with a Codex coordinator restarts the server with a new value for `CLAUDE_CODE_MESSAGING_TOKEN`, `GITHUB_TOKEN`, `NPM_TOKEN` and `DATABASE_URL`-like and `*_HOST` variables: nothing asks for a confirmation, and a waiting message is delivered. It fails on the current code.
2. Tests show that each of these still asks: a changed command or argument; a value in the profile or in `agents.json`, whatever its name; for Claude, a key, token, base URL, custom headers, organization, configuration folder, switch to a cloud provider, that provider's credentials, region or project, and a proxy; for Codex the same as far as it applies, including `CODEX_HOME`.
3. A test shows that an agent without a list, and Claude with a changed command in `agents.json`, still react to any inherited variable that looks like a credential or an endpoint.
4. Adding or removing a listed variable counts as a change, like a new value.
5. Existing tests on redaction and on confirming a changed coordinator pass unchanged.
6. Live: the server restarts with a different per-session token while a message waits. The conversation doesn't ask for a confirmation. After a changed `ANTHROPIC_BASE_URL` it does. Recorded in `acceptance/`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: which inherited variables belong to the provider configuration
