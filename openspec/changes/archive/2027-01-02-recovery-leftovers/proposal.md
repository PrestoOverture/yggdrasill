# Recovery leftovers

## Goal

Three cases in which Yggdrasill breaks a promise its specs already make: a passing disk error must not cost a worker's conversation, a worker must write only to the checkout its Task has now, and a merged test that is already bound must not be reported as new. They come from Codex's second review of the account and checkout work on 2027-01-02.

## Constraints

- Owner: Codex. Scope: `apps/server`. Out of scope: `apps/web`, `packages/protocol`, and any change in behaviour beyond the three cases.
- Follow `tasks/lifecycle`, `tasks/worker-confinement`, `coordinator` and `board/editing` in `openspec/specs`.
- Decided, not part of this change: free sessions run with the person's own permissions, so a process that one of them detached may outlive a sign-out.
- Never read or print a sign-in. No real `agy`, no window on the person's screen (`YGG_NO_FOLDER_PICKER=1`).

## Capabilities

None. The specs already describe the right behaviour.

## Success Conditions

1. A test restarts the server with a Ready Antigravity Task, makes opening its state folder fail once with a passing error, and sends a follow-up. The Task isn't failed, no queued message is failed, its conversation folder and session ID are still there, and a later try continues the conversation. The same for creating the link to the account's sign-in. A state folder that was replaced by something else (`An Antigravity folder was replaced`) is not a passing error and keeps its present result.
2. A test moves the checkout of a Ready worker whose connection is idle, puts another checkout at the old path and sends a follow-up **without restarting the server**. The worker then runs in the moved checkout and can't write to the old path.
3. A test binds `cart > keeps %s`, merges a report with the case `a > b` of it, in a format that gives the case's own title, and the merged test isn't listed as new. The Vitest format, which gives no such title, keeps matching as now.
4. Each test fails without its fix.
