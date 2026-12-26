# Design

## Marks on messages

Two optional fields on conversation messages, both set by the server and left out otherwise:

- a person's message gets `stopped: true` when Stop ends the turn that covered it. The server already knows this set: it sets those turns to `stopped`. If such a message is ever delivered again by another rule, the mark goes away. The web app shows "Stopped, won't be answered" ("已停止，不会再回答") under the message.
- a coordinator's message gets `failure: true` when the turn ends in an error and the message is the error text: the last message of that turn, whose text the failure reason contains or equals after both are cleaned. A partial answer that came before the error stays an answer. The web app shows a marked message as one muted line, without the coordinator's name, copy button or Markdown.

Old entries have neither field and look as before.

## The reason

The recorded event keeps its full text for History. The reason on the conversation is cleaned: the server's own prefix, a leading "Internal error:" and trailing JSON data are removed, unless nothing would be left. Redaction happens before, as today. The header takes the reason from the same function as the notice, so a changed profile gives the same sentence in both, and never an older error.

## The briefing

It lists recent conversation turns, and then the unanswered messages in full. The messages carried in full are left out of the recent turns. If one doesn't fit and is omitted there, it stays in the recent turns.

## Clearing a model

The web app already sends an empty string when the field is emptied, and the server refuses it. The server now takes an empty string as "no model", on create and on update.

## Model names

The raw ID appears when the page has no check result for the profile yet. The last display name for a profile and model is kept in the browser, as the model box already does with "locally cached checks", and is used until a check result arrives. A name is only used for exactly the same model ID.

"Agent default" says which model that is, "Agent default (Opus 5.6)", when the profile's check reported the agent's current model. Otherwise it stays as it is.

## Focus

- **Stop:** the button disappears, so the composer gets the focus.
- **Settings:** closing returns the focus to the opener. If that is gone, the header's coordinator pill gets it.
- **Notice buttons:** the first click moves the focus to the composer. The second click of a double click lands where the notice was; it is ignored with the guard the Board already uses (`state/repeat-click.ts`).
