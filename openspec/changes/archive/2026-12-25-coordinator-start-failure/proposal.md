# Proposal

## Goal

When the coordinator can't start or stops with an error, the person sees that, why, and that their message is still waiting, and can start it again with one click. Today the message looks sent, stays queued without a word, and the only sign is a red dot in the header.

## Constraints

- **Owner:** Codex for group 1, Gemini for group 2. In this session Claude workers cover the seats, as the person asked on 2026-12-24: Opus 5.6 for the server, Sonnet 5.6 for the web app.
- **In scope:** `packages/protocol` (additive only), `apps/server`, `apps/web`.
- **Out of scope:** starting again automatically, checking a model before it is saved, the quota banner's text, and confirming a changed provider (`confirm-changed-coordinator`).
- **Follow:** the specs `coordinator`, `agents/settings`, `web/conversation`, `web/shell` and `web/board`.
- The server already keeps the reason in the conversation's coordinator `detail`, and a new message already delivers the waiting ones. Build on that.
- Starting again is the person's action. It passes the same provider check as a message and never makes a second copy of a message.
- The reason shown is the server's short message, without secrets or environment values. One quiet notice, no dialog. Texts in English and Chinese, where the coordinator is "主 Agent".

## Success Conditions

1. A server test starts a coordinator whose model the agent refuses. The conversation reports the error, the reason and one waiting message. After the model is corrected, one start request delivers that message once and the count is zero.
2. Server tests show the start request refused with nothing waiting, while the coordinator is active or starting, and when its provider configuration changed. Two requests at once start one session.
3. Server tests show that the waiting count survives a restart, leaves out wakes and Task messages, and drops when Stop discards the message.
4. Web tests cover the notice for an error with and without a waiting message, a coordinator that isn't running with a waiting message, the quota banner, a double click and a refused start, in both languages.
5. On the Board, the same notice shows at L0. A request button whose message still waits doesn't look answered.
6. UI acceptance passes on the demo and on a live server with a wrong model name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `coordinator`: reporting waiting messages and starting again without a new message
- `web/conversation`: the notice for a coordinator that isn't running
- `web/shell`: the header pill for an error
- `web/board`: the same notice on the Board
