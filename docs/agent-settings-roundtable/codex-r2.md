# Codex — round 2 (gpt-6.3-astra, xhigh)

### 1. Inheritance — Agree with Claude R2, object to Gemini’s live inheritance

Copy app defaults when a project first receives its coordinator. Subsequent edits affect future configurations only. Existing projects retain their selections and provider fingerprints. Defer bulk application to existing projects.

One implementation detail matters. Coordinator selection (`apps/server/src/m8/coordinator.ts:60`) currently establishes a session immediately. Separate saving a selection from launching it so applying defaults never starts an agent on project open.

### 2. Selection shape — Revise to Gemini and Claude R2

Adopt `{profileId, model?}`. Profiles remain reusable endpoint and environment configurations. Model precedence is explicit override → profile model → agent default.

Allow multiple models of the same profile in the worker pool. The current Task request (`packages/protocol/src/m8-api.ts:124`) accepts only `profileId`. Extend it with optional `model`, return each allowed pair from `list_profiles`, persist the resolved choice on the Task and session, and reject ambiguous selections. Coordinator equality must include the model.

### 3. Model discovery — Agree with Claude R2, object to curated fallback

I rechecked installed Claude ACP 0.114.0 and Codex ACP 2.13.0. Both implement `session/options`, expose a `model` select and support `session/set_config_option`.

Cache discovered options per effective configuration. Offer the profile default and custom input where the adapter can apply it. Verify the returned `currentValue` before prompting, including after resume. Reject unsupported overrides explicitly.

### 4. Login checks — Agree on ACP, revise timing

Both pinned adapters implement `auth/status` and status updates. Prefer these over credential-file inspection, stored-secret presence or successful session creation.

Show cached results immediately in Settings. Check individual profiles on explicit selection or Recheck, with bounded concurrency and timeout. Avoid automatic fan-out even on Settings open. Registry availability (`apps/server/src/agents/registry.ts:5`) can mean only that `npx` exists.

Claude’s `session/options` explicitly documents `SessionStart` hooks. Use a confined temporary directory and worker isolation for discovery. `settingSources` alone is insufficient because the adapter independently reads user settings (`apps/server/src/m8/worker-state.ts:53`).

### 5. Unknown auth — Object to both seats

The person explicitly requires login before selection. Allow `authenticated` and explicitly `not_required`. Disable new `unknown` selections with **Unverified · Recheck**. Codex initially returns `unknown` while reading the account, so await its update before concluding. Preserve existing selections during migration.

No output (`apps/server/src/sessions/manager.ts:544`) means an empty completed turn. Trigger a recheck without inferring logout.

### 6. Worker pool — Agree on empty versus missing, object to automatic approval fallback

Missing means legacy unrestricted. Explicit `[]` means coordinator-only. New projects copy the default pool or start empty.

SessionManager (`apps/server/src/sessions/manager.ts:292`) rejects unsupported autonomous workers. Show **Requires Ask mode** and exclude them from dispatch while autonomous. Automatic per-worker fallback would change permission semantics.

### 7. Scope — Revise to include app defaults in v1

**Final v1 proposal**

- Remove the picker. Keep Board accessible and provide one Settings action.
- Ship app defaults and project-owned Orchestration selections.
- Require one MCP-capable coordinator and allow zero or more worker pairs.
- Preserve existing coordinators and provider confirmation.
- Add explicit ACP authentication and model discovery checks.
- Verify model application and authentication at launch.
- Enforce worker eligibility at listing, creation, confirmation and dispatch.
- Update the architecture contract and add fake-ACP regression tests.
- Defer Roundtable, bulk default application, embedded login and manual per-Task picking.
