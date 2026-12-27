# Design

A new choice normally waits for a message or the start (`awaitingMessage`), because nobody asked it for anything yet. During a quota error that is different: work is going on, the coordinator can't do it, and the person replaces it. So a choice that replaces a coordinator with a quota error doesn't wait. The project is then in the state it has after a known reset time or a restart: the coordinator isn't running, and Task work may start it.

- **When:** `save` accepts a changed choice while the old coordinator's error is a quota error. A reset time that has just passed counts too, as long as the server hasn't ended the error.
- **What happens:** in the same write, waiting reviews lose their tie to the old session, a waiting update loses its `failed` mark (as in `closeQuotaError`), and `awaitingMessage` is false. The project is no longer blocked and the queue is looked at right away.
- **Later work:** a Task that finishes after the switch starts the new coordinator. Without this the same trap would stay open: switch, walk away, find the Task not reviewed.
- **Messages** keep their `failed` mark. One that no turn had taken yet, such as a message sent during the turn that failed, gets it with the choice; otherwise it would start the coordinator. The person has the "Start" button for them, and they go along with any other start.
- **Failure of the new choice** follows the existing rules.

## Alternatives

- **Only when a review waits at that moment.** Smaller, but a Task that finishes a minute later would still be released as not reviewed.
- **Only with a known reset time.** Updates that wait after a limit without one would stay until a message, though the person did what the banner says.
- **Every changed choice starts waiting work.** Someone comparing agents would start sessions by accident.
