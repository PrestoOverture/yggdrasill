# M8 brief — app shell and one conversation per project (draft for the roundtable)

Status: waiting for Gemini (about 2026-12-03). Neutral: facts and questions, no preferred answer.

## Decided by the user (2026-11-30)

1. **One project = one conversation.** Other agents work behind it. This one conversation does all scheduling and coordination. It must handle several unrelated pieces of work at the same time, by opening several worktrees.
2. **Shape of mainstream coding agents.** Narrow left sidebar (choose the project, its files, other options); Chat and Board in the middle, switched freely; a right panel that opens for other options.
3. One project = one window; no several windows in one repo. Simplified to the extreme.
4. Reference: Claude Code Projects (beta). The user had the same idea independently: it is a reference, not a spec to copy.

## Reference: Claude Code Projects (official docs and launch post, read 2026-11-30)

Public beta on Pro / Max / Ultra; web, desktop and mobile, not the terminal.

- **Project conversation**: "one long-running session where Claude acts as coordinator. It takes what you send, decides what becomes a thread, and keeps track of every thread it started. It sees what threads report back, not every step they take." Quick questions are answered in place.
- **Threads**: "a separate session with its own context window that does one piece of work and reports back". Several unrelated tasks in one message become several threads. A follow-up goes to the thread already working in that area, or starts a new one, and Claude says which.
- **Overview pane** beside the conversation, closable; a dot on its button when a thread waits on you. Tabs: Threads, Context (files given and produced), Scheduled tasks. Threads are grouped: Ready for review, Waiting on you, Working, Landing, Idle, Resolved.
- **A thread opens inside that pane**: its messages, its own message box (goes straight to it), its approvals, Stop, model picker.
- **Isolation**: each cloud thread has its own clone and branch, usually ending in a pull request; threads on one's own computer need the Worktree option on, or two threads in one folder can overwrite each other.
- **Approvals** are answered inside the thread; telling the coordinator to go ahead "doesn't reach it". Threads run in auto mode, so most calls do not ask.
- **Long conversation**: the coordinator works from recent messages, recent threads and project memory "rather than its full history". Instructions ≤ 16,000 characters; memory files written by Claude, editable by the person.
- **Propose first** is possible: suggested threads listed, one click each or all. Pause stops everything.
- Coordinator and threads have separate model / effort settings.

## What users report (a few people, mostly opinion; dated Sep–Nov 2026)

- Approvals only inside the thread confuse people: an approval given to the coordinator did not count.
- Work stalls silently: a green pull request sat unmerged for 2.5 hours because nothing was set to wake the thread; "waiting on CI" looked like a to-do for the person. One team's rule: only decisions and approvals reach a person.
- The coordinator can be a mere relay at low effort; people want the diff and the tests that ran, "not a summary from the coordinator", and to see threads without asking.
- One critic (who had not used it) expects bad task splits to show up only at merge time.
- Worktrees for several tasks in one local repo were asked for. Parallel threads burn quota fast. Anthropic's own figure for coordinator overhead: below 10% of tokens.

Sources: https://code.claude.com/docs/en/claude-projects · https://claude.com/blog/projects-redesigned · https://www.viableedge.com/blog/claude-code-projects · https://aaddrick.com/blog/claude-code-projects-beta-under-the-hood · https://dev.to/gabrielanhaia/claude-code-projects-lets-a-coordinator-split-your-task-splitting-was-the-job-4cpa · https://note.com/masa_wunder/n/n1c1e7b06a4bf?hl=en · https://news.ycombinator.com/item?id=50492141

Layout of the Codex app and Antigravity 2: only search summaries so far (sidebar of projects and threads, conversation in the middle, a review/diff or artifact pane, a terminal drawer in Codex). Read their docs before round 1.

## What Yggdrasill has today

- Sessions: any number per project, any agent × profile (ACP). Events are stored before fan-out; resume uses `loadSession` where the agent has it, otherwise the context is lost.
- Runs: `lead_workers` gives the lead `delegate`, `wait_worker` and `list_workers` over MCP, each worker in its own worktree and branch `ygg/<id>`, committed at turn end. Limits for decision 1: these tools exist only inside a run; a run is one prompt and ends when the lead and its workers end; `wait_worker` is the only way to get a result; a worker cannot be messaged again by the lead; concurrency defaults to one; a worker's base is the project HEAD; merge / discard is a human click.
- Approvals: one inbox across projects, plus inline in the session pane.
- Web: top bar, 1–4 column grid of panes, Runs tab, Board with its own rail (Tree / Graph).
- Board: features show `active` and `activeBy` from running sessions and unmerged worktrees.

## Questions for the roundtable

**The conversation**
1. Which agent is the coordinator: fixed per project, switchable, what when its quota runs out? What must an agent support?
2. What survives a restart, a lost context, or a months-long conversation: what is the coordinator given each turn, and what does the server keep rather than the model?
3. What may the coordinator do itself (answer, read, edit in the main worktree) and what must become a piece of work?
4. How does it learn that a worker finished, failed or waits: woken by the server, polling, or on the person's next message?

**The work behind it**
5. The unit of work: name, states, what it keeps, how it relates to today's session / run / worktree / preset. Are lead–workers and roundtable still things a person starts?
6. Follow-ups: how one reaches the right piece of work, and how a wrong guess is seen and corrected.
7. Several worktrees in one repo: base, overlap, dependencies between pieces, shared ports and installs, how many at once, who integrates, when tests run, who may merge into the person's branch.
8. Approvals and questions: where shown and answered; does saying yes in the conversation count?
9. Nothing may stall silently: who watches.

**The shell**
10. What each of left / middle / right holds at each width; what is open by default.
11. Can a person open and talk to a piece of work directly, and where?
12. Does the Board's rail become the right panel? What else opens there (files, diff, tests, work)?
13. Files in the sidebar against the vision ("people look at what the software does").
14. Working at a place on the Board: how pointing at a feature becomes a message in the one conversation, and how running work shows on Tree and Graph.
15. What a first-time person sees; what is removed.

**The change**
16. Storage and protocol: additive or not; what happens to existing sessions and runs; the smallest first slice the user can use daily.
