# Codex — round 1 (gpt-6.3-astra, xhigh)

## Position

**1. Coordinator selection.** Move it to Settings → Orchestration. Remove the first-open picker entirely. An unconfigured project opens normally with its Board available and a quiet conversation empty state, “Choose a coordinator in Settings,” with one button. Require exactly one MCP-capable coordinator before sending messages. Opening a project should never launch an agent.

**2. Scope.** App-wide defaults with per-project overrides, separate for each mode. The person explicitly selects their defaults once. Copy them into new projects as starting settings, so subsequent global edits cannot silently redirect existing project context. Keep Profiles app-wide. For the smallest release, ship project settings first.

**3. Models.** Keep Profiles as the reusable launch configuration. Present an agent → endpoint/profile → model selector, hiding endpoint selection when unambiguous. Allow multiple models of the same agent in the worker pool. Preserve read-only `default:*` profiles and create named variants for explicit model choices.

I verified the installed Claude ACP 0.114.0 and Codex ACP 2.13.0 sources. Both support `session/options` and can return a `model` select in `session/new.configOptions`. Codex also returns legacy `models`. Discover options dynamically, use `session/set_config_option` and verify the returned `currentValue` before prompting. Keep existing env/argument support for other adapters. Never present an ignored model as effective. Codex currently ignores `Profile.model`.

**4. Workers.** A person-selected allowlist of profile IDs, with the coordinator choosing per Task. One entry effectively fixes the worker. An empty list means coordinator-only. Filter MCP `list_profiles` and enforce the same policy in Task creation, confirmation and dispatch. Intersect eligibility with `workerAutonomy`. Autonomous remains Claude/Codex only, subject to existing confinement and mode verification. Explain incompatible selections instead of silently changing autonomy.

**5. Login.** Both pinned adapters advertise ACP `auth.status` and implement `auth/status` plus `auth/status_update`. These are connection-level signals. `authMethods` lists login mechanisms, and successful `session/new` alone proves insufficient. Codex can initially return `unknown` while reading the account.

Add authenticated `POST /api/profiles/:id/check` returning `{auth, mcp, models?, checkedAt}`, with `auth` one of `authenticated | unauthenticated | not_required | unknown`. Probe on demand with the effective profile environment, bounded timeout, no prompt, and no account details returned. Accept authenticated or explicitly credential-free configurations. Disable logged-out and unverified choices with sign-in instructions and Retry. Cache briefly by effective configuration and invalidate on edits. Recheck at launch.

**6. Roundtable.** Defer restoring it. Settings without an accessible run action would be misleading. When restored, reuse M2 participant and synthesizer profile IDs, rounds and snapshot isolation, with separate mode settings.

**7. Migration and protocol.** Preserve existing coordinator IDs and provider fingerprints. Add optional `workerProfileIds?: string[]` to `ProjectSettings` and its PATCH schema, using existing SQLite persistence and WS settings frames. Missing means legacy unrestricted behavior. Explicit `[]` means no workers. New projects initialize with `[]` unless configured defaults exist. Retain coordinator PUT and provider confirmation. Add the check schemas and endpoint separately. These wire changes are additive. Removing first-open selection and rejecting previously accepted unverified or disallowed profiles are behavioral changes requiring architecture agreement. Grandfather existing selections during migration.

**8. Release boundary.** Prioritize eliminating the picker, then make Settings trustworthy enough to replace it.

## v1 scope

Project-level coordinator and worker pool, verified login for supported adapters, Claude/Codex model discovery and enforcement, server-side eligibility checks, and fake-ACP regression tests.

## Deferred

Global defaults if necessary, Roundtable launch UI, embedded login flows, per-Task manual selection, and additional adapter-specific authentication checks.

## Risks

- SDK 2.9.1 exposes auth/status and session/options through its unstable surface. Isolate that dependency.
- Claude’s `session/options` can execute `SessionStart` hooks. Never probe every profile on project open. Use confined, explicit checks.
- Authentication cannot guarantee quota or model entitlement. Preserve actionable launch errors.
- An allowlisted profile can change endpoint in place. Bind eligibility to its effective configuration and require renewed approval when it changes.
