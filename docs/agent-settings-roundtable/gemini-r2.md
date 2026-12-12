# Gemini — round 2 (gemini-4-neon)

We already agree on removing the first-open picker, opening projects into a calm one-button empty state, server-side worker enforcement, mode-keyed schemas with Roundtable deferred, and grandfathering existing coordinators. On the open differences:

- **App-default inheritance — Revise (to Codex / Claude R2).** Live inheritance risks silently swapping an active project's coordinator and losing context. Copying app defaults on first project setup preserves zero-wall onboarding while isolating active projects. *Minor objection to Claude R2:* skip the bulk "apply to N projects" modal in v1—a quiet "Applies to new projects" caption keeps Settings simpler.
- **Selection shape — Agree (Claude R2) / Object (Codex's profile-per-model).** Minting a profile per model recreates the cluttered list the person disliked. Using `{ profileId, model? }` keeps **Settings → Agents** compact (agent + inline model combobox), reserves `Profiles` for endpoint/env/secret variants, and lets the worker pool hold multiple models of one agent without synthetic profiles.
- **Model list & fallback — Revise (to Codex / Claude R2).** Drop my curated fallback—it stales weekly. Discover models via ACP `session/options` / `configOptions` on checked adapters, with `Agent default` + free-text fallback, and verify via `session/set_config_option` (Codex) so ignored models are never shown as active.
- **Login check & timing — Revise (to Codex's ACP `auth/status` + Claude's isolation).** `auth/status` beats brittle local file/Keychain checks, and temp-dir probes with `settingSources: ["project"]` prevent Claude `SessionStart` hooks. Probe only on **Settings → Agents** open (cache miss/stale, installed profiles only—never at startup or triggering `npx` installs) and on **Recheck**, with non-blocking loading pills.
- **`unknown` auth state — Agree (Claude R2) / Object (Codex blocking it).** Codex can return `unknown` transiently and other adapters lack `auth/status`, so blocking `unknown` causes false lockouts. Keep `unknown` selectable with an `Unverified` badge (downgraded on passive `no_output`); move confirmed `unauthenticated` agents into a collapsed **Needs login** disclosure.
- **Empty vs. missing worker list — Agree (Codex / Claude R2).** Omitted = legacy unrestricted; `[]` = coordinator-only; new projects copy the app default pool. Pair with an `Ask mode only` pill under autonomous mode.
- **v1 scope — Agree (Claude R2) / Object (Codex deferring app defaults).** The person wants to configure agents once in Settings, not per project. Build project storage first if helpful, but ship app defaults + project overrides together in v1.

### Final v1 Proposal

1. Remove `CoordinatorPicker`; open unconfigured projects directly into the M8 shell with a calm empty state and one `Open Agent Settings` button.
2. Add **Settings → Agents** with **App defaults / This project** (copy-on-init, no silent live swaps) and a mode-keyed **Orchestration** section (Roundtable omitted until restored).
3. Store coordinator (1 required, MCP-capable) and worker pool selections as `{ profileId, model? }`; keep `Profiles` for custom endpoints/env.
4. Keep the page uncluttered: ready agents inline with model comboboxes; `Needs login (N)` and `Unavailable (N)` collapsed in muted disclosures.
5. Probe `auth/status` and ACP models on demand in isolated temp dirs (`settingSources: ["project"]`) on Settings open (cache miss) and **Recheck**, cached by effective config.
6. Allow `authenticated`/`not_required`, allow `unknown` with an `Unverified` badge (downgrade on `no_output`), and disable `unauthenticated` with CLI login hints.
7. Apply and verify models via ACP `session/set_config_option` (wiring Codex), falling back to `Agent default` + free text only where supported.
8. Enforce the worker allowlist in MCP `list_profiles`, `create_task`, and dispatch (omitted = legacy unrestricted; `[]` = coordinator-only).
9. Show an `Ask mode only` pill on non-Claude/Codex workers when `workerAutonomy === "autonomous"`.
10. Ship additive protocol/API updates (app defaults, `POST /api/profiles/:id/check`, `{ profileId, model? }` project settings), grandfathering existing projects, with fake-ACP tests.
