# Proposal

## Goal

What a Task did can be read without tripping over control codes and page-long commands, and the Board can be read and used in a narrow window or on a phone.

## Constraints

- **Owner:** Gemini. In this session a Claude worker (Opus 5.6) takes the seat.
- **In scope:** `apps/web`.
- **Out of scope:** `apps/server` and `packages/protocol`; the Relation Graph at narrow widths; the Board where three columns fit.
- **Follow:** the specs `web/task-panel`, `web/shell` and `web/board`, and `design.md`.
- No new dependency.
- Texts are short and plain, in English and Chinese. Chinese texts avoid the word 说.

## Success Conditions

1. Tests show that terminal control codes never reach the screen in check output, failure messages, tool output, commands and Task messages, and that ordinary brackets such as `[32m]` typed by a person and `arr[0m` in code stay.
2. Tests show that a command longer than two lines in the Task thread starts collapsed with the number of hidden lines and can be opened and closed, with the same control as approval cards.
3. A Task in Ask mode says "Ask", without "(default)", in both languages.
4. The known server message about a missing base commit is shown in Chinese with `?lang=zh`; an unknown server message stays as it is. The Move dialog and the empty sample list of a feature are Chinese too, and nothing is said twice.
5. At a width of 400 px the Board's Tree shows every branch and feature with a readable name and no overlap, in the same order, with the same marks, by mouse, touch and keyboard. Where the map area is at least 600 px wide the Tree doesn't change.
6. The steps in `acceptance/scenarios.md` pass in a browser, in English and Chinese, light and dark.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web/task-panel`: control codes and long commands
- `web/shell`: known server messages in the interface language
- `web/board`: the Tree in a narrow window
