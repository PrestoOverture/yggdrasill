# Roundtable brief — choosing agents and models (2026-12-13)

## The person's request (verbatim, translated below)

> 现在有个问题：我注意到刚打开选一个Project的时候，它会跳出来一堆选项，要么是以Cloud为主，要么是Cloud加Codecs，总之有一堆选项，我觉得这非常难看。
> 我之前的想法是，如果要用这种orchestration的模式，那么我们可以让用户必须选择一个主Agent，至于子Agent是谁，用户可以自由选择。而且用户至少得把这些Agent都log in以后，才可以选。
> 现在直接蹦出来这么多选项，非常难看。我觉得至少不要在选完Project以后就马上选这个Agent。这个我觉得应该在设置里面去弄。
> 设置里面，用户可以设置：我们不是总共有两种模式吗？一种是Orchestration，一种是圆桌会议Round Table。用户就可以选择每种模式都可以用哪些Agent。我觉得甚至还可以选每个Agent用什么样的模型。比如在Orchestration里面，主Agent可以是Claude Opus，子Agent也可以自由选择Claude Sonnet、GPT Sol或者GPT Astra。Round Table也可以选Agent，然后也可以在Agent基础上选模型。

Translation: Right after adding/opening a project, the app shows a long list of coordinator choices (Claude-based, Claude + Codex, …), which looks bad. The person's idea: in orchestration mode the person must pick one main agent (coordinator); which sub-agents (workers) are used is the person's free choice; an agent can only be chosen once it is logged in. Don't ask for the agent right after opening a project; put it in Settings. Settings should let the person choose, for each of the two modes (Orchestration, Roundtable), which agents may be used, and possibly which model each agent uses (e.g. orchestration: coordinator Claude Opus; workers Claude Sonnet, GPT Sol or GPT Astra; roundtable: pick agents and a model per agent).

## How it works today (facts from the code and `docs/architecture.md`)

- **Coordinator choice.** `architecture.md` → "Project conversation and Tasks (M8)": "The person picks the coordinator profile the first time the project is opened (no default; it must offer MCP)." UI: `apps/web/src/views/CoordinatorPicker.tsx` lists every Profile as a radio option (name, agent pill, model pill), disabling ones whose agent is unavailable or lacks MCP. API: `PUT /api/projects/:id/conversation/coordinator {profileId, providerChangeConfirmation?}`. Changing the coordinator to another provider asks first and starts a fresh coordinator from a bounded briefing.
- **Profiles** (`apps/server/src/profiles`, `architecture.md` → "Profiles"): `{id, name, agentId, model?, defaultMode?, env[]}`. Each available agent has a read-only `default:<agentId>` profile. `model` is passed via the registry entry's `modelEnv` / `modelArg` (Claude: `ANTHROPIC_MODEL`; Gemini CLI / Qwen: `--model`; others may ignore it). Profiles are app-wide, edited in `ProfilesManager.tsx`. The long list the person saw is every profile (built-in defaults for each installed agent + person-made ones).
- **Agent registry** (`apps/server/src/agents/registry.ts`): Claude Code, Codex, Antigravity (Gemini), Gemini CLI, Qwen, Kimi, MiMo, DeepSeek Harness, MiniMax, OpenCode, Cursor CLI, Grok. "Available" = the executable is on PATH. **There is no login check**; a logged-out agent is detected only after a prompt returns nothing (`no_output`, with ACP `authMethods` descriptions). ACP `session/new` may return `configOptions` (the server reads the `mode` option today); ACP also has model state / model selection in some adapters — not used today.
- **Worker choice.** The coordinator chooses each Task's worker: MCP `list_profiles()` → `create_task({title, brief, profileId, …})`. There is no per-project or app-wide restriction on which profiles a worker may use. Project settings (`GET/PATCH /api/projects/:id/settings`) hold `workerAutonomy` ("ask" | "autonomous"), concurrency, acceptance settings. Only Claude and Codex qualify as autonomous workers today (MCP/settings isolation + probe); other adapters are workers only in "ask".
- **Roundtable in the product.** The M2 roundtable preset (participants + synthesizer, read-only snapshots, K rounds) still exists in the server (`/api/presets`, `/api/runs`) but was removed from the daily M8 shell ("M2 runs and free sessions stay as History"). The current shell has no way to start a roundtable. (The roundtables Claude runs with Codex and Gemini are this team's development process in T3 Code, not the product feature.)
- **Settings UI.** `ProjectSettingsDialog.tsx` (per project) and `ProfilesManager.tsx` (app-wide). Settings in SQLite; Board in `.yggdrasill/board.json`.

## Constraints

- A coordinator must support MCP. Coordinator provider change asks first (context is lost). Autonomous workers: Claude and Codex only until other adapters pass the probe.
- `packages/protocol` is the contract; Codex owns it; additive changes preferred, non-additive ones need this roundtable's agreement.
- Local only; secrets (profile env) never reach the client or agents. Tests: no network, no real agent CLIs.
- The person uses this daily on their own repos; fewer clicks and a clean first screen matter.

## Questions (answer each; say "defer" where you would defer)

1. **When and where is the coordinator chosen?** Keep the first-open picker, move it to Settings, use a default, or something else? What does the project screen show when no coordinator is set?
2. **Scope of the settings.** App-wide, per project, or app-wide defaults with a per-project override? Per mode (orchestration / roundtable) as the person suggests?
3. **Model per agent.** How does the person choose a model: reuse Profiles (`model` field), a new agent × model pair, or a model list read from the adapter (ACP config/model options) or a static list? How does this relate to Profiles (endpoint/env variants like "Claude Code · DeepSeek")?
4. **Workers.** The person "freely chooses" sub-agents. Does that mean an allowed list the coordinator picks from per Task, a fixed worker, or the person picks per Task? How does it interact with `workerAutonomy` (only Claude/Codex autonomous)?
5. **Logged in.** How should the app know an agent is logged in before offering it (ACP `authMethods`, a probe session, a CLI status command, or "installed" only)? What does the person see for an agent that is installed but not logged in?
6. **Roundtable.** Should the product's roundtable come back into the M8 shell now (so its agent/model settings mean something), or should the settings only cover orchestration for now?
7. **Migration and protocol.** Existing projects already have a coordinator. What changes in `packages/protocol` and the API; which parts are additive; what is non-additive?
8. **v1 scope.** The smallest change that fixes what the person dislikes, and what to defer.

## Answer format

Markdown, at most ~700 words: one short answer per question, then "v1 scope", "Deferred", "Risks". Read the code and docs as needed; do not change any file.
