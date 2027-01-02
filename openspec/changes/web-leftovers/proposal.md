# Small things that make the page look unsure

## Goal

The page never shows a state that isn't true for a moment, and the keyboard stays where the person is. Five small points were left over from earlier trials (`openspec/ideas.md`): each costs a little trust, and none is big enough for its own change.

## Constraints

- Gemini's seat: `apps/web` only. No change to `packages/protocol` or `apps/server`; if a point needs one, stop there and report it.
- Developed on the branch `web-leftovers`, in parallel to `signs-of-life`, which changes what the coordinator's bar and the Task row say while an agent thinks. Stay out of those texts.
- Reproduce each point in a test before the fix. A point that no longer exists is reported and left out.
- No new view, no setting, no new animation.

## Capabilities

### Modified Capabilities

- `web/shell`: focus in dialogs, header after a reload
- `web/board`: the moment after a Merge
- `web/conversation`: the "Stopped." bar, collapsed commands

## Success Conditions

1. Test: in the Move dialog, the settings and the dialog for adding a project, Tab and Shift+Tab stay inside. After closing, the focus is back on what opened it.
2. Test: after a reload the header shows no "No coordinator" before the project's data has arrived.
3. Test: after a Merge the Board never shows numbers or states of before the Merge as if they were current; until the new ones are there, it says that it is updating.
4. Test: the "Stopped." bar goes away when a later message was answered.
5. Test: the line count of a collapsed command is right when its first line wraps.
