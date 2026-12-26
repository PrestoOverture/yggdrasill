# Proposal

## Goal

The conversation with the coordinator says plainly what happened: which message won't be answered after Stop, why a turn failed, and which model is in use. The person can take back a model choice on a profile, and the keyboard keeps its place after an action.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. In this session one Claude worker (Opus 5.6) covers both seats, protocol first.
- **In scope:** two additive, optional fields on conversation messages in `packages/protocol`; `apps/server`; `apps/web`.
- **Out of scope:** what Stop does; quota handling; the Board's own controls; which model an agent uses by default.
- **Follow:** the specs `coordinator`, `agents/settings`, `web/conversation`, `web/shell` and `web/settings`, and `design.md`.
- Conversations and profiles stored before this change still load and work.
- Secrets stay out of every shown reason, as today.
- Texts are short and plain, in English and Chinese. The coordinator is "主 Agent"; Chinese texts avoid the word 说.

## Success Conditions

1. After Stop, a server test shows that exactly the messages the stopped turn covered are marked, also after a restart, and messages queued later aren't. A web test shows the mark on those messages.
2. A server test shows that the text an agent sends as a reply when its turn fails is marked as a failure, and that a real partial reply before an error isn't. A web test shows it as a muted error line and not as an answer.
3. A server test shows that the reason in the notice has no technical prefix ("Agent prompt failed", "Internal error") and no trailing JSON, for errors with and without other text. History keeps the full text.
4. A briefing contains each unanswered message once. Its answered neighbours stay in the recent turns.
5. An empty model field in a profile update removes the model; the profile then uses the agent default. An invalid model is still refused.
6. Web tests show the display name of the model in the header right after a reload when this browser has seen it before, and "Agent default" with the model's name where the check told it. The header's tooltip and the notice always give the same reason.
7. Web tests show that after Stop, after closing the settings following a save, and after a double click on a notice button, the focus is on the composer or on the control that opened the dialog, never on the page body. The second click of a double click triggers nothing else.
8. The steps in `acceptance/scenarios.md` pass in a browser, in English and Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: marks for stopped messages and failure texts; each waiting message once in a briefing
- `agents/settings`: a readable failure reason; clearing a profile's model
- `web/conversation`: how both marks look; the focus after Stop and after a notice button
- `web/shell`: model name and reason in the header pill
- `web/settings`: the focus after closing the settings
