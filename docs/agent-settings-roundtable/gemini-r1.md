# Gemini — round 1 (gemini-4-neon)

### 1. Coordinator timing & empty project screen
Remove the blocking radio list in `apps/web/src/views/CoordinatorPicker.tsx`. If app defaults define a ready coordinator, newly added projects inherit it immediately—zero setup wall.

When no coordinator is set (first launch or default unavailable), the M8 shell still opens normally (Board and sidebar work). The Conversation pane shows a calm empty state: one sentence, one primary **"Open Agent Settings"** button, and a disabled composer (`Set a coordinator in Settings to start`). Clicking that button or the header's `No coordinator` pill (`MiddleHeader.tsx`) jumps directly to **Settings → Agents**.

### 2. Settings scope & layout
Use **app-wide defaults with an optional per-project override**, structured **per mode** inside **Settings → Agents** (replacing the `Coordinator` tab in `ProjectSettingsDialog.tsx`):
- **Scope toggle:** `App defaults` | `This project` (defaults to `Using app defaults` with a single `Override for this project` switch).
- **Mode section:** **Orchestration** in v1 (mode-keyed layout ready for a **Roundtable** sibling section later).
- **Clean rows (typically 2–4 rows, not 12):**
  - **Coordinator (1 required):** compact Agent/profile dropdown (ready, MCP-capable only) + inline Model combobox. Switching providers on an active project keeps the inline confirmation box.
  - **Workers (free choice):** compact toggle rows for ready agents, each with an inline Model combobox. Uninstalled CLIs collapse under `Show unavailable (N)`.

### 3. Model per agent & Profiles
Keep `Profile` as the backend execution primitive for custom endpoints/env/secrets (`ProfilesManager.tsx`), but stop forcing users to create Profiles just to switch models. Store selections as `{ profileId, model? }`—reusing `default:<agentId>` or any custom profile (e.g., `Claude Code · DeepSeek`) with an optional model override.

The Model control is a combobox: `Agent default`, ACP-reported models (cached when `session/new` advertises a `model` `configOption`), a short curated fallback list, and custom text input. Note: `registry.ts` currently ignores `model` for Codex; wire ACP `session/set_config_option` (or adapter flag) so Codex models apply.

### 4. Workers & `workerAutonomy`
"Free choice" means an **allowed worker pool** set in Settings. The server filters MCP `list_profiles()` (`task-tools.ts`) to that pool and enforces it in `create_task`, so the coordinator picks per Task only from approved agent+model pairs (or follows a user's chat hint).

When `workerAutonomy === "autonomous"`, unqualified adapters (anything besides Claude/Codex today) remain toggleable but display an inline **`Ask mode only`** pill explaining they will raise approval cards until qualified.

### 5. Logged-in check & UI state
Do not spawn 12 ACP processes or make network calls at startup. Use fast, local-only checks per adapter (CLI auth status / local auth-file check; custom profiles with a stored secret token count as `ready`), cached on the server with a **Recheck** button and passively updated when a live session hits `no_output` (`authMethods`).

Active pickers only enable `ready` agents (`unknown` adapters without a local check stay selectable with a quiet `Unverified` hint). Installed-but-logged-out agents sit in a muted **"Needs login (N)"** disclosure below: dimmed row, amber `Not logged in` badge, copyable terminal hint (e.g., `codex login`), and **Recheck**.

### 6. Roundtable
**Defer** restoring Roundtable to the M8 shell and omit dead Roundtable controls in v1. Keep the UI and schema mode-keyed (`modes.orchestration`) so Roundtable drops in additively later.

### 7. Migration & protocol
Existing projects keep `settings.coordinatorProfileId` as a project override—no re-prompting or lost sessions. All v1 changes are **additive**:
- `agents.ts`: add optional `authStatus` (`ready | not_logged_in | unknown`), `authHint`, `mcpSupported`, `models` to `agentAvailabilitySchema`.
- New endpoints: `GET/PATCH /api/settings` (app-wide `modes.orchestration.{coordinator, workers}`) and `POST /api/agents/refresh`.
- `project-conversation.ts` & `m8-api.ts`: add optional `coordinatorModel` and `workerChoices` (omitted = inherit app defaults) to project settings, plus optional `model` on `selectCoordinatorRequestSchema`.

### v1 scope
- Replace `CoordinatorPicker.tsx` with the minimal empty state + app-default inheritance.
- Build **Settings → Agents** (App defaults / project override, Orchestration coordinator + worker pool, inline Model combobox, collapsed `Needs login` and `Unavailable` disclosures, `Recheck`).
- Enforce the allowed worker pool in `list_profiles` / `create_task`; show `Ask mode only` badges under autonomous mode.
- Add local auth checks for Claude/Codex (+ secret-backed custom profiles) and wire model selection for Codex.

### Deferred
- Restoring Roundtable to the M8 shell and exposing the Roundtable mode section in Settings.
- Background ACP probes to discover models before a session starts (use curated fallback + passive cache first).
- In-app interactive login flows.
- Per-Task UI worker picker.

### Risks
- **Auth false negatives** (Keychain, env vars, custom base URLs): treat ambiguous checks as `unknown` (selectable with warning) so we never lock out a working login.
- **Stale model lists:** static fallbacks age quickly; always allow custom model entry and prefer ACP-advertised models once cached.
- **Silent default inheritance:** show the inherited coordinator + model clearly in the header pill (`Coordinator: Claude · Opus`) before the first message sends.
