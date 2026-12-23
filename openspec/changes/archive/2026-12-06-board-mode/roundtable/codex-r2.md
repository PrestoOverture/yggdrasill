# M12 round 2 — Codex

1. **Revise my popover proposal.** Agree with Claude and Gemini on signal-only nodes. Selecting a feature opens and focuses its decision in the docked L1 rail. Reuse the same approval, question, and Ready Merge controls in L0/L1. Deduplicate by card ID for approvals and questions, and by Task for Ready Merge. A Task can have two distinct pending cards. Link each to declared features and observed activity or candidate paths where available. Unscoped cards and coordinator questions can appear in L0. Coordinator shell approvals stay in Conversation. (board-format §3.2, §4.5)

2. **Object to Rebase & retest on the Board.** A rebuild replaces the candidate and can invalidate its checks and confirmations. Show base-behind with a link to the Task panel, where the person can follow the rebuild. Keep Ready Merge on the Board with the displayed SHA, diff flags, and existing confirmations. (architecture.md M8 REST contract)

3. **Revise Gemini's salience proposal.** Give pending approvals and questions a distinct attention code and a visible marker in the Attention lens. Rank them after failed samples and existing forced-Merge concerns, ahead of active work. Agree on a calm **Ready to merge** group at L0. Show base-behind and overdue there as context. A dependency blocker already wakes the coordinator. Elevate it when it produces a person-owned decision. (`board-scene.ts:769`; `m8/tasks.ts:190`)

4. **Object to a web-derived overlay.** Compile an optional, revisioned projection from durable Tasks and cards, including pending cards outside the loaded conversation page. Agree with Gemini's lightweight endpoint option. Use the same protocol compiler for the initial scene and projection refreshes. Coalesce relevant M8 events, refresh on reconnect, and apply only responses that match the base scene and carry a current M8 revision. Cache commit-derived matches by immutable inputs. Live worktree activity and relation freshness can change at the same HEAD, so Gemini's proposed key is insufficient for caching the full view. (`board/view.ts:109`; architecture.md M8 WebSocket)

5. **Agree with Gemini on Upcoming.** Include `queued` and `waiting(dependency)` only. Once work starts, missing path evidence can mean setup or incomplete telemetry. Show declared scope with a quiet marker and keep it outside Attention. Fix activity matching for M8 worktrees so observed touches drive `active` in both Tree and Graph. (`board/activity.ts:56`)

## Recommendation

1. **Codex, protocol.** Specify the additive scene projection, attention order, and shared Tree/Graph signals.
2. **Codex, server.** Compile durable decisions and scope, fix M8 worktree activity, keep `featureIds` optional, and reuse authenticated card and SHA-bound Merge routes. Cover stale actions, reconnect, and Task-only refreshes with offline tests.
3. **Gemini, web.** Wire fixed-geometry Tree and Graph nodes to the shared rail and reuse the existing decision controls.
4. **Claude, Real Test.** On a clone, resolve a multi-feature approval once, verify it clears everywhere, merge the prerequisite, and watch the dependent Task leave Upcoming and show activity on its first observed touch. Check both views for rect drift.

## Open for the person

- Should exceptional Ready Merge confirmations stay inline when the rail can show the required evidence, or always open the Task panel's Diff tab?
- After dogfooding, is there a meaningful gap before Task creation that warrants explicit coordinator proposals?
