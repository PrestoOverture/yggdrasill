# Design

## Place of worker checkouts

### Context

Checkouts were in `<project>/.git/yggdrasill/worktrees/<id>`. Tools treat a path with `.git` in it as Git's own data: Vite's default `server.fs.deny` holds `**/.git/**`, which made a worker patch the person's `vite.config.ts` in the trial.

Other tools: Claude Code uses `<repo>/.claude/worktrees/<name>`, inside the project. Conductor uses `~/conductor/workspaces/<repo>/<name>`, T3 Code `~/.t3/worktrees/<repo>/<branch>`, claude-squad `~/.claude-squad/worktrees`. The last three are one folder in the home for all projects, outside them.

### Decision

`~/Library/yggdrasill/worktrees/<project>-<8 hex>/<id>` (`~/yggdrasill/worktrees` off macOS), for worker, integration, falsification and preset checkouts. `YGG_WORKTREE_DIR` moves it.

- No `.git`, no hidden folder, no space and no `node_modules` in the path. Each of these makes some tool skip or refuse files.
- Nothing new to see: Finder hides `~/Library`, and the project folder stays as it was. pnpm keeps `~/Library/pnpm` for the same reasons.
- It isn't a cache: nothing empties it, and Time Machine backs it up. A checkout can hold the only copy of a worker's uncommitted work.
- It doesn't depend on the data folder, so a server needs no hole in the deny rules for its own secrets. Two servers on one project share the project's folder; IDs are random, so they don't meet.
- Path length stays about what it was (about 100 characters for a Task, 116 for a falsification checkout).
- The project's part is the repository folder's name (letters, digits, `-`, `_`, at most 24) and a hash of its Git directory. Git's own list decides which repository a checkout belongs to, not this name, so a renamed project keeps its checkouts. The folder goes with its last checkout.
- A checkout folder inside the project or a `.git` folder, around the project, or overlapping the data folder is refused.

A server checkout is one that Git lists at `<checkout folder>/*/<id>` or at the earlier `<git dir>/yggdrasill/worktrees/<id>`, with branch `ygg/<id>` or a detached head. New ones go to the first only. Task checkouts from before stay where they are until they end; cleanup and recovery look in both.

### Confinement

Nesting inside the Git directory used to protect checkouts for free. Now:

- A checkout's place doesn't say whose it is: Git's list and the Task's ID do. Each start of a worker looks the checkout up by that ID and ignores the path saved with the session, where a link to another checkout could lie by now.
- A profile check has no project, so it is denied `/yggdrasill/worktrees/` anywhere by name, which is the earlier place of every repository, and the checkout folder for writing.
- The checkout folder as a whole is write-denied to coordinators, workers and checks, with its parents protected from moving. This covers other projects and checkouts made after a launch. The server creates the folder before any sandbox starts, so nothing confined can put a link there.
- Workers and checks can't read another checkout: the folder and this project's earlier folder are read-denied except their own, and they can list the folders above it. Before, they could read them.
- A Claude worker is still denied the instructions and MCP files above the registered checkout, which is no longer above its own.
- The coordinator's read-only command sandbox is given this project's checkouts, which it could read inside the Git directory.
- Acceptance cache mounts and the coordinator's automatically approved commands treat the checkout folder like the Git directory: it can't be mounted, and nothing in it runs without an answer.

### Rejected

- **In the server's data** (`~/.yggdrasill/worktrees`): a hidden folder in every file path, and an exception inside the folder that holds tokens and the database.
- **In `~/Library/Caches`**: meant for data that can be made again. Cleanup tools and the system delete it, and backups skip it.
- **Next to the project** (`<project>.worktrees`): folders appear among the person's own, the parent may be unwritable, synced, watched or a repository itself, and searches in it find every file twice.
- **`~/Library/Application Support`**: the space breaks build scripts.
- **The temporary folder**: emptied on restart and after some days.
- **A visible folder in the home**, as Conductor: this is the tool's own trace the change is about.

### Consequences

- A checkout no longer finds anything by looking upwards into the project: its `node_modules`, an uncommitted tool version file. Workers install in their checkout, as in a fresh clone. **Checks install only when a lockfile is committed in the test folder**; a project without one, whose check used the project's installed packages, now has to commit it or install in its test command. The host check already behaved like this.
- If the checkout folder is on another volume than the project (an external or case-sensitive disk), checkouts still work, but files that differ only in case collide on a case-insensitive volume. `YGG_WORKTREE_DIR` can point at the project's volume.
- A moved project needs `git worktree repair`, as before.
- After Merge the server removes the Task's integration checkout and its installed packages. Git retains the commits and the server keeps the check results. Startup retries cleanup in both places. If the project itself is missing, the server leaves its checkouts alone because the disk may just be unplugged.
- A live or acceptance run should set `YGG_WORKTREE_DIR` inside its run folder, so that deleting the run deletes its checkouts.

## Activity of a running Task

A message of its own to M8 clients, next to `board_m8` and `project_waiting`:

```ts
{ type: "m8_task_activity", projectId, workItemId,
  activity: "thinking" | "read" | "edit" | "delete" | "move" | "search" | "execute" | "fetch" | "switch_mode" | "other" | null }
```

- Sent on each change, and after `m8_ready` for each Task that has one. `null` means the turn ended.
- A prompt starts at `thinking`. An open tool call gives its kind; with several, the newest. Text or thought from the worker itself means its tools are done. The ACP kind `think` is `thinking`.
- It ends with `turn_end` or a session that is idle, failed, closed or interrupted. Work in the background after a turn shows nothing.
- At most one update a second for each Task, with what is current when it goes out. The first and the end go out at once.
- Kept in memory only: no database write, no revision, and none after a restart. A client drops what it has on `m8_ready`.

Rejected: a field on the Task. Each change would be a database write and a new revision, or every place that sends a Task would have to add the value from memory. It is also kept out of `m8ServerUpdateSchema`, whose exhaustive switches in the web would stop compiling; older pages ignore the message.

## Binding a merged Task's tests

### Why the trial left them unbound

The run's data is deleted, so this is from the report, its screenshots and the code. The update after a Merge did run: samples agreed before a Task showed their tests as passed. Two things left the rest:

- A sample holds one test, and the update only asked to "bind unambiguous public tests". Once the agreed samples had theirs, a further test of the same behaviour had no sample to go to. The card's button made some (3 → 5 samples) because its message asks to bind these tests to samples of the feature.
- The update held every result of the run, up to 200, without saying which the Task had added or which no sample used.

### Decision

The server works out each Merge's `newTests`: results in files the Merge changed, whose test the file on the target didn't declare, used by no sample. A sample's test name is matched as the Board matches it, with the declaration in the merged file, so that a template counts for its own suite alone and a literal `$name` isn't one. An update lists at most 100 for a Merge and counts the rest in `omittedNewTests`. The update carries them with the Task's features and asks the coordinator to bind them in one write. Where a feature describes the behaviour and no sample is free, it adds one (layer `inference`, so it doesn't count as agreed). A test that checks nothing the features describe stays unbound. The coordinator judges the fit; the server doesn't guess it from names.

It goes with the one update that each Merge already queues, so it happens once per Merge.

More samples without hidden proof make the Board's "unverified" counts larger. What that label means is the person's open question (`openspec/ideas.md`).

## Words the person knows

Guidance only, one short sentence set in `m8/alignment.ts`, with the Chinese button names copied from `apps/web/src/i18n/strings.ts` (a test keeps them equal). It goes into the briefing, each review and server wake, and the `create_task` description, which every model request carries. The person's own messages are passed on unchanged.
