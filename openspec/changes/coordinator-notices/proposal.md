# Proposal

## Goal

When the coordinator can't run, the app says exactly why and stops saying it once it is no longer true. The person sees what changed in a profile before confirming it, the quota notice goes away when the limit resets, and an agent whose check failed stays visible with the reason and a way to check again.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. In this session one Claude worker (Opus 5.6) covers both seats, protocol first.
- **In scope:** additive fields in `packages/protocol`; `apps/server`; `apps/web`.
- **Out of scope:** what counts as a change (`narrow-profile-check` decided that), the confirmation itself, quota handling of Task workers, asking a provider for the remaining quota.
- **Follow:** the specs `coordinator`, `agents/settings`, `web/conversation` and `web/settings`, and `design.md`.
- Values never leave the server: neither keys and addresses nor hashes of them. Names of variables may be shown.
- Projects and conversations stored before this change still load and work.
- Texts are short and plain, in English and Chinese. The coordinator is "主 Agent"; Chinese texts avoid the word 说.

## Success Conditions

1. A server test changes, adds and removes a service address, a key, a proxy, a plain variable of the profile, and the command. Each time the refusal of a message or a start, and the conversation that reports the change, list exactly those changes by kind and name, and no response, frame or log holds a value or its hash.
2. A test shows that undoing one of two changes leaves one in the list, and that a project confirmed before this update gets the notice without a list.
3. A server test with a quota error that gives a reset time shows the quota notice until then, also across a restart, and after that a coordinator that simply isn't running. Work queued by Tasks starts it again then, once. A second quota error at that moment waits for its own reset time.
4. A quota error without a reset time is shown until the coordinator starts again, another choice is made or the server restarts.
5. Web tests show: the list of changes in the notice next to "Confirm and send", "Confirm and start" and on the Board; the reset time in the quota notice; and no "Your next message starts the coordinator" while a confirmation is needed.
6. Web and server tests show that Claude Code and Codex stay selectable as coordinator when their check failed, marked "Unverified" with the reason. Any other installed agent whose check failed is listed with its reason and "Recheck".
7. The steps in `acceptance/scenarios.md` pass in a browser, in English and Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: what a changed configuration reports; when a quota error ends
- `agents/settings`: the reset time of a quota failure
- `web/conversation`: the list of changes, the reset time, no contradicting note
- `web/settings`: agents whose check failed
