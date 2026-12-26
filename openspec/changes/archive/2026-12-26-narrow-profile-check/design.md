# Design

## Decision: a list for each agent we know

Claude Code and Codex get a list of the inherited variables that decide where the context goes and on whose account. The lists come from the vendors' documentation (`https://code.claude.com/docs/en/env-vars`, `https://developers.openai.com/codex/environment-variables`), and they are the only inherited variables in the fingerprint of those agents. Names, not patterns that could match a session variable: `CLAUDE_CODE_MESSAGING_TOKEN` has the vendor's prefix and changes with every session. Families with an open end, such as `VERTEX_REGION_CLAUDE_*`, may be matched by prefix.

Some variables on the lists weren't covered by the broad check, such as `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `HTTPS_PROXY`. They change where the context goes, so they count now.

The vendors' tables leave some out, so the lists also take the variables that the pinned adapters and the agent versions they install read for the same purpose, such as `OPENAI_ORGANIZATION` and `AWS_WEB_IDENTITY_TOKEN_FILE`. `HOME` is on both lists: without `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, it decides which login is used.

A list belongs to the built-in launch command. If `agents.json` changes the command or its arguments, we don't know what runs, and the broad check applies. So it does for all other agents, several of which read the keys of many providers. A list for one of them can be added when it is needed.

What the profile and `agents.json` set always counts.

## Alternatives

- **Leaving out known session variables.** Every terminal and tool has its own, so the false alarms would come back.
- **Vendor prefixes plus today's name patterns.** Still matches `CLAUDE_CODE_MESSAGING_TOKEN`, and misses the cloud switches.
- **No inherited variables at all.** A changed `ANTHROPIC_BASE_URL` would then send the project's context to another service without a question.

## Consequences

- AWS keys count even when nothing in the environment turns Bedrock on, because the agent's own settings file can. A tool that renews `AWS_SESSION_TOKEN` therefore still causes a question.
- Telemetry addresses, such as `OTEL_EXPORTER_OTLP_ENDPOINT`, no longer count. They aren't the provider, and prompts go there only when the person turned that on.
- The full path of `npx` is part of the command. A version manager that gives each terminal its own path still causes a question.
- The stored fingerprints were made with the broad check, so a project with a Claude or Codex coordinator may ask once more after the update. We don't carry the old rule along for that.
- A provider that Codex reads from its own `config.toml` can name any variable for its key. Neither the file nor that variable is checked. The file wasn't checked before either.
