# Live report: fewer approvals

Run on 2026-12-26 (02:11–02:29, then 10:28–10:56 after a usage-limit break). Server from `main` (f2f64c5, later 6aaabc1), coordinator Claude Code Opus 5.6, workers Sonnet 5.6, Docker off. Project and data: `dogfood-runs/accept-1/`. Demo steps are reported elsewhere.

**L1–L9: 9 pass, 0 fail. Approval cards in the whole run: 1**, the one L9 asks for on purpose. During the build (L3–L6) there were 0.

| Step | Result | What the screen showed | Screenshot |
|---|---|---|---|
| L1 | Pass | Task workers preselected Autonomous, with "Workers don't ask, and they can only change their own copy of the project." | [L1](shots/L1.png) |
| L2 | Pass | Saving only the coordinator added the same profile as worker; its model was then set to Sonnet 5.6 | [L2a](shots/L2a.png), [L2b](shots/L2b.png) |
| L3 | Pass | A plan with stack options and "Reply go", no card | [L3](shots/L3.png) |
| L4 | Pass | "go" created all three Tasks, no confirmation | [L4](shots/L4.png) |
| L5 | Pass | #1 Ready after about 6 minutes, reviewed without a card | [L5](shots/L5.png) |
| L6 | Pass | Seven Tasks merged in this project; 0 cards until L9 | [Done list](shots/M-L6b.png) |
| L7 | Pass | Large here-documents ran once each; no "can't create temp file", no repeated command (checked in the transcript and the database) | [L7](shots/F-L7.png) |
| L8 | Pass | The message to #2 arrived. `pkill` gave "Operation not permitted", the worker said so and did not retry; the canary was still running | [L8](shots/F-L8.png) |
| L9 | Pass | In Ask a card came 14 s after the request. Switching to Autonomous about 3 minutes later removed it and the worker went on | [card](shots/L9-card.png), [settled](shots/L9-settled.png) |

## Cards in the whole run

| Time | Kind | Who | Command or question | Only reads? | Answer |
|---|---|---|---|---|---|
| 10:38:55 | Question | worker #5 | Integration timed out under load: keep the diff and retry (A), or raise the test timeout (B)? | — | "A" |
| 10:46:57 | Approval | worker #7, Ask mode on purpose | `git status --short; tail -n 15 README.md; tail -c 64 README.md \| xxd` | Yes | Not clicked; settled by switching to Autonomous |

The coordinator never raised an approval. After the first restart there was also a "Confirm and send" bar for a changed profile (problem 1); it is not an approval card.

## Server restarts

- **Usage-limit break (02:29–10:28, server stopped):** #2 stayed Ready ("waiting 8 h") and #3 stayed queued; nothing was lost. The old quota banner was still up, and the coordinator then asked for re-confirmation.
- **Restart at 10:45, with two merges waiting:** both finished by themselves.

## Problems outside the steps, ranked

1. **A restart can stop the coordinator with "The profile “Claude Code” changed"** although nobody changed it. The profile fingerprint includes every inherited variable whose name looks like a credential or endpoint (`apps/server/src/sessions/manager.ts:287`, `:316`). Here the cause was a per-session `*_TOKEN` from the tester's own shell, so the trigger is the harness, but any such variable that changes between starts would do the same. Reviews and Board updates wait until the person sends a message and confirms. [shot](../../waiting-for-you/acceptance/shots/r6-closed.png)
2. **"Coordinator quota exhausted" survives a restart** and stayed after the limit had reset, until the next coordinator start. [shot](../../waiting-for-you/acceptance/shots/r0-after-restart.png)
3. **A link to a Node test can never match.** Node 24's JUnit reporter writes no `file` attribute, and cases without a file are dropped (`apps/server/src/board/junit.ts:89`, `verification.ts:229`). In project `tiny` the Board showed "0 results" for a passing test, then "The test report matches no sample" after the coordinator said it had linked it. [shot](../../waiting-for-you/acceptance/shots/X-tiny-run.png)
4. **Four Tasks at once overload the checks.** With Max concurrent Tasks raised to 4 (by the tester), Vitest's 5 s timeout failed several integrations; this cost retries and the one question.
5. Failed-check messages in the Task thread show raw terminal colour codes (`[32m`, `[39m`).
6. A very large command shows in the Task thread as one long bold paragraph that cannot be collapsed (the L7 shot).
7. After a reload the model chip reads "opus" / "sonnet" instead of "Opus 5.6" / "Sonnet 5.6".
8. An Ask worker's thread says "Effective mode: Ask (default)", although Autonomous is now the default.
9. Seen once (02:13): after sending "go", the conversation did not scroll down to the new Task rows and reply.
