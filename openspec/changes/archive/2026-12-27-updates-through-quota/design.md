# Design

## Task updates

`failTurn` queues a person's messages again but sets every other turn to `interrupted`. An update turn (Task signals, upkeep, finished acceptance checks) is now queued again too, with the same `failed` mark as a message. The mark keeps its meaning: it doesn't start a session by itself, and it goes along when something else starts one.

- **At a known reset time** the server ends the quota error. That is the one moment at which waiting updates may start the coordinator by themselves, so their mark is removed there, also when the time passed while the server was off. A person's message keeps its mark, as today; it is delivered with the start.
- **New Task work** that arrives while an update waits joins that turn, and the turn may then start the coordinator as new work does today. If the failed turn finds another queued update, the two become one. The limit of 12 signals holds, newest kept.
- **No loop:** a failed coordinator is blocked until its reset time, a start, another choice or a restart. Each of these gives one attempt.
- The turn may have acted on part of the update before it failed. The text of an update delivered again tells the coordinator so and asks it to check the current state first, so it doesn't create a Task twice.

A turn the person stopped, or one a crash interrupted, isn't part of this; both stay as they are.

## Reviews

Today every coordinator error releases the candidate as "not reviewed". With a usage limit that resets at a known time this gives away the review for nothing. So while a quota error with a reset time stands, a Task in review stays there:

- the failed review turn is queued again for the same candidate and attempt, and isn't bound to the old session. The same mechanism as after a restart binds it to the next one;
- candidates that become ready for review meanwhile wait too;
- a reminder already sent still counts as sent.

At the reset time the review may start the coordinator. If the person chooses another coordinator or starts it before that, the review follows the existing rules for that case and is not lost to the old session.

Without a reset time nobody knows how long it takes, so the candidate goes to Ready as not reviewed, as today. The time is at most eight days ahead (`agents/settings`). The person can always merge a Task in review after confirming that it isn't reviewed.

## What the person sees

No protocol change. The web app knows the coordinator's quota error with its reset time and the Task's state. A Task in review shows "Review waits for the usage limit, until 14:20" ("审查等额度恢复，14:20 后继续") in place of "Reviewing", without the running animation. An approval it waits for comes first. The time uses the same format as the quota banner. Lists, the Task row and the panel's label have little room, so they say "Review waits until 14:20" ("14:20 后审查"); the banner next to them gives the reason.

## Codex's spend limits

The pinned Codex adapter (2.14.1) sends every limit, also the spend limits of a key, a project or an organization, with the error code -32003. The Agent Client Protocol reserves that code for an exhausted quota. The server recognised quota by text and by a few known codes, so it missed limits whose text names only spending. It now also takes this code.

## Alternatives

- **Releasing the review and reviewing again later.** The Task would change from "not reviewed" back to "in review" while the person is reading it.
- **Waiting without a known time.** Used-up credits may never come back; the Task would wait forever without a reason to look at it.
- **Trying again every few minutes.** Each try starts a session with a full briefing.
