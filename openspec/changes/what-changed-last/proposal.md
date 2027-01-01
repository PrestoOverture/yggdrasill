# What changed last

## Goal

The Board answers what runs, what changed last and what belongs to which feature without misleading anybody who doesn't read code. The live tester of trial n (`trial/report-n.md`) saw a feature marked as in progress whose Task hadn't started, "sign in" listed with the comments and favourites Tasks as if they had built it, and couldn't tell which of five merged Tasks was the newest. Two smaller things belong here: a repair that starts long after the Task was Ready counts the waiting as work, and a first version had links in its navigation that did nothing.

## Constraints

- Codex: group 1 (`apps/server`, `packages/protocol`, additive), after `nothing-slips-through`. Gemini: group 2 (`apps/web`), after group 1.
- What a Task touches besides its own features stays visible, as "also touches", and doesn't count as work on them.
- A Task that names no feature is linked by what it touches, as today.
- No new view, filter or setting. No time estimates, no automatic relations.
- The rule what counts as verified stays as it is.

## Capabilities

### Modified Capabilities

- `board/work-status`: which features a Task works on or has built; when it merged
- `tasks/lifecycle`: how long the worker has worked
- `coordinator`: a first version without dead ends
- `web/board`: the list of merged Tasks

## Success Conditions

1. A test with #1 (two declared features, touches a third) and #2 (declares the third, waits for #1): only #1's two features are in Working, the third is in Planned, and #1 shows it as also touched.
2. A test lands a Task that declares "comments" and touches "sign in", with all tests passing: only "comments" lists it as merged, "sign in" as touched.
3. A test: a Task is Ready for an hour, then gets a message or a conflict repair: its clock starts with that turn. Rework before it was Ready goes on counting.
4. Web tests in both languages: merged Tasks newest first, each with its time; the newest is visible without opening the list.
5. In the next live trial the tester can say from the Board what changed last, and no Task that hasn't started is shown as running.
