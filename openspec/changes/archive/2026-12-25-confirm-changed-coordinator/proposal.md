# Proposal

## Goal

When the coordinator's profile changed in place, for example to another endpoint, the refused message can be confirmed and sent with one click, and only an action that is about the coordinator counts as that confirmation. Today the person has to find the settings and pick the same coordinator again, while saving only the worker list confirms the new provider without saying so.

## Constraints

- **Owner:** Codex for group 1, Gemini for group 2. In this session Claude workers cover the seats, as the person asked on 2026-12-24: Opus 5.6 for the server, Sonnet 5.6 for the web app.
- **In scope:** `apps/server`, `apps/web`, `packages/protocol` (additive only, if needed).
- **Out of scope:** the confirmation when switching to a different profile, and what the fingerprint covers.
- **Follow:** the specs `coordinator`, `agents/settings`, `web/conversation`, `web/settings` and `web/board`.
- Decided by the person on 2026-12-25: add the button, and stop a worker-list save from confirming. The M11 decision stays: selecting the same profile again asks no extra question.
- The button uses the existing selection of the same coordinator, then sends the message. No second way to confirm.
- It builds on `coordinator-start-failure`, whose start request meets the same refusal.
- Texts in English and Chinese, where the coordinator is "主 Agent". They name the profile and never show an endpoint's credentials or environment values.

## Success Conditions

1. A server test changes the profile's configuration, then saves only the worker list. The next message is still refused, and no context reaches the agent. The same holds for a settings save that repeats the current coordinator.
2. A server test shows that selecting the same coordinator explicitly confirms it, and that a changed coordinator choice keeps today's behaviour.
3. The refusal has its own code on messages and on the start request. When a wake or restart meets the changed profile without a message, the conversation reports it so that the web app can tell it from other errors.
4. Web tests cover "Confirm and send": the draft and its anchors are kept, one click sends one message, a double click sends one, and a failed confirmation or a failed send keeps the draft and shows why.
5. Web tests cover the same confirmation for a request button on the Board, for the notice from `coordinator-start-failure`, and for an answer or a redirect to the coordinator, in the conversation and on the Board.
6. UI acceptance passes on the demo and on a live server with an edited profile.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: what counts as confirming a changed provider, and how its refusal can be recognised
- `web/conversation`: confirming from the refused message
- `web/board`: confirming from a request button
