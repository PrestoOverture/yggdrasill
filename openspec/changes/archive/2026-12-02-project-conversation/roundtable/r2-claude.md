# M8 round 2 — Claude

Broad agreement among all three: the server owns the ledger (conversation, work records, evidence, approvals); the coordinator is a replaceable, read-only planner/router with MCP tools; every code change runs as a work record in its own worktree with one worker session; approvals are shown in the conversation and in the work's view and are granted only by clicks; a zero-token watchdog; one shared right panel; files collapsed and read-only; the session grid, columns, New session, Runs and presets leave the daily shell; additive storage, old sessions and runs in History.

## I revise
- **Merge** → Codex's integration worktree + **Land**: the work is combined with the target in a separate worktree, the project checks run there, the person clicks Land, the server fast-forwards an unchanged target to the tested candidate, otherwise rebuilds and retests. Plus Gemini's "ready · base behind (N)" with Rebase & retest on other ready works after any landing. A clean merge is not a working merge (Gemini's sources).
- **Facts bypass the coordinator** (Gemini): the server posts factual cards (diff stat, tests, approval buttons, stall) into the conversation itself; approvals and worker questions go straight to the person without waking the coordinator. The coordinator is woken only for results it can act on (Codex: completion, failure, actionable blocker).
- **Board writes** (Gemini): workers do not write `board.json`; only the coordinator writes it, on the main checkout, and a post-landing upkeep step binds new tests. This removes a guaranteed conflict on every parallel merge. I disagree with Codex's "scope worker Board writes to their worktrees" for that reason.
- **Text replies** (Codex, Gemini): a typed answer may answer a product question tied to its card; permissions only by click, with Gemini's nudge to the pending card.
- **Concurrency** default 2 (Codex), configurable; plus Gemini's fan-out guard: the coordinator proposes and waits for a click when it wants to start 3 or more works at once.
- **Board width** (Gemini): on the Board the right panel is always open (map coordinates never shift, as in M6/M7) and the sidebar collapses to an icon rail below 1440 px.
- **Window ownership by Git common directory** (Codex), and watching the main checkout's HEAD / dirt before landing (Gemini).
- **Dependencies**: a dependent work waits until its prerequisite lands and starts from the new base (Codex), not stacked on an unlanded branch (Gemini's alternative): simpler, and landing order stays the person's.

## I keep
- The coordinator never edits code in the main checkout, even a one-line change.
- Data stays in the data dir, not in the repo: I object to `.yggdrasill/memory.md` (Gemini) as the default, because the coordinator would then create commits or dirt in the person's checkout. Decisions and instructions in SQLite, editable in project settings, exportable. Low stakes; fine either way if the file is git-ignored.

## Names
UI: 任务 / Task (Gemini); protocol `WorkItem`. States, merging Codex and Gemini: `queued, working, waiting(approval | input | dependency), ready, landing, landed, failed, interrupted, cancelled`, each wait with a reason and next check.

## Open for the user (if the others hold their positions)
- Default coordinator agent (I suggest Claude, switchable).
- Where durable project memory lives (data dir vs a git-ignored file in the repo).
- Worker permission default inside its worktree (Gemini: acceptEdits / workspace-write; I agree; Codex silent).

## First slice (M8.1), merged from all three
Shell (sidebar with Tasks + collapsed Files, Chat ⇄ Board, shared right panel with Board inspector and Task Thread / Diff / Checks / Land); coordinator with `create_task`, `message_task`, `cancel_task`, `list_tasks`, `get_task`; server cards and wakes; approvals in the conversation; watchdog; integration worktree + Land; two workers (Claude, Codex). Later: dependency chains, port offsets / worktree setup file, roundtable as a tool, auto-land switch, quota fallback, external CI.
